import { createHash } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { WorkspaceConflictError, ServiceError } from "./errors.js";
import type {
  BattleStationStore,
  OAuthState,
  StoredSession,
  WorkspaceRecord,
} from "./types.js";

export const MAX_WORKSPACE_BYTES = 8_000_000;
export const MAX_WORKSPACE_CHUNKS = 48;
const CHUNK_BYTES = 180_000;
const STAGE_PATTERN = /^(preview|production|local)$/;

function createDocumentClient(): DynamoDBDocumentClient {
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: process.env.AWS_REGION ?? "us-east-2",
      ...(endpoint
        ? {
            endpoint,
            credentials: {
              accessKeyId: "local",
              secretAccessKey: "local",
            },
          }
        : {}),
    }),
  );
}

function conditionalFailure(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "ConditionalCheckFailedException"
  );
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class DynamoBattleStationStore implements BattleStationStore {
  private readonly client: DynamoDBDocumentClient;

  constructor(
    private readonly tableName: string,
    readonly stage: string,
    client = createDocumentClient(),
  ) {
    if (!STAGE_PATTERN.test(stage)) throw new Error("Invalid deployment stage.");
    if (!/^[A-Za-z0-9_.-]{3,255}$/.test(tableName)) {
      throw new Error("Invalid DynamoDB table name.");
    }
    this.client = client;
  }

  private workspaceKey() {
    return { pk: `APP#BATTLESTATION#${this.stage}#WORKSPACE`, sk: "POINTER" };
  }

  private revisionPrefix(revision: number, digest: string) {
    return `APP#BATTLESTATION#${this.stage}#REVISION#${String(revision).padStart(12, "0")}#${digest}`;
  }

  async loadWorkspace(): Promise<WorkspaceRecord | null> {
    const pointer = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: this.workspaceKey(),
        ConsistentRead: true,
      }),
    );
    if (!pointer.Item) return null;
    const { revision, chunkCount, sha256, stage } = pointer.Item;
    if (
      stage !== this.stage ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      !Number.isSafeInteger(chunkCount) ||
      chunkCount < 1 ||
      chunkCount > MAX_WORKSPACE_CHUNKS ||
      typeof sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(sha256)
    ) {
      throw new ServiceError("Invalid workspace pointer.", 500);
    }

    const result = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: {
          ":pk": this.revisionPrefix(revision, sha256),
        },
        ConsistentRead: true,
      }),
    );
    const chunks = result.Items ?? [];
    if (
      chunks.length !== chunkCount ||
      chunks.some(
        (item, index) =>
          item.stage !== this.stage ||
          item.revision !== revision ||
          item.sha256 !== sha256 ||
          item.index !== index ||
          item.sk !== `CHUNK#${String(index).padStart(4, "0")}` ||
          typeof item.data !== "string",
      )
    ) {
      throw new ServiceError("Workspace chunks are missing or corrupt.", 500);
    }
    const stateJson = Buffer.concat(
      chunks.map((item) => Buffer.from(item.data, "base64")),
    ).toString("utf8");
    if (
      Buffer.byteLength(stateJson, "utf8") > MAX_WORKSPACE_BYTES ||
      hash(stateJson) !== sha256
    ) {
      throw new ServiceError("Workspace integrity check failed.", 500);
    }
    let workspace: Record<string, unknown>;
    try {
      workspace = JSON.parse(stateJson) as Record<string, unknown>;
    } catch {
      throw new ServiceError("Stored workspace is not valid JSON.", 500);
    }
    return { workspace, stateJson, revision };
  }

  async saveWorkspace(
    baseRevision: number,
    stateJson: string,
  ): Promise<WorkspaceRecord> {
    if (
      !Number.isSafeInteger(baseRevision) ||
      baseRevision < 0 ||
      Buffer.byteLength(stateJson, "utf8") > MAX_WORKSPACE_BYTES
    ) {
      throw new ServiceError("Invalid or oversized workspace write.", 413);
    }
    let workspace: Record<string, unknown>;
    try {
      workspace = JSON.parse(stateJson) as Record<string, unknown>;
    } catch {
      throw new ServiceError("Workspace must be valid JSON.", 400);
    }
    if (!workspace || Array.isArray(workspace)) {
      throw new ServiceError("Workspace must be an object.", 400);
    }

    const revision = baseRevision + 1;
    const sha256 = hash(stateJson);
    const bytes = Buffer.from(stateJson, "utf8");
    const chunkCount = Math.ceil(bytes.length / CHUNK_BYTES);
    if (chunkCount < 1 || chunkCount > MAX_WORKSPACE_CHUNKS) {
      throw new ServiceError("Workspace requires too many chunks.", 413);
    }
    const pk = this.revisionPrefix(revision, sha256);
    await Promise.all(
      Array.from({ length: chunkCount }, async (_, index) => {
        const data = bytes
          .subarray(index * CHUNK_BYTES, Math.min((index + 1) * CHUNK_BYTES, bytes.length))
          .toString("base64");
        try {
          await this.client.send(
            new PutCommand({
              TableName: this.tableName,
              Item: {
                pk,
                sk: `CHUNK#${String(index).padStart(4, "0")}`,
                stage: this.stage,
                revision,
                sha256,
                index,
                data,
              },
              ConditionExpression: "attribute_not_exists(pk)",
            }),
          );
        } catch (error) {
          if (!conditionalFailure(error)) throw error;
        }
      }),
    );

    const pointer = {
      ...this.workspaceKey(),
      stage: this.stage,
      revision,
      chunkCount,
      sha256,
    };
    try {
      if (baseRevision === 0) {
        await this.client.send(
          new PutCommand({
            TableName: this.tableName,
            Item: pointer,
            ConditionExpression: "attribute_not_exists(pk)",
          }),
        );
      } else {
        await this.client.send(
          new UpdateCommand({
            TableName: this.tableName,
            Key: this.workspaceKey(),
            UpdateExpression:
              "SET #revision = :revision, #count = :count, #hash = :hash, #stage = :stage",
            ConditionExpression: "#revision = :base",
            ExpressionAttributeNames: {
              "#revision": "revision",
              "#count": "chunkCount",
              "#hash": "sha256",
              "#stage": "stage",
            },
            ExpressionAttributeValues: {
              ":base": baseRevision,
              ":revision": revision,
              ":count": chunkCount,
              ":hash": sha256,
              ":stage": this.stage,
            },
          }),
        );
      }
    } catch (error) {
      if (conditionalFailure(error)) throw new WorkspaceConflictError();
      throw error;
    }
    return { workspace, stateJson, revision };
  }

  private authKey(kind: "SESSION" | "OAUTH", tokenHash: string) {
    return {
      pk: `APP#BATTLESTATION#${this.stage}#${kind}#${tokenHash}`,
      sk: "VALUE",
    };
  }

  async getSession(tokenHash: string): Promise<StoredSession | null> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: this.authKey("SESSION", tokenHash),
        ConsistentRead: true,
      }),
    );
    const item = result.Item;
    if (
      !item ||
      !Number.isSafeInteger(item.ttl) ||
      !item.identity ||
      typeof item.identity !== "object"
    ) {
      return null;
    }
    return { identity: item.identity, expires: item.ttl } as StoredSession;
  }

  async putSession(tokenHash: string, value: StoredSession): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...this.authKey("SESSION", tokenHash),
          identity: value.identity,
          ttl: value.expires,
          stage: this.stage,
        },
        ConditionExpression: "attribute_not_exists(pk)",
      }),
    );
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.client.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: this.authKey("SESSION", tokenHash),
      }),
    );
  }

  async putOAuthState(stateHash: string, value: OAuthState): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...this.authKey("OAUTH", stateHash),
          ...value,
          ttl: value.expires,
          stage: this.stage,
        },
        ConditionExpression: "attribute_not_exists(pk)",
      }),
    );
  }

  async consumeOAuthState(
    stateHash: string,
    now: number,
  ): Promise<OAuthState | null> {
    try {
      const result = await this.client.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: this.authKey("OAUTH", stateHash),
          ConditionExpression: "#ttl > :now",
          ExpressionAttributeNames: { "#ttl": "ttl" },
          ExpressionAttributeValues: { ":now": now },
          ReturnValues: "ALL_OLD",
        }),
      );
      const item = result.Attributes;
      if (
        !item ||
        typeof item.verifier !== "string" ||
        typeof item.nonce !== "string" ||
        !Number.isSafeInteger(item.ttl)
      ) {
        return null;
      }
      return {
        verifier: item.verifier,
        nonce: item.nonce,
        returnTo: item.returnTo === "/?admin=1" ? "/?admin=1" : "/",
        expires: item.ttl,
      };
    } catch (error) {
      if (conditionalFailure(error)) return null;
      throw error;
    }
  }
}

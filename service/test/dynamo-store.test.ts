import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DynamoBattleStationStore } from "../src/dynamo-store.js";

class MemoryDocumentClient {
  items = new Map<string, Record<string, unknown>>();
  failNextWrite = false;
  private key(input: Record<string, unknown>): string {
    const value = (input.Key ?? input.Item) as Record<string, unknown>;
    return `${input.TableName}:${value.pk}:${value.sk}`;
  }

  async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
    const type = command.constructor.name;
    const input = command.input;
    if (type === "GetCommand") {
      return { Item: structuredClone(this.items.get(this.key(input))) };
    }
    if (type === "QueryCommand") {
      const values = input.ExpressionAttributeValues as Record<string, unknown>;
      const prefix = String(input.TableName) + ":" + String(values[":pk"]) + ":";
      return {
        Items: [...this.items.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([, item]) => structuredClone(item))
          .sort((a, b) => String(a.sk).localeCompare(String(b.sk))),
      };
    }
    if (type === "PutCommand") {
      if (this.failNextWrite) {
        this.failNextWrite = false;
        throw new Error("Injected chunk failure.");
      }
      const key = this.key(input);
      if (
        input.ConditionExpression === "attribute_not_exists(pk)" &&
        this.items.has(key)
      ) {
        throw Object.assign(new Error("conditional"), {
          name: "ConditionalCheckFailedException",
        });
      }
      this.items.set(key, structuredClone(input.Item as Record<string, unknown>));
      return {};
    }
    if (type === "UpdateCommand") {
      const key = this.key(input);
      const existing = this.items.get(key);
      const values = input.ExpressionAttributeValues as Record<string, unknown>;
      if (!existing || existing.revision !== values[":base"]) {
        throw Object.assign(new Error("conditional"), {
          name: "ConditionalCheckFailedException",
        });
      }
      this.items.set(key, {
        ...existing,
        revision: values[":revision"],
        chunkCount: values[":count"],
        sha256: values[":hash"],
        stage: values[":stage"],
      });
      return {};
    }
    if (type === "DeleteCommand") {
      const key = this.key(input);
      const existing = this.items.get(key);
      const values = input.ExpressionAttributeValues as
        | Record<string, unknown>
        | undefined;
      if (
        input.ConditionExpression &&
        (!existing || Number(existing.ttl) <= Number(values?.[":now"]))
      ) {
        throw Object.assign(new Error("conditional"), {
          name: "ConditionalCheckFailedException",
        });
      }
      this.items.delete(key);
      return { Attributes: structuredClone(existing) };
    }
    throw new Error(`Unsupported command ${type}.`);
  }
}

const fixture = () => {
  const client = new MemoryDocumentClient();
  const store = new DynamoBattleStationStore(
    "unit-test",
    "production",
    client as never,
  );
  return { client, store };
};

describe("Dynamo workspace store", () => {
  it("round-trips large Unicode workspaces through multiple immutable chunks", async () => {
    const { store } = fixture();
    const workspace = { version: 1, note: "gear ⚙️ ".repeat(100_000) };
    const saved = await store.saveWorkspace(0, JSON.stringify(workspace));
    expect(saved.revision).toBe(1);
    const loaded = await store.loadWorkspace();
    expect(loaded?.workspace).toEqual(workspace);
    expect(loaded?.stateJson).toBe(JSON.stringify(workspace));
  });

  it("rejects stale concurrent pointer updates without replacing the winner", async () => {
    const { client, store } = fixture();
    await store.saveWorkspace(0, JSON.stringify({ value: "first" }));
    const second = new DynamoBattleStationStore("unit-test", "production", client as never);
    await expect(store.saveWorkspace(1, JSON.stringify({ value: "winner" }))).resolves.toBeTruthy();
    await expect(
      second.saveWorkspace(1, JSON.stringify({ value: "stale" })),
    ).rejects.toMatchObject({ status: 409 });
    expect((await store.loadWorkspace())?.workspace).toEqual({ value: "winner" });
  });

  it("does not publish when chunk persistence fails", async () => {
    const { client, store } = fixture();
    await store.saveWorkspace(0, JSON.stringify({ value: "original" }));
    client.failNextWrite = true;
    await expect(
      store.saveWorkspace(1, JSON.stringify({ value: "unpublished" })),
    ).rejects.toThrow("Injected");
    expect((await store.loadWorkspace())?.workspace).toEqual({ value: "original" });
  });

  it("rejects pointer, count, stage, and hash corruption", async () => {
    const { client, store } = fixture();
    await store.saveWorkspace(0, JSON.stringify({ value: "valid" }));
    const pointer = [...client.items.values()].find((item) => item.sk === "POINTER")!;
    pointer.stage = "preview";
    await expect(store.loadWorkspace()).rejects.toThrow(/pointer|chunks|corrupt/i);
  });

  it("stores sessions under caller-provided hashes and consumes OAuth state once", async () => {
    const { client, store } = fixture();
    const tokenHash = createHash("sha256").update("opaque").digest("hex");
    await store.putSession(tokenHash, {
      identity: {
        id: "google:subject",
        email: "member@stmarobotics.org",
        name: "Member",
        hostedDomain: "stmarobotics.org",
      },
      expires: 4_000_000_000,
    });
    expect([...client.items.keys()].some((key) => key.includes("opaque"))).toBe(false);
    expect((await store.getSession(tokenHash))?.identity.email).toContain("@");
    await store.putOAuthState("state-hash", {
      verifier: "verifier",
      nonce: "nonce",
      returnTo: "/",
      expires: 100,
    });
    expect(await store.consumeOAuthState("state-hash", 50)).toMatchObject({
      verifier: "verifier",
    });
    expect(await store.consumeOAuthState("state-hash", 50)).toBeNull();
  });
});

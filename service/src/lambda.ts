import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
} from "aws-lambda";
import { gunzipSync, gzipSync } from "node:zlib";
import { createService, environment } from "./app.js";
import { DynamoBattleStationStore } from "./dynamo-store.js";
import { ServiceError } from "./errors.js";

export function requestFromEvent(
  event: APIGatewayProxyEventV2,
  origin: string,
): Request {
  const url = new URL(origin);
  if (
    !["/api", ...["/api/"]].some((prefix) => event.rawPath === prefix || event.rawPath.startsWith(prefix))
  ) {
    throw new ServiceError("Invalid API route.", 404);
  }
  url.pathname = event.rawPath;
  url.search = event.rawQueryString ?? "";
  const headers = new Headers(event.headers as Record<string, string>);
  headers.delete("host");
  for (const key of [...headers.keys()]) {
    if (key.startsWith("oai-authenticated-")) headers.delete(key);
  }
  if (event.cookies?.length) headers.set("cookie", event.cookies.join("; "));
  const method = event.requestContext.http.method;
  let body = event.isBase64Encoded
    ? Buffer.from(event.body ?? "", "base64")
    : Buffer.from(event.body ?? "");
  if (body.length > 4_500_000) throw new ServiceError("Request is too large.", 413);
  if (headers.get("content-encoding") === "gzip") {
    try {
      body = gunzipSync(body, { maxOutputLength: 8_000_000 });
    } catch {
      throw new ServiceError("Invalid or oversized compressed request.", 413);
    }
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set("content-type", "application/json");
  } else if (headers.has("content-encoding")) {
    throw new ServiceError("Unsupported request encoding.", 415);
  }
  return new Request(url, {
    method,
    headers,
    ...(["GET", "HEAD"].includes(method) ? {} : { body }),
  });
}

export async function lambdaResponse(
  response: Response,
  acceptEncoding = "",
): Promise<APIGatewayProxyResultV2> {
  const cookies = response.headers.getSetCookie();
  const headers = Object.fromEntries(
    [...response.headers].filter(([key]) => key !== "set-cookie"),
  );
  headers["cache-control"] = "private, no-store";
  headers["x-content-type-options"] = "nosniff";
  const body = await response.text();
  const acceptsGzip = acceptEncoding
    .split(",")
    .some((item) => item.trim().split(";")[0].toLowerCase() === "gzip");
  if (Buffer.byteLength(body) > 131_072 && acceptsGzip) {
    const packed = gzipSync(body);
    if (packed.length > 4_500_000) {
      return lambdaResponse(
        Response.json({ error: "The response exceeds the AWS transfer limit." }, { status: 413 }),
      );
    }
    return {
      statusCode: response.status,
      headers: { ...headers, "content-encoding": "gzip", vary: "Cookie, Accept-Encoding" },
      ...(cookies.length ? { cookies } : {}),
      body: packed.toString("base64"),
      isBase64Encoded: true,
    };
  }
  if (Buffer.byteLength(body) > 4_500_000) {
    return lambdaResponse(
      Response.json({ error: "A compressed connection is required." }, { status: 413 }),
    );
  }
  return {
    statusCode: response.status,
    headers,
    ...(cookies.length ? { cookies } : {}),
    body,
    isBase64Encoded: false,
  };
}

let live:
  | {
      env: ReturnType<typeof environment>;
      service: (request: Request) => Promise<Response>;
    }
  | undefined;

function runtime() {
  if (live) return live;
  const tableName = process.env.TABLE_NAME;
  if (!tableName) throw new Error("TABLE_NAME is required.");
  const env = environment();
  const store = new DynamoBattleStationStore(tableName, env.STAGE);
  live = { env, service: createService({ store, env }) };
  return live;
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  try {
    const active = runtime();
    const request = requestFromEvent(event, active.env.ALLOWED_ORIGIN);
    return lambdaResponse(
      await active.service(request),
      request.headers.get("accept-encoding") ?? "",
    );
  } catch (error) {
    const status =
      error instanceof ServiceError ? error.status : 503;
    return lambdaResponse(
      Response.json(
        {
          error:
            status === 413
              ? "The request is too large."
              : status === 415
                ? "Unsupported request encoding."
                : "The AWS service is unavailable. Retry shortly.",
        },
        { status },
      ),
    );
  }
}

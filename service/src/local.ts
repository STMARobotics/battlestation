import { createServer } from "node:http";
import { createService } from "./app.js";
import { DynamoBattleStationStore } from "./dynamo-store.js";

process.env.DYNAMODB_ENDPOINT ??= "http://127.0.0.1:8765";
process.env.ALLOWED_ORIGIN ??= "http://127.0.0.1:7028";
process.env.DEPLOYMENT_STAGE ??= "local";
const tableName = process.env.TABLE_NAME ?? "frc7028-manufacturing-local";
const port = Number(process.env.API_PORT ?? "7030");
const store = new DynamoBattleStationStore(tableName, "local");
const service = createService({
  store,
  localIdentity: {
    id: "local-admin",
    email: (process.env.ADMIN_EMAILS ?? "admin@localhost.test")
      .split(",")[0]
      .trim()
      .toLowerCase(),
    name: "Local Admin",
    hostedDomain: "localhost",
  },
});

const server = createServer(async (incoming, outgoing) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of incoming) chunks.push(chunk);
  if (incoming.headers.host !== `127.0.0.1:${port}`) {
    outgoing.writeHead(403);
    outgoing.end("Loopback only.");
    return;
  }
  try {
    const method = incoming.method ?? "GET";
    const request = new Request(
      `${process.env.ALLOWED_ORIGIN ?? "http://127.0.0.1:7028"}${incoming.url ?? "/"}`,
      {
        method,
        headers: Object.fromEntries(
          Object.entries(incoming.headers).flatMap(([key, value]) =>
            value === undefined ? [] : [[key, Array.isArray(value) ? value.join(", ") : value]],
          ),
        ),
        ...(["GET", "HEAD"].includes(method)
          ? {}
          : { body: Buffer.concat(chunks) }),
      },
    );
    const result = await service(request);
    outgoing.writeHead(result.status, Object.fromEntries(result.headers));
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error("Local service failed:", error instanceof Error ? error.name : "Error");
    outgoing.writeHead(500, { "content-type": "application/json" });
    outgoing.end(JSON.stringify({ error: "The local service failed." }));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`API listening on http://127.0.0.1:${port}`);
});

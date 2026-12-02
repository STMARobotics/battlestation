import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../src");
const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:7030";
const port = Number(process.env.UI_PORT ?? "7028");
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith("/api/")) {
      const target = new URL(url.pathname + url.search, apiOrigin);
      const headers = new Headers(request.headers);
      headers.delete("host");
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const result = await fetch(target, {
        method: request.method,
        headers,
        ...(["GET", "HEAD"].includes(request.method ?? "") ? {} : { body: Buffer.concat(chunks) }),
      });
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(Buffer.from(await result.arrayBuffer()));
      return;
    }
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(`${root}${path.sep}`)) throw new Error("invalid path");
    const body = await readFile(file);
    response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`UI listening on http://127.0.0.1:${port}`);
});

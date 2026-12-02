import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const output = path.resolve(root, "../cdk/.build/site");
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

const source = path.join(root, "src");
const entries = new Set(["hosting-auth.js", "browser-transport.js"]);
for (const file of await (await import("node:fs/promises")).readdir(source)) {
  if (!entries.has(file) && /\.(?:html|js|css)$/.test(file)) {
    await cp(path.join(source, file), path.join(output, file));
  }
}

const html = await readFile(path.join(source, "index.html"), "utf8");
const body = html.match(/<body>([\s\S]*)<\/body>/)?.[1];
if (!body) throw new Error("Browser index is missing a body.");
const shell = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
await writeFile(path.join(output, "app-shell.html"), shell);
const authHtml = html.replace(/<body>[\s\S]*<\/body>/, '<body><noscript>Enable JavaScript to use the 7028 manufacturing board.</noscript><script type="module" src="hosting-auth.js"></script></body>');
await writeFile(path.join(output, "index.html"), authHtml);
await build({
  entryPoints: [path.join(source, "hosting-auth.js")],
  outfile: path.join(output, "hosting-auth.js"),
  bundle: true,
  external: ["./app.js"],
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
});
console.log("Built BattleStation browser assets.");

// Packs the Worker and the web pages into install/worker.js, which can be pasted
// into the Cloudflare editor. Run "npm run build" after every change.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("..", import.meta.url);
const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png" };

export async function buildSingle() {
  const files = {};
  for (const name of (await readdir(new URL("public/", root))).sort()) {
    const ext = name.split(".").pop();
    const body = await readFile(new URL("public/" + name, root), ext === "png" ? "base64" : "utf8");
    const path = "/" + name.replace(/(^index)?\.html$/, "");
    files[path] = { type: TYPES[ext], body, base64: ext === "png" };
  }
  const entry = `
    import app from "./src/index.js";
    const FILES = ${JSON.stringify(files)};
    const ASSETS = {
      async fetch(request) {
        const file = FILES[new URL(request.url).pathname];
        if (!file) return new Response("Not found", { status: 404 });
        const body = file.base64 ? Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0)) : file.body;
        return new Response(body, { headers: { "content-type": file.type, "cache-control": "no-cache" } });
      },
    };
    export default { fetch: (request, env) => app.fetch(request, { ...env, ASSETS }) };`;
  const out = await build({
    stdin: { contents: entry, resolveDir: fileURLToPath(root) },
    bundle: true, format: "esm", write: false, charset: "utf8", target: "es2022", legalComments: "none",
    banner: { js: "// CGM Display, https://github.com/sejkoramartin/cgm-display (MIT)\n// Generated file: change src/ and public/, then run \"npm run build\"." },
  });
  return out.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await buildSingle();
  await writeFile(new URL("install/worker.js", root), text);
  console.log(`install/worker.js: ${Math.round(text.length / 1024)} KB`);
}

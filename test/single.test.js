import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { createHash } from "node:crypto";
import { qr } from "../public/qr.js";
import { buildDisplay, buildSingle } from "../scripts/build-single.js";

const script = await readFile(new URL("../install/worker.js", import.meta.url), "utf8");
const start = (extra) => new Miniflare(convertV4MiniflareOptions({ modules: true, script, compatibilityDate: "2026-05-01", ...extra }));
const url = "https://cgm.test";

test("install/worker.js is up to date (otherwise run: npm run build)", async () => {
  assert.ok((await readFile(new URL("../public/display.js", import.meta.url), "utf8")) === (await buildDisplay()));
  assert.ok(script === (await buildSingle()));
});

test("CHANGELOG.md describes the current version", async () => {
  const read = (name) => readFile(new URL("../" + name, import.meta.url), "utf8");
  assert.ok((await read("CHANGELOG.md")).includes(`\n## ${JSON.parse(await read("package.json")).version} (`));
});

test("the QR code stays the one that real readers could read", () => {
  const grid = qr("https://cgm-display.example.workers.dev/d/abcdefghjkmnpqrstuvwx234");
  assert.equal(createHash("sha256").update(JSON.stringify(grid)).digest("hex"), "268a8bebc8a14a427f6a5a19bfbb8cb9a13aa40c909aa425811287d176c71165");
  assert.equal(qr("x".repeat(134)).length, 41);
  assert.equal(qr("x".repeat(135)), null);
});

test("the pasted file serves every page and works with the database", async () => {
  const mf = start({ d1Databases: ["DB"], bindings: { APP_SECRET: "x".repeat(40) } });
  for (const [path, type] of [["/", "text/html"], ["/d/abc", "text/html"], ["/admin.js", "text/javascript"], ["/qr.js", "text/javascript"], ["/i18n.js", "text/javascript"], ["/display.js", "text/javascript"], ["/display.css", "text/css"], ["/admin.css", "text/css"], ["/icon.png", "image/png"], ["/icon-192.png", "image/png"], ["/icon-512.png", "image/png"]]) {
    const res = await mf.dispatchFetch(url + path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get("content-type").startsWith(type), path);
    const name = { "/": "index.html", "/d/abc": "display.html" }[path] ?? path.slice(1);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), await readFile(new URL("../public/" + name, import.meta.url)));
  }
  assert.equal((await (await mf.dispatchFetch(url + "/api/auth/status")).json()).setup, true);
  await mf.dispose();
});

test("without a database it says what is missing", async () => {
  const mf = start({});
  const res = await mf.dispatchFetch(url + "/api/auth/status");
  assert.deepEqual([res.status, await res.json()], [503, { error: "no_database" }]);
  await mf.dispose();
});

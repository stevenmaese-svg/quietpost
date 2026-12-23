// Run only a disposable local Worker with a random key. A temporary Chrome
// build pre-grants the test host so headless Chrome needs no permission UI.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
const dir = mkdtempSync(join(tmpdir(), "quietpost-local-"));
const key = randomBytes(32).toString("hex");
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    workers: [
      {
        name: "local",
        modules: ["index", "feed", "signals"].map((name) => ({
          type: "ESModule",
          path: "worker/" + name + ".js",
        })),
        compatibilityDate: "2026-06-01",
        d1Databases: ["DB"],
        durableObjects: {
          FEED: { className: "QuietpostFeed", useSQLite: true },
        },
        bindings: { OWNER_KEY: key },
      },
    ],
  }),
);
try {
  const target = (await mf.ready).origin;
  const db = await mf.getD1Database("DB");
  for (const query of readFileSync("worker/schema.sql", "utf8").split(";"))
    if (query.trim()) await db.prepare(query).run();
  const version = JSON.parse(readFileSync("package.json")).version;
  execFileSync("unzip", [
    "-q",
    resolve("dist/Quietpost-" + version + "-chrome.zip"),
    "-d",
    dir,
  ]);
  const origin = "https://quietpost.localtest.workers.dev";
  const m = JSON.parse(readFileSync(join(dir, "manifest.json")));
  m.host_permissions.push(origin + "/*", "http://127.0.0.1/*");
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(m));
  const bg = join(dir, "background.js");
  writeFileSync(
    bg,
    `
 const localFetch=globalThis.fetch.bind(globalThis);
 globalThis.fetch=(url,opts)=>{if(!url.startsWith("${origin}/"))throw Error("Unexpected remote URL");return localFetch(url.replace("${origin}","${target}"),opts)};
 const NativeSocket=globalThis.WebSocket;
 globalThis.WebSocket=class extends NativeSocket{constructor(url,protocol){super(url.replace("wss://quietpost.localtest.workers.dev","${target.replace("http:", "ws:")}"),protocol)}};
 ` + readFileSync(bg, "utf8"),
  );
  process.env.TEST_EXTENSION = dir;
  process.env.TEST_KEY = key;
  process.env.TEST_LIVE = "0";
  process.env.TEST_LOCAL = target;
  await import("./live.js");
  await import("./browser.js");
} finally {
  await mf.dispose();
  rmSync(dir, { recursive: true, force: true });
}

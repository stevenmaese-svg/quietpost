// Generate the store manifest independently of every local installation.
// A positive file list prevents credentials, backups and build leftovers leaking.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { manifestFor } from "./gmail-client.js";
import "./sdk.js";
const files = [
  "activity.css",
  "activity.html",
  "activity.js",
  "background.js",
  "connection.js",
  "filter.js",
  "gmail-api.js",
  "gmail-sync.js",
  "gmail.css",
  "gmail.js",
  "icon.png",
  "inboxsdk.js",
  "InboxSDK-LICENSE.txt",
  "integration.js",
  "live.js",
  "pageWorld.js",
  "pairing.js",
  "rows.js",
  "setup.css",
  "setup.html",
  "setup.js",
  "theme.css",
];
const manifest = manifestFor(null);
if (
  manifest.oauth2 ||
  manifest.permissions.includes("identity") ||
  manifest.host_permissions.join() !== "https://mail.google.com/*" ||
  manifest.optional_host_permissions.join() !== "https://*.workers.dev/*"
)
  throw Error("Unexpected manifest permissions");
mkdirSync("dist", { recursive: true });
const dir = mkdtempSync(resolve("dist/release-"));
try {
  for (const name of files) {
    const src = join("extension", name);
    if (!lstatSync(src).isFile()) throw Error("Unexpected input: " + name);
    const text = readFileSync(src, "utf8");
    if (
      /\d+-[\w-]+\.apps\.googleusercontent\.com|https:\/\/[\w-]+\.[\w-]+\.workers\.dev|OWNER_KEY|-----BEGIN .*PRIVATE KEY-----/.test(
        text,
      )
    )
      throw Error("Check release for local settings in " + name);
    copyFileSync(src, join(dir, name));
  }
  copyFileSync("LICENSE", join(dir, "LICENSE.txt"));
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  const name = "Quietpost-" + manifest.version + "-chrome.zip";
  execFileSync("zip", ["-Xq", name, "manifest.json", "LICENSE.txt", ...files], {
    cwd: dir,
  });
  renameSync(join(dir, name), join("dist", name));
  console.log("Created dist/" + name);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

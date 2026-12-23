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
import { releaseConfig } from "./shared.js";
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
  "oauth.js",
  "pageWorld.js",
  "pairing.js",
  "rows.js",
  "setup.css",
  "setup.html",
  "setup.js",
  "theme.css",
];
const mode = process.argv[2]?.replace(/^--/, "");
if (mode && !["store", "beta"].includes(mode))
  throw Error("Expected --store or --beta");
const { manifest, extensionId } = releaseConfig(mode);
const optional = ["https://*.workers.dev/*"];
if (mode) optional.push("https://gmail.googleapis.com/*");
if (
  !!manifest.oauth2 !== !!mode ||
  manifest.permissions.includes("identity") !== !!mode ||
  (mode &&
    manifest.oauth2.scopes.join() !==
      "https://www.googleapis.com/auth/gmail.metadata") ||
  manifest.host_permissions.join() !== "https://mail.google.com/*" ||
  manifest.optional_host_permissions.join() !== optional.join()
)
  throw Error("Unexpected permissions");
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
    if (name === "oauth.js" && extensionId) {
      const pinned = text.replace(
        "export const expectedId = null;",
        "export const expectedId = " + JSON.stringify(extensionId) + ";",
      );
      if (pinned === text) throw Error("Missing shared client ID guard.");
      writeFileSync(join(dir, name), pinned);
    } else copyFileSync(src, join(dir, name));
  }
  copyFileSync("LICENSE", join(dir, "LICENSE.txt"));
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  const name =
    "Quietpost-" + manifest.version + "-" + (mode || "chrome") + ".zip";
  execFileSync("zip", ["-Xq", name, "manifest.json", "LICENSE.txt", ...files], {
    cwd: dir,
  });
  renameSync(join(dir, name), join("dist", name));
  console.log("Created dist/" + name);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

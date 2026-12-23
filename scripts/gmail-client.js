// Google issues a public Chrome Extension client ID tied to the exact
// extension ID. A Chrome client never needs an embedded client secret.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const local = ".gmail-client.json";
const load = (file) => JSON.parse(readFileSync(file, "utf8"));
const valid = (id) =>
  typeof id === "string" &&
  /^\d{4,30}-[a-zA-Z0-9_-]{10,160}\.apps\.googleusercontent\.com$/.test(id);
export function manifestFor(
  client = existsSync(local) ? load(local).client : null,
) {
  const m = load("scripts/manifest.template.json");

  if (client) {
    if (!valid(client)) throw Error("Expected a Chrome Extension client ID.");
    m.permissions.push("identity");
    m.optional_host_permissions.push("https://gmail.googleapis.com/*");
    m.oauth2 = {
      client_id: client,
      scopes: ["https://www.googleapis.com/auth/gmail.metadata"],
    };
  }
  return m;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (
    existsSync("extension/private.json") ||
    !existsSync("extension/manifest.json")
  )
    throw Error("Build the new, unpacked extension in a clean folder first.");
  let input = process.argv[2];
  if (!input) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      input = (
        await rl.question(
          "Paste the Chrome Extension client ID from Google Auth Platform > ",
        )
      ).trim();
    } finally {
      rl.close();
    }
  }
  if (input !== "off" && !valid(input))
    throw Error(
      "Use the public Chrome Extension client ID ending in .apps.googleusercontent.com.",
    );
  const client = input === "off" ? null : input;
  const m = manifestFor(client);
  const save = (path, data) =>
    writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  save(local, { client });
  save("extension/manifest.json", m);
  console.log(
    "Reload Quietpost in Chrome, then refresh Gmail. " +
      (client
        ? "Open Quietpost → Gmail sync to opt in."
        : "The Google client has been removed."),
  );
}

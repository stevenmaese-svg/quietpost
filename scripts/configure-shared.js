// Release maintainers only. This command accepts public metadata, never secrets.
import { createInterface } from "node:readline/promises";
import { writeFileSync } from "node:fs";
import { sharedManifest } from "./shared.js";
const mode = process.argv[2];
if (!["beta", "store"].includes(mode))
  throw Error("Use npm run configure:shared -- store or beta");
const rl = createInterface({ input: process.stdin, output: process.stdout });
try {
  const extensionId = (await rl.question("Chrome extension item ID > ")).trim();
  const clientId = (
    await rl.question(
      "Quietpost Public Chrome client ID (ending in .apps.googleusercontent.com) > ",
    )
  ).trim();
  const publicKey =
    (
      await rl.question(
        "Base64 public key on one line (optional for store only) > ",
      )
    ).trim() || null;
  const info = { extensionId, clientId, publicKey };
  sharedManifest(info, mode);
  writeFileSync(
    "scripts/" + mode + "-oauth.json",
    JSON.stringify(info, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(
    "Public identifiers validated. Run npm run package:" +
      mode +
      " and node tests/shared-browser.js " +
      mode +
      ".",
  );
} finally {
  rl.close();
}

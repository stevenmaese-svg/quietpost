import { existsSync, writeFileSync } from "node:fs";
import { manifestFor } from "./gmail-client.js";
if (
  ["private.json", "rules.json"].some((name) => existsSync("extension/" + name))
)
  throw Error(
    "Use a fresh folder. Never overwrite a configured 1.5 installation.",
  );
await import("./sdk.js");
writeFileSync(
  "extension/manifest.json",
  JSON.stringify(manifestFor(), null, 2) + "\n",
);

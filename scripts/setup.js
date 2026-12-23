import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { validatePair } from "../extension/pairing.js";
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
if (existsSync("extension/private.json"))
  throw Error("Start in a clean 1.6 folder.");
if (!existsSync(".secrets.json"))
  save(".secrets.json", { OWNER_KEY: randomBytes(32).toString("hex") });
if (process.argv[2]) {
  const { OWNER_KEY: key } = JSON.parse(readFileSync(".secrets.json"));
  const pair = validatePair({
    origin: process.argv[2].replace(/\/$/, ""),
    key,
  });
  if (!pair)
    throw Error(
      "Expected your HTTPS workers.dev origin and a valid owner key.",
    );
  const path = "quietpost-pairing.json";
  if (!existsSync(path)) save(path, pair);
  else {
    const previous = JSON.parse(readFileSync(path));
    if (previous.origin !== pair.origin || previous.key !== pair.key)
      throw Error("A different connection already exists in this folder.");
  }
  console.log(
    "Keep quietpost-pairing.json private. It grants owner access to your tracking history.",
  );
} else console.log("Local key ready. Deploy before generating a pairing file.");

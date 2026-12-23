import { createHash, createPublicKey } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { manifestFor } from "./gmail-client.js";

export const projectNumber = "923975883524";
export function sharedManifest(info, mode) {
  if (!["store", "beta"].includes(mode)) throw Error("Unknown OAuth build.");
  if (
    !info ||
    Object.keys(info).sort().join() !== "clientId,extensionId,publicKey"
  )
    throw Error("Provide only clientId, extensionId and publicKey.");
  const { clientId, extensionId, publicKey } = info;
  if (typeof clientId !== "string" || !clientId.startsWith(projectNumber + "-"))
    throw Error("Expected a Quietpost Public OAuth client.");
  if (typeof extensionId !== "string" || !/^[a-p]{32}$/.test(extensionId))
    throw Error("Invalid Chrome extension ID.");
  const manifest = manifestFor(clientId);
  if (publicKey !== null) {
    if (typeof publicKey !== "string" || publicKey.length > 2048)
      throw Error("Expected the Chrome public key.");
    const der = Buffer.from(publicKey, "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (
      key.asymmetricKeyType !== "rsa" ||
      key.export({ type: "spki", format: "der" }).toString("base64") !==
        publicKey
    )
      throw Error("Invalid extension public key.");
    const id = createHash("sha256")
      .update(der)
      .digest("hex")
      .slice(0, 32)
      .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
    if (id !== extensionId)
      throw Error("Chrome ID and public key do not match.");
    if (mode === "beta") manifest.key = publicKey;
  } else if (mode === "beta")
    throw Error("An unpacked beta requires a stable Chrome public key.");
  return { manifest, extensionId };
}
export function releaseConfig(mode) {
  if (!mode) return { manifest: manifestFor(null), extensionId: null };
  if (!["store", "beta"].includes(mode)) throw Error("Invalid release type.");
  const file = "scripts/" + mode + "-oauth.json";
  if (!existsSync(file))
    throw Error(
      "Shared credentials are not configured. Run npm run configure:shared -- " +
        mode +
        " with the registered public IDs.",
    );
  return sharedManifest(JSON.parse(readFileSync(file, "utf8")), mode);
}

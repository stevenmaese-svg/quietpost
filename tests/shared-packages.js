// Regression test both shared package formats in a temporary project.
// Fabricated client IDs never leave the fixture or reach Google's servers.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  cpSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { generateKeyPairSync, createHash } from "node:crypto";
import { projectNumber } from "../scripts/shared.js";

const dir = mkdtempSync(join(tmpdir(), "qp-test-release-"));
try {
  for (const path of [
    "scripts",
    "tests",
    "extension",
    "package.json",
    "LICENSE",
  ])
    cpSync(path, join(dir, path), {
      recursive: true,
      filter: (file) =>
        !/(?:private|manifest|rules|store-oauth|beta-oauth)\.json$|_metadata/.test(
          file,
        ),
    });
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  const der = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  }).publicKey.export({ type: "spki", format: "der" });
  const extensionId = createHash("sha256")
    .update(der)
    .digest("hex")
    .slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  const info = {
    extensionId,
    publicKey: der.toString("base64"),
    clientId: projectNumber + "-testonlyquietpost.apps.googleusercontent.com",
  };
  writeFileSync(
    join(dir, ".gmail-client.json"),
    JSON.stringify({ client: "invalid-local-setting" }),
  );
  for (const mode of ["store", "beta"]) {
    writeFileSync(
      join(dir, "scripts/" + mode + "-oauth.json"),
      JSON.stringify(info),
    );
    execFileSync(process.execPath, ["scripts/package.js", "--" + mode], {
      cwd: dir,
      stdio: "inherit",
    });
    execFileSync(process.execPath, ["tests/shared-browser.js", mode], {
      cwd: dir,
      stdio: "inherit",
    });
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

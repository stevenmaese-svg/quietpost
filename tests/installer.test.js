import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  readFileSync,
  writeFileSync,
  rmSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";

// Fake Cloudflare responses. Never log in, deploy, or reuse real credentials.
test(
  "Fresh self-host setup pins only the new Worker and cannot overwrite an existing installation",
  { timeout: 15000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "qp-setup-"));
    try {
      for (const path of ["scripts", "wrangler.example.json"])
        cpSync(path, join(dir, path), { recursive: true });
      mkdirSync(join(dir, "extension"));
      cpSync("extension/pairing.js", join(dir, "extension/pairing.js"));
      mkdirSync(join(dir, "node_modules/wrangler/bin"), { recursive: true });
      symlinkSync(
        resolve("node_modules/@inboxsdk"),
        join(dir, "node_modules/@inboxsdk"),
        "dir",
      );
      writeFileSync(join(dir, "package.json"), '{"type":"module"}');
      writeFileSync(
        join(dir, "node_modules/wrangler/bin/wrangler.js"),
        `
     const fs=require("node:fs");
     const [cmd,op,name]=process.argv.slice(2);
     if(cmd==="whoami")console.log(JSON.stringify({accounts:[{id:"sample",name:"Test"}]}));
     else if(process.env.CLOUDFLARE_ACCOUNT_ID!=="sample")process.exit(2);
     else if(op==="create")fs.writeFileSync("db",name);
     else if(op==="list")console.log(JSON.stringify([{name:fs.readFileSync("db","utf8"),uuid:"mock-db"}]));
     else if(cmd==="deploy")console.log("https://"+fs.readFileSync("db","utf8")+".example.workers.dev");
     else if(op!=="execute")process.exit(3);
   `,
      );
      const proc = spawn(process.execPath, ["scripts/self-host.js"], {
        cwd: dir,
      });
      let log = "";
      proc.stdout.on("data", (chunk) => {
        log += chunk;
        if (String(chunk).includes("account number")) proc.stdin.write("1\n");
        if (String(chunk).includes("yes to deploy")) proc.stdin.write("yes\n");
      });
      proc.stderr.on("data", (s) => (log += s));
      const [code] = await once(proc, "close");
      assert.equal(code, 0, log);
      const load = (path) => JSON.parse(readFileSync(join(dir, path)));
      const { origin, key } = load("quietpost-pairing.json");
      assert.match(
        origin,
        /^https:\/\/quietpost-[a-f0-9]{12}\.example\.workers\.dev$/,
      );
      assert.equal(key.length, 64);
      assert.equal(log.includes(key), false);
      assert.equal(
        load("wrangler.jsonc").d1_databases[0].database_id,
        "mock-db",
      );
      assert.equal(load("extension/manifest.json").version, "1.7.0");
      assert.deepEqual(load("extension/manifest.json").host_permissions, [
        "https://mail.google.com/*",
      ]);
      assert.equal(existsSync(join(dir, ".quietpost-install.json")), false);
      for (const name of ["private.json", "rules.json"])
        assert.equal(existsSync(join(dir, "extension", name)), false);
      const manifest = load("extension/manifest.json");
      assert.deepEqual(manifest.optional_host_permissions, [
        "https://*.workers.dev/*",
      ]);
      assert.ok(!JSON.stringify(manifest).includes(origin));
      assert.equal(load("extension/manifest.json").oauth2, undefined);
      const configure = (...args) =>
        spawnSync(process.execPath, args, { cwd: dir, timeout: 3000 }).status;
      assert.notEqual(configure("scripts/gmail-client.js", "secret"), 0);
      const client = "123456789012-quietposttesting.apps.googleusercontent.com";
      assert.equal(configure("scripts/gmail-client.js", client), 0);
      assert.equal(configure("scripts/setup.js", origin), 0);
      assert.equal(load("extension/manifest.json").oauth2.client_id, client);
      assert.equal(configure("scripts/gmail-client.js", "off"), 0);
      assert.equal(load("extension/manifest.json").oauth2, undefined);
      assert.notEqual(
        spawnSync(process.execPath, ["scripts/self-host.js"], {
          cwd: dir,
          timeout: 1500,
        }).status,
        0,
      );
      assert.equal(load("quietpost-pairing.json").key, key);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

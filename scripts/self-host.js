import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { resolve } from "node:path";

const session = ".quietpost-install.json";
const load = (file) => JSON.parse(readFileSync(file, "utf8"));
const save = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
const wrangler = resolve("node_modules/wrangler/bin/wrangler.js");
const run = (args, capture = false) =>
  execFileSync(process.execPath, [wrangler, ...args], {
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", WRANGLER_SEND_METRICS: "false" },
  });
const setup = (...args) =>
  execFileSync(process.execPath, ["scripts/setup.js", ...args], {
    stdio: "inherit",
  });
const resume = existsSync(session) ? load(session) : null;
if (
  existsSync("extension/private.json") ||
  (!resume &&
    ["wrangler.jsonc", ".secrets.json", "quietpost-pairing.json"].some(
      existsSync,
    ))
)
  throw Error(
    "This folder is already configured. Use a clean copy for a new installation.",
  );
execFileSync(process.execPath, ["scripts/build.js"], { stdio: "inherit" });
const who = () => JSON.parse(run(["whoami", "--json"], true));
let accounts;
try {
  accounts = who().accounts;
} catch {}
if (!accounts?.length) {
  run(["login"]);
  accounts = who().accounts;
}
if (!accounts?.length) throw Error("No Cloudflare accounts available.");
const rl = createInterface({ input: process.stdin, output: process.stdout });
let account;
try {
  accounts.forEach((a, i) => console.log(i + 1 + ". " + a.name));
  const n = Number(
    await rl.question(
      "Choose the Cloudflare account number for this installation > ",
    ),
  );
  account = accounts[n - 1];
  if (!account || (resume && account.id !== resume.account))
    throw Error("Choose the original account to resume setup.");
  console.log(
    "This creates a public image endpoint, a private D1 database and a live update relay in " +
      account.name +
      ". Cloudflare usage limits apply.",
  );
  if (
    (await rl.question("Type yes to deploy > ")).trim().toLowerCase() !== "yes"
  )
    process.exit(0);
} finally {
  rl.close();
}
process.env.CLOUDFLARE_ACCOUNT_ID = account.id;
const name = resume?.name || "quietpost-" + randomBytes(6).toString("hex");
if (!/^quietpost-[a-f0-9]{12}$/.test(name))
  throw Error("Invalid install name.");
save(session, { account: account.id, name });
const config = load("wrangler.example.json");
config.name = name;
config.account_id = account.id;
const lookup = () =>
  JSON.parse(run(["d1", "list", "--json"], true)).find(
    (db) => db.name === name,
  );
let db = resume && lookup();
if (!db) {
  run(["d1", "create", name, "--no-update-config"]);
  db = lookup();
}
if (!db?.uuid)
  throw Error("Cannot find the new D1 database. Run setup again to resume.");
config.d1_databases = [
  { binding: "DB", database_name: name, database_id: db.uuid },
];
save("wrangler.jsonc", config);
setup();
run([
  "d1",
  "execute",
  name,
  "--remote",
  "--file",
  "worker/schema.sql",
  "--yes",
]);
const output = run(["deploy", "--secrets-file", ".secrets.json"], true);
const endpoint = output
  .match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\b/gi)
  ?.find((url) => new URL(url).hostname.split(".")[0] === name);
if (!endpoint)
  throw Error(
    "Could not verify a workers.dev URL. Enable workers.dev on your account and rerun setup.",
  );
setup(endpoint);
unlinkSync(session);
console.log(
  "Deployment complete. Keep this folder private. In Chrome, load the unpacked extension below or open your installed Quietpost options. Choose the pairing file in setup.\n" +
    resolve("extension") +
    "\n" +
    resolve("quietpost-pairing.json"),
);

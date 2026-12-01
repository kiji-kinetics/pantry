#!/usr/bin/env node
// Plan 99, step 3: the storage of the production stack in the Kiji account.
//
//   node scripts/plan-99/kiji-account.mjs check     --profile <folder>
//   node scripts/plan-99/kiji-account.mjs create    --profile <folder> --roots <file> --ids <file>
//   node scripts/plan-99/kiji-account.mjs write-ids --ids <file>
//
// `check` only reads. `create` makes what is missing and never changes or
// deletes a resource that exists. The profile folder is the XDG_CONFIG_HOME of
// a separate Wrangler sign-in that sees exactly one account. Or name --env: a
// file with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. The roots file holds PANTRY_STACK_DATA_ENCRYPTION_ROOT
// and PANTRY_STACK_VAULT_ROOT. No value of either file is printed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";

const root = resolve(import.meta.dirname, "../..");
const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: {
    env: { type: "string" },
    profile: { type: "string" },
    roots: { type: "string" },
    ids: { type: "string" },
  },
});
const operation = positionals[0];

/** SHA-256 of the source account id: `create` refuses that account. */
const SOURCE_ACCOUNT_DIGEST =
  "02db5d43e420688e5407cb717bcc769d375bd616d5473c066e7a0cbc77bd4370";

const DATABASES = [
  [
    "global",
    "pantry-global-apac",
    "workers/platform/migrations-global/0001_current_schema.sql",
  ],
  [
    "regional",
    "pantry-organisation-apac",
    "workers/platform/migrations-regional/0001_current_schema.sql",
  ],
];
const BUCKETS = [
  "pantry-archive-apac",
  "pantry-commerce-apac",
  "pantry-repo-binaries-apac",
];
const NAMESPACE = "pantry-policy";
const QUEUES = [
  "pantry-events",
  "pantry-cues",
  "pantry-event-dlq",
  "pantry-cue-dlq",
];
const STORE_SECRETS = [
  ["pantry-data-encryption-root", "PANTRY_STACK_DATA_ENCRYPTION_ROOT"],
  ["pantry-vault-root", "PANTRY_STACK_VAULT_ROOT"],
];

/** Each production profile: the file and the Worker name that marks it. */
const PROFILES = [
  ["workers/platform/wrangler.jsonc", "pantry"],
  ["workers/platform/wrangler.slack-ingress.jsonc", "pantry-slack-ingress"],
  ["workers/platform/wrangler.code-mode-sandbox.jsonc", "pantry-code-sandbox"],
  ["workers/platform/wrangler.model-exit.jsonc", "pantry-model-exit"],
  ["workers/platform/wrangler.chatgpt-exit.jsonc", "pantry-chatgpt-exit"],
  [
    "workers/platform/wrangler.vault-onepassword.jsonc",
    "pantry-vault-onepassword",
  ],
  ["services/commerce/wrangler.jsonc", "pantry-commerce"],
  ["apps/docs/wrangler.jsonc", "pantry-docs"],
  ["apps/storefront/wrangler.jsonc", "purin-shop"],
];

/** The ids of the source account that the profiles name until `write-ids`. */
const OLD_IDS = {
  global: "ced3f859-6a2b-4e54-bc8e-92d2dae424fa",
  regional: "130a94eb-71a6-40a9-991d-b359f36a939a",
  namespace: "1b538734635b4da481ac9cf7c3315d36",
  store: "41fe2fa0a4a64d25a120a6c00973da1d",
};

if (operation === "write-ids")
  writeIds(JSON.parse(fs.readFileSync(required("ids"), "utf8")));
else if (operation === "check" || operation === "create")
  await account(operation === "create");
else throw new Error("Choose check, create or write-ids");

function required(name) {
  if (options[name] === undefined) throw new Error(`Name --${name} <file>`);
  return options[name];
}

function envSignIn(file) {
  const env = parseEnv(fs.readFileSync(file, "utf8"));
  const id = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!/^[0-9a-f]{32}$/.test(id ?? "") || !token)
    throw new Error(
      "The env file lacks CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN",
    );
  return { id, token };
}

/** The sign-in of a Wrangler profile. `whoami` renews its short-lived token. */
async function profileSignIn(folder) {
  const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...clean } = process.env;
  execFileSync(process.execPath, [wranglerPath(), "whoami"], {
    cwd: fs.realpathSync("/tmp"),
    env: { ...clean, XDG_CONFIG_HOME: folder },
    stdio: "ignore",
  });
  const file = resolve(folder, ".wrangler/config/default.toml");
  const token = /^oauth_token = "([^"]+)"$/m.exec(
    fs.readFileSync(file, "utf8"),
  )?.[1];
  if (token === undefined) throw new Error("The profile is not signed in");
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/accounts",
    {
      headers: { authorization: `Bearer ${token}` },
    },
  );
  const { result } = await response.json();
  if (result?.length !== 1)
    throw new Error("The profile must see exactly one account");
  return { id: result[0].id, token };
}

function wranglerPath() {
  const require = createRequire(resolve(root, "workers/platform/package.json"));
  return resolve(
    dirname(require.resolve("wrangler/package.json")),
    "bin/wrangler.js",
  );
}

async function account(write) {
  const { id, token } =
    options.profile === undefined
      ? envSignIn(required("env"))
      : await profileSignIn(resolve(options.profile));
  const isSource =
    createHash("sha256").update(id).digest("hex") === SOURCE_ACCOUNT_DIGEST;
  if (write && isSource)
    throw new Error("This is the source account: create refuses it");
  const roots = write
    ? parseEnv(fs.readFileSync(required("roots"), "utf8"))
    : {};
  if (write)
    for (const [, key] of STORE_SECRETS)
      if (!roots[key]) throw new Error(`The roots file lacks ${key}`);
  if (write) required("ids");

  const api = async (path, body) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${id}${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) {
      const codes = (answer.errors ?? [])
        .map((e) => `${e.code} ${e.message}`)
        .join("; ");
      throw new Error(
        `${body === undefined ? "GET" : "POST"} ${path.split("?")[0]}: ${response.status} ${codes}`,
      );
    }
    return answer.result;
  };
  const ensure = async (label, existing, make) => {
    if (existing !== undefined) {
      console.log(`exists   ${label}`);
      return { value: existing, made: false };
    }
    if (!write) {
      console.log(`missing  ${label}`);
      return { value: undefined, made: false };
    }
    const value = await make();
    console.log(`made     ${label}`);
    return { value, made: true };
  };

  console.log(
    `account: ${(await api("")).name}${isSource ? " (the source account)" : ""}`,
  );
  const ids = { account: id };

  const databases = await api("/d1/database?per_page=100");
  for (const [key, name, baseline] of DATABASES) {
    // No location hint: the hint "apac" gave other cities than Tokyo.
    const { value, made } = await ensure(
      `D1 ${name}`,
      databases.find((database) => database.name === name)?.uuid,
      async () => (await api("/d1/database", { name })).uuid,
    );
    ids[key] = value;
    if (value === undefined) continue;
    const [probe] = await api(`/d1/database/${value}/query`, {
      sql: "SELECT count(*) AS tables FROM sqlite_master WHERE type = 'table'",
    });
    const tables = probe.results[0].tables;
    console.log(
      `         served from ${probe.meta.served_by_colo ?? probe.meta.served_by_region ?? "unknown"}, ${tables} tables`,
    );
    if (made) loadBaseline(name, value, baseline, id, token);
    else if (write && tables < 5)
      throw new Error(`${name} exists without its baseline: look at it first`);
  }

  const buckets = (await api("/r2/buckets?per_page=1000")).buckets;
  for (const name of BUCKETS)
    await ensure(
      `R2 ${name}`,
      buckets.find((b) => b.name === name)?.name,
      async () =>
        (await api("/r2/buckets", { name, locationHint: "apac" })).name,
    );

  const namespaces = await api("/storage/kv/namespaces?per_page=100");
  ids.namespace = (
    await ensure(
      `KV ${NAMESPACE}`,
      namespaces.find((n) => n.title === NAMESPACE)?.id,
      async () =>
        (await api("/storage/kv/namespaces", { title: NAMESPACE })).id,
    )
  ).value;

  const queues = await api("/queues");
  for (const name of QUEUES)
    await ensure(
      `queue ${name}`,
      queues.find((q) => q.queue_name === name)?.queue_name,
      async () => (await api("/queues", { queue_name: name })).queue_name,
    );

  const [store] = await api("/secrets_store/stores");
  ids.store = (
    await ensure("Secrets Store", store?.id, async () => {
      const made = await api("/secrets_store/stores", { name: "pantry-vault" });
      return (Array.isArray(made) ? made[0] : made).id;
    })
  ).value;
  const secrets =
    ids.store === undefined
      ? []
      : await api(`/secrets_store/stores/${ids.store}/secrets?per_page=100`);
  for (const [name, key] of STORE_SECRETS)
    await ensure(
      `secret ${name}`,
      secrets.find((s) => s.name === name)?.name,
      async () => {
        await api(`/secrets_store/stores/${ids.store}/secrets`, [
          { name, value: roots[key], scopes: ["workers"] },
        ]);
        return name;
      },
    );

  if (write) {
    fs.writeFileSync(options.ids, `${JSON.stringify(ids, null, 2)}\n`, {
      mode: 0o600,
    });
    console.log(`ids written to ${options.ids}`);
  }
}

function loadBaseline(name, databaseId, baseline, accountId, token) {
  // The file import of Wrangler: the baseline is larger than one API query.
  const wrangler = wranglerPath();
  const directory = fs.mkdtempSync(
    resolve(fs.realpathSync("/tmp"), "kiji-d1-"),
  );
  try {
    fs.writeFileSync(
      resolve(directory, "wrangler.json"),
      JSON.stringify({
        name: "kiji-d1",
        account_id: accountId,
        d1_databases: [
          { binding: "DB", database_name: name, database_id: databaseId },
        ],
      }),
    );
    execFileSync(
      process.execPath,
      [
        wrangler,
        "d1",
        "execute",
        name,
        "--remote",
        "--yes",
        "--file",
        resolve(root, baseline),
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: token,
          CLOUDFLARE_ACCOUNT_ID: accountId,
        },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    console.log(`         baseline loaded`);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function writeIds(ids) {
  for (const key of ["account", ...Object.keys(OLD_IDS)])
    if (typeof ids[key] !== "string" || ids[key].length < 32)
      throw new Error(`The ids file lacks ${key}`);
  for (const [file, name] of PROFILES) {
    const path = resolve(root, file);
    let text = fs.readFileSync(path, "utf8");
    if (text.includes(`"account_id"`))
      throw new Error(`${file} names an account already`);
    for (const [key, old] of Object.entries(OLD_IDS))
      text = text.replaceAll(old, ids[key]);
    // A container can share the name of its Worker and stands deeper; a local
    // profile can share it and stands first.
    const marker = new RegExp(`^([ \\t]*)"name": "${name}",$`, "gm");
    const matches = [...text.matchAll(marker)];
    const depth = Math.min(...matches.map((match) => match[1].length));
    const last = matches.filter((match) => match[1].length === depth).at(-1);
    if (last === undefined) throw new Error(`${file}: no profile ${name}`);
    const at = last.index + last[0].length;
    text = `${text.slice(0, at)}\n${last[1]}"account_id": "${ids.account}",${text.slice(at)}`;
    fs.writeFileSync(path, text);
    console.log(`wrote    ${file}`);
  }
  const guard = resolve(root, "scripts/worker-environment.mjs");
  const text = fs.readFileSync(guard, "utf8");
  const next = text.replace(
    "export const PRODUCTION_ACCOUNT_ID = null;",
    `export const PRODUCTION_ACCOUNT_ID = "${ids.account}";`,
  );
  if (next === text) throw new Error("PRODUCTION_ACCOUNT_ID is set already");
  fs.writeFileSync(guard, next);
  console.log("wrote    scripts/worker-environment.mjs");
}

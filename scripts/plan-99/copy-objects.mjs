#!/usr/bin/env node
// Plan 99, step 3: copies the content-addressed objects (`sha256/<hash>`) of
// one R2 bucket into a bucket of another Cloudflare account.
//
//   node scripts/plan-99/copy-objects.mjs list --from <sign-in> --bucket <name>
//   node scripts/plan-99/copy-objects.mjs copy --from <sign-in> --bucket <name> --to <sign-in> --target <name>
//
// A sign-in is `env:<file>` (CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID) or
// `profile:<folder>` (a Wrangler profile that sees one account). The copy reads
// an object from ~/.cache/repo-binaries when it is there, checks its SHA-256,
// skips a key that the target holds, and deletes nothing. It never prints a
// secret.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { dirname, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";

const root = resolve(import.meta.dirname, "../..");
const { positionals, values: o } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string" },
    bucket: { type: "string" },
    to: { type: "string" },
    target: { type: "string" },
  },
});
const API = "https://api.cloudflare.com/client/v4";
const CACHE = resolve(os.homedir(), ".cache/repo-binaries");
/** The R2 API allows 1,200 requests in 5 minutes for each account. */
const INTERVAL_MS = 270;

const source = await signIn(o.from);
const keys = await listKeys(source, o.bucket);
console.log(
  `${o.bucket}: ${keys.size} objects, ${mb([...keys.values()].reduce((a, b) => a + b, 0))} MB`,
);
const odd = [...keys.keys()].filter(
  (key) => !/^sha256\/[0-9a-f]{64}$/.test(key),
);
console.log(`keys that are not content-addressed: ${odd.length}`);
if (positionals[0] === "copy") await copy();

async function copy() {
  if (odd.length > 0)
    throw new Error("The bucket holds other keys: decide about them first");
  const target = await signIn(o.to);
  const present = await listKeys(target, o.target);
  const missing = [...keys.keys()].filter((key) => !present.has(key));
  console.log(
    `${o.target}: ${present.size} objects, ${missing.length} to copy`,
  );
  let done = 0;
  let cached = 0;
  let slot = Date.now();
  const queue = missing.values();
  // Four uploads share one rate: a small object waits longer on the network
  // than the API limit asks.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const key of queue) {
        const hash = key.slice("sha256/".length);
        const local = resolve(CACHE, hash);
        let bytes = fs.existsSync(local) ? fs.readFileSync(local) : undefined;
        if (bytes !== undefined && sha(bytes) === hash) cached += 1;
        else bytes = await withRetry(source, () => read(source, o.bucket, key));
        if (sha(bytes) !== hash)
          throw new Error(`${key}: the bytes do not match the key`);
        slot = Math.max(slot + INTERVAL_MS, Date.now());
        await new Promise((r) => setTimeout(r, slot - Date.now()));
        await withRetry(target, () => write(target, o.target, key, bytes));
        done += 1;
        if (done % 250 === 0)
          console.log(`copied ${done} of ${missing.length}`);
      }
    }),
  );
  console.log(`copied ${done} (${cached} from the local cache)`);
  const after = await listKeys(target, o.target);
  const absent = [...keys.entries()].filter(
    ([key, size]) => after.get(key) !== size,
  );
  console.log(
    absent.length === 0
      ? `check: all ${keys.size} keys are in ${o.target} with the same size`
      : `check: ${absent.length} keys differ`,
  );
  if (absent.length > 0) process.exitCode = 1;
}

async function listKeys({ id, token }, bucket) {
  const found = new Map();
  let cursor;
  do {
    const query = new URLSearchParams({
      per_page: "1000",
      ...(cursor ? { cursor } : {}),
    });
    const response = await fetch(
      `${API}/accounts/${id}/r2/buckets/${bucket}/objects?${query}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!response.ok) throw new Error(`list ${bucket}: ${response.status}`);
    const answer = await response.json();
    for (const object of answer.result) found.set(object.key, object.size);
    cursor = answer.result_info?.is_truncated
      ? answer.result_info.cursor
      : undefined;
  } while (cursor);
  return found;
}

async function read({ id, token }, bucket, key) {
  const response = await fetch(
    `${API}/accounts/${id}/r2/buckets/${bucket}/objects/${key}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  if (!response.ok) throw new Error(`get ${key}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function write({ id, token }, bucket, key, body) {
  const response = await fetch(
    `${API}/accounts/${id}/r2/buckets/${bucket}/objects/${key}`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/octet-stream",
      },
      body,
    },
  );
  if (!response.ok) throw new Error(`put ${key}: ${response.status}`);
}

/** Runs a request again after a pause, and after a new sign-in on a 401. */
async function withRetry(account, action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      if (attempt === 6 || / 40[34]$/.test(error.message)) throw error;
      if (/ 401$/.test(error.message)) {
        account.renewal ??= signIn(account.spec).then((fresh) => {
          account.token = fresh.token;
          account.renewal = undefined;
        });
        await account.renewal;
      } else await new Promise((r) => setTimeout(r, 10_000 * attempt));
    }
  }
}

async function signIn(spec) {
  const [kind, ...rest] = (spec ?? "").split(":");
  const path = rest.join(":");
  if (kind === "env") {
    const env = parseEnv(fs.readFileSync(path, "utf8"));
    return {
      spec,
      id: env.CLOUDFLARE_ACCOUNT_ID,
      token: env.CLOUDFLARE_API_TOKEN,
    };
  }
  if (kind !== "profile")
    throw new Error("A sign-in is env:<file> or profile:<folder>");
  const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...clean } = process.env;
  const require = createRequire(resolve(root, "workers/platform/package.json"));
  const wrangler = resolve(
    dirname(require.resolve("wrangler/package.json")),
    "bin/wrangler.js",
  );
  const env = path === "default" ? clean : { ...clean, XDG_CONFIG_HOME: path };
  execFileSync(process.execPath, [wrangler, "whoami"], {
    cwd: fs.realpathSync("/tmp"),
    env,
    stdio: "ignore",
  });
  const folder =
    path === "default"
      ? resolve(os.homedir(), "Library/Preferences/.wrangler")
      : resolve(path, ".wrangler");
  const text = fs.readFileSync(resolve(folder, "config/default.toml"), "utf8");
  const token = /^oauth_token = "([^"]+)"$/m.exec(text)?.[1];
  const response = await fetch(`${API}/accounts`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const { result } = await response.json();
  if (result?.length !== 1)
    throw new Error("The profile must see exactly one account");
  return { spec, id: result[0].id, token };
}

function sha(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function mb(bytes) {
  return Math.round(bytes / 1e6);
}

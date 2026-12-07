#!/usr/bin/env node
// Refactor 19, release step 1: a read-only check of production before the
// engine release. Engine schemas 101 and 102 delete, with no way back:
//   - merchant API keys (schema 101),
//   - webhook subscriptions other than `pantry`, with their deliveries (101),
//   - Stripe payment accounts and PaymentIntents (102).
// This script reads those records from the engine that production runs now,
// through its admin routes, and prints what the release would delete.
//
// It sends GET requests only. It reads the operator token of the engine from
// a git-ignored env file and never prints it. It prints derived facts only:
// counts, kinds, states, providers and the host of a webhook address.
//
// Usage (from the repository root):
//   node scripts/refactor-19-production-read.mjs --merchant <merchant id> [...]
//   node scripts/refactor-19-production-read.mjs            # merchants from D1
// Options:
//   --merchant <id>   a merchant to read; repeat for more. Without it, the
//                     script reads the merchant bindings of the regional D1
//                     database with Wrangler (read only), which needs a
//                     Wrangler sign-in to the account that runs production.
//   --origin <url>    the engine address (default https://commerce.pantry.kiji.sh)
//   --env-file <path> the file with PANTRY_STACK_COMMERCE_SERVICE_TOKEN,
//                     from the current folder (default .env.local.production;
//                     a worktree has no env file, so run from the main clone)
//   --out <path>      also write the report as JSON
// Exit code: 0 when the release deletes nothing, 1 when it deletes something,
// 2 when a read failed.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({
  options: {
    merchant: { type: "string", multiple: true },
    origin: { type: "string", default: "https://commerce.pantry.kiji.sh" },
    "env-file": { type: "string", default: ".env.local.production" },
    out: { type: "string" },
  },
});

const token = readToken(resolve(values["env-file"]));
const merchants =
  values.merchant !== undefined && values.merchant.length > 0
    ? values.merchant
    : merchantsFromD1();

const report = {
  readAt: new Date().toISOString(),
  origin: values.origin,
  merchants: [],
};
let failed = false;
let deletes = false;
for (const merchantId of merchants) {
  const entry = { merchantId, ...(await readMerchant(merchantId)) };
  report.merchants.push(entry);
  if (entry.failures.length > 0) failed = true;
  if (
    entry.deleted.apiKeys +
      entry.deleted.webhookSubscriptions +
      entry.deleted.stripeAccounts >
    0
  )
    deletes = true;
  print(entry);
}
if (values.out !== undefined)
  writeFileSync(resolve(values.out), `${JSON.stringify(report, null, 2)}\n`);
console.log(
  failed
    ? "RESULT: a read failed; the check is not complete."
    : deletes
      ? "RESULT: the release deletes the records above. Decide before the release."
      : "RESULT: the release deletes no API key, no outside webhook subscription and no Stripe account.",
);
process.exitCode = failed ? 2 : deletes ? 1 : 0;

function readToken(path) {
  const line = readFileSync(path, "utf8")
    .split("\n")
    .map((text) => text.trim())
    .find((text) =>
      text
        .replace(/^export\s+/, "")
        .startsWith("PANTRY_STACK_COMMERCE_SERVICE_TOKEN="),
    );
  if (line === undefined)
    throw new Error(`PANTRY_STACK_COMMERCE_SERVICE_TOKEN is not in ${path}`);
  const value = line
    .slice(line.indexOf("=") + 1)
    .trim()
    .replace(/^["']|["']$/g, "");
  if (value.length < 16) throw new Error(`the token in ${path} is too short`);
  return value;
}

function merchantsFromD1() {
  const output = execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "pantry-organisation-apac",
      "--env",
      "production",
      "--remote",
      "--json",
      "--command",
      "SELECT DISTINCT merchant_id FROM commerce_merchant_binding",
    ],
    {
      cwd: join(root, "workers/platform"),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const parsed = JSON.parse(output);
  if (!Array.isArray(parsed))
    throw new Error(
      "Wrangler could not read the merchant bindings; pass --merchant <id>",
    );
  return parsed.flatMap((result) =>
    result.results.map((row) => row.merchant_id),
  );
}

async function readMerchant(merchantId) {
  const failures = [];
  const base = `${values.origin}/v1/admin/merchants/${encodeURIComponent(merchantId)}`;
  const read = async (path, key) => {
    const response = await fetch(`${base}/${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    if (!response.ok) {
      failures.push(`${path}: HTTP ${response.status}`);
      return [];
    }
    const body = await response.json();
    const list = body?.[key];
    if (!Array.isArray(list)) {
      failures.push(`${path}: no list "${key}" in the answer`);
      return [];
    }
    return list;
  };
  const accounts = await read("payment-accounts", "accounts");
  const credentials = await read("api-credentials", "credentials");
  const subscriptions = await read("webhook-subscriptions", "subscriptions");

  const paymentAccounts = accounts.map((account) =>
    pick(account, [
      "provider",
      "state",
      "status",
      "mode",
      "livemode",
      "environment",
      "chargesEnabled",
      "payoutsEnabled",
    ]),
  );
  const apiCredentials = credentials.map((credential) =>
    pick(credential, [
      "kind",
      "appId",
      "label",
      "state",
      "createdAt",
      "revokedAt",
      "expiresAt",
    ]),
  );
  const webhookSubscriptions = subscriptions.map((subscription) => ({
    ...pick(subscription, [
      "subscriptionId",
      "id",
      "state",
      "status",
      "createdAt",
    ]),
    host: hostOf(
      subscription.url ?? subscription.endpointUrl ?? subscription.address,
    ),
    topics: Array.isArray(subscription.topics)
      ? subscription.topics.length
      : undefined,
  }));
  const subscriptionId = (subscription) =>
    subscription.subscriptionId ?? subscription.id;
  return {
    failures,
    paymentAccounts,
    apiCredentials,
    webhookSubscriptions,
    deleted: {
      apiKeys: apiCredentials.filter(
        (credential) =>
          credential.kind === "api_key" && credential.state === "active",
      ).length,
      webhookSubscriptions: webhookSubscriptions.filter(
        (subscription) => subscriptionId(subscription) !== "pantry",
      ).length,
      stripeAccounts: paymentAccounts.filter(
        (account) => account.provider === "stripe",
      ).length,
    },
  };
}

function pick(object, keys) {
  const out = {};
  for (const key of keys)
    if (object?.[key] !== undefined) out[key] = object[key];
  return out;
}

function hostOf(address) {
  if (typeof address !== "string") return undefined;
  try {
    return new URL(address).host;
  } catch {
    return "(not a URL)";
  }
}

function print(entry) {
  console.log(`Merchant ${entry.merchantId}`);
  for (const failure of entry.failures)
    console.log(`  read failed: ${failure}`);
  console.log(`  payment accounts: ${JSON.stringify(entry.paymentAccounts)}`);
  console.log(`  API credentials: ${JSON.stringify(entry.apiCredentials)}`);
  console.log(
    `  webhook subscriptions: ${JSON.stringify(entry.webhookSubscriptions)}`,
  );
  console.log(
    `  the release deletes: ${entry.deleted.apiKeys} active API keys, ${entry.deleted.webhookSubscriptions} webhook subscriptions, ${entry.deleted.stripeAccounts} Stripe accounts`,
  );
}

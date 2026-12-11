#!/usr/bin/env node
// Fails when a pack of the ledger engine loses a code that a release
// published (src/packs/published.json), or changes its group or its rate
// (Plan 110). A pack only adds a tax category or an invoice state, so each
// posted line reads as it was posted, and a new code raises the version of
// its pack. With --write, the file records the codes of each pack.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  JP_INVOICE_STATES,
  JP_PACK_VERSION,
  JP_TAX_CATEGORIES,
} from "../src/packs/jp/tax.ts";
import {
  PLAIN_PACK_VERSION,
  PLAIN_TAX_CATEGORIES,
} from "../src/packs/plain.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const publishedPath = join(root, "src/packs/published.json");
const packs = {
  jp: {
    version: JP_PACK_VERSION,
    taxCategories: JP_TAX_CATEGORIES,
    invoiceStates: JP_INVOICE_STATES,
  },
  plain: {
    version: PLAIN_PACK_VERSION,
    taxCategories: PLAIN_TAX_CATEGORIES,
    invoiceStates: [],
  },
};
const current = Object.fromEntries(
  Object.entries(packs).map(([name, pack]) => [
    name,
    {
      version: pack.version,
      taxCategories: Object.fromEntries(
        pack.taxCategories.map((each) => [
          each.code,
          { group: each.group, ratePercent: each.ratePercent },
        ]),
      ),
      invoiceStates: pack.invoiceStates.map((each) => each.code),
    },
  ]),
);
const published = JSON.parse(readFileSync(publishedPath, "utf8"));
const problems = [];
for (const [name, before] of Object.entries(published)) {
  const now = current[name];
  if (now === undefined) {
    problems.push(`the pack ${name} is gone`);
    continue;
  }
  for (const [code, category] of Object.entries(before.taxCategories)) {
    const kept = now.taxCategories[code];
    if (kept === undefined)
      problems.push(`${name}: the tax category ${code} is gone`);
    else if (JSON.stringify(kept) !== JSON.stringify(category))
      problems.push(
        `${name}: the tax category ${code} changed its group or rate`,
      );
  }
  for (const code of before.invoiceStates)
    if (!now.invoiceStates.includes(code))
      problems.push(`${name}: the invoice state ${code} is gone`);
  const added =
    Object.keys(now.taxCategories).some(
      (code) => before.taxCategories[code] === undefined,
    ) || now.invoiceStates.some((code) => !before.invoiceStates.includes(code));
  if (now.version < before.version)
    problems.push(`${name}: the version fell below ${before.version}`);
  else if (added && now.version === before.version)
    problems.push(`${name}: a new code needs a new version of the pack`);
}
if (problems.length > 0) {
  console.error(
    `A pack only adds a code (services/ledger/src/packs/pack.ts):\n  ${problems.join("\n  ")}`,
  );
  process.exit(1);
}
if (JSON.stringify(published) !== JSON.stringify(current)) {
  if (process.argv.includes("--write")) {
    writeFileSync(publishedPath, `${JSON.stringify(current, null, 2)}\n`);
    console.log("ledger packs: wrote published.json");
  } else {
    console.error(
      "services/ledger/src/packs/published.json is behind the packs; run node services/ledger/scripts/check-packs.mjs --write",
    );
    process.exit(1);
  }
} else
  console.log(
    `ledger packs: ${Object.keys(current).length} packs only add codes`,
  );

// Builds the exact instructions and prompt of the product read from the source.
import { readFileSync, writeFileSync } from "node:fs";
const [, , root, out] = process.argv;
const src = readFileSync(`${root}/areas/books/server/receipt-read.ts`, "utf8");
const block = src.slice(
  src.indexOf("export const RECEIPT_READ_INSTRUCTIONS ="),
  src.indexOf("/** The prompt of the read"),
);
const instructions = Function(
  `return ${block.replace("export const RECEIPT_READ_INSTRUCTIONS =", "").trim().replace(/;$/, "")}`,
)();
const { jpChartTemplate } = await import(
  `${root}/packages/ledger-contracts/src/packs/jp-chart.ts`
);
const accounts = jpChartTemplate("company").accounts.filter(
  (a) => a.kind === "expense",
);
const prompt = JSON.stringify({
  task: "Read the receipt in the image.",
  expenseAccounts: accounts.map((a) => ({
    code: a.code,
    name: `${a.nameJa} (${a.nameEn})`,
  })),
});
writeFileSync(out, JSON.stringify({ instructions, prompt }));
console.log(instructions.length, accounts.length);

#!/usr/bin/env node
// The filled forms of the paper journey (Plan 113, proof 6) as pictures, so
// that a person can look at them. The journey
// workers/platform/tests/e2e/books-paper-forms.test.ts writes each filled form
// to output/plan-113/paper/; this script renders each page of each PDF there
// to output/plan-113/paper/png/<form>-<page>.png with pdftoppm (poppler).
//
// The journey fills the real blank forms of the tax office when they are in
// output/plan-113/paper/blank/, and plain pages of the same size when they
// are not, because a journey reaches no outside site. `--blanks` downloads
// each blank PDF that a layout names (booksPaperPdfUrls) to that folder
// first, as one JSON file with its URL and its bytes in base64, which the
// journey reads.
//
//   node scripts/books-paper-preview.mjs              render the filled forms
//   node scripts/books-paper-preview.mjs --blanks     download the blanks only
//   node scripts/books-paper-preview.mjs --dpi 150    render at 150 dpi (100)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PAPER = join(ROOT, "output/plan-113/paper");
const BLANKS = join(PAPER, "blank");
const PICTURES = join(PAPER, "png");
const BLANK_BYTE_LIMIT = 8 * 1024 * 1024;

const args = process.argv.slice(2);
const dpiAt = args.indexOf("--dpi");
if (args.includes("--blanks")) await downloadBlanks();
else render(dpiAt === -1 ? 100 : Number(args[dpiAt + 1]));

/** The file of a blank in the folder: the path of its URL, with hyphens. */
function blankFileName(url) {
  return `${new URL(url).pathname
    .replace(/^\//u, "")
    .replace(/[^a-z0-9]+/giu, "-")
    .toLowerCase()}.json`;
}

async function downloadBlanks() {
  // Node strips the types of the contract (Node 23.6 and later).
  const { booksPaperPdfUrls } = await import(
    join(ROOT, "areas/books/contract/ui/tax-paper.ts")
  );
  mkdirSync(BLANKS, { recursive: true });
  for (const url of booksPaperPdfUrls()) {
    const file = join(BLANKS, blankFileName(url));
    if (existsSync(file)) continue;
    const response = await fetch(url, {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; pantry-paper-preview)",
      },
      redirect: "error",
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const pdf = new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
    if (!response.ok || !pdf || bytes.length > BLANK_BYTE_LIMIT) {
      console.error(`Not a blank form: ${url} (${response.status})`);
      process.exitCode = 1;
      continue;
    }
    writeFileSync(
      file,
      JSON.stringify({ url, base64: Buffer.from(bytes).toString("base64") }),
    );
    console.log(`${basename(file)} ← ${url}`);
  }
}

function render(dpi) {
  if (!existsSync(PAPER)) {
    console.error(
      `No ${PAPER}: run the journey books-paper-forms.test.ts first.`,
    );
    process.exit(1);
  }
  rmSync(PICTURES, { recursive: true, force: true });
  mkdirSync(PICTURES, { recursive: true });
  const forms = readdirSync(PAPER).filter((name) => name.endsWith(".pdf"));
  for (const name of forms)
    execFileSync("pdftoppm", [
      "-r",
      String(dpi),
      "-png",
      join(PAPER, name),
      join(PICTURES, name.replace(/\.pdf$/u, "")),
    ]);
  console.log(`${forms.length} forms → ${PICTURES}`);
}

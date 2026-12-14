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
// each blank PDF that a layout names (booksPaperBlanks) to that folder
// first, as one JSON file with its URL and its bytes in base64, which the
// journey reads. Each layout pins the SHA-256 of its blank: a blank with
// another hash is a new print of the office, which needs a new layout, and
// the script names it.
//
// `--read` checks the filled forms with a reader: pdftotext (poppler)
// decrypts each filled PDF, and its text must hold the characters of each
// mark that the journey drew (books-paper-forms.json), and no other ones
// beyond the text of the blank.
//
//   node scripts/books-paper-preview.mjs              render the filled forms
//   node scripts/books-paper-preview.mjs --blanks     download the blanks only
//   node scripts/books-paper-preview.mjs --read       check the filled text
//   node scripts/books-paper-preview.mjs --dpi 150    render at 150 dpi (100)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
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
else if (args.includes("--read")) readFilled();
else render(dpiAt === -1 ? 100 : Number(args[dpiAt + 1]));

/** The file of a blank in the folder: the path of its URL, with hyphens. */
function blankFileName(url) {
  return `${new URL(url).pathname
    .replace(/^\//u, "")
    .replace(/[^a-z0-9]+/giu, "-")
    .toLowerCase()}.json`;
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function downloadBlanks() {
  // Node strips the types of the contract (Node 23.6 and later).
  const { booksPaperBlanks } = await import(
    join(ROOT, "areas/books/contract/ui/tax-paper.ts")
  );
  mkdirSync(BLANKS, { recursive: true });
  for (const blank of booksPaperBlanks()) {
    const { url } = blank;
    const file = join(BLANKS, blankFileName(url));
    if (existsSync(file)) {
      const kept = Buffer.from(
        JSON.parse(readFileSync(file, "utf8")).base64,
        "base64",
      );
      if (sha256(kept) !== blank.sha256) changed(url, basename(file));
      continue;
    }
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
    if (sha256(bytes) !== blank.sha256) changed(url, null);
    writeFileSync(
      file,
      JSON.stringify({ url, base64: Buffer.from(bytes).toString("base64") }),
    );
    console.log(`${basename(file)} ← ${url}`);
  }
}

function changed(url, kept) {
  console.error(
    `Changed blank, its layout needs a new measure: ${url}${kept === null ? "" : ` (the file ${kept})`}`,
  );
  process.exitCode = 1;
}

/** The count of each character of a text, without white space. */
function characters(text) {
  const counts = new Map();
  for (const character of text.replace(/\s/gu, ""))
    counts.set(character, (counts.get(character) ?? 0) + 1);
  return counts;
}

/** The text of a PDF as poppler reads it, which decrypts the file. */
function pdfText(path) {
  return execFileSync("pdftotext", ["-q", path, "-"], { encoding: "utf8" });
}

function readFilled() {
  const report = JSON.parse(
    readFileSync(join(PAPER, "books-paper-forms.json"), "utf8"),
  );
  const blankText = new Map();
  for (const name of existsSync(BLANKS) ? readdirSync(BLANKS) : []) {
    const { url, base64 } = JSON.parse(
      readFileSync(join(BLANKS, name), "utf8"),
    );
    const path = join(PAPER, `.blank-${name}.pdf`);
    writeFileSync(path, Buffer.from(base64, "base64"));
    blankText.set(url, pdfText(path));
    rmSync(path);
  }
  let faults = 0;
  for (const form of report.filled) {
    const read = characters(pdfText(join(PAPER, form.file)));
    for (const [character, count] of characters(
      blankText.get(form.pdfUrl) ?? "",
    ))
      read.set(character, (read.get(character) ?? 0) - count);
    const drawn = characters(form.drawn.join(""));
    const differ = [...new Set([...read.keys(), ...drawn.keys()])].filter(
      (character) => (read.get(character) ?? 0) !== (drawn.get(character) ?? 0),
    );
    if (differ.length > 0) {
      faults += 1;
      console.error(`${form.file}: the reader differs on ${differ.join(" ")}`);
    }
  }
  console.log(
    `${report.filled.length - faults} of ${report.filled.length} filled forms read as drawn`,
  );
  if (faults > 0) process.exitCode = 1;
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

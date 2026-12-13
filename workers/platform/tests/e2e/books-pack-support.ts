// The pack of a month as the Books page downloads it (Plan 110 phase 4), and
// readers of its ZIP file and its CSV files, for the Books journeys.
import { exports } from "cloudflare:workers";
import { expect } from "vitest";

import { commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";

export function packOf(
  organisationId: string,
  session: Parameters<typeof commerceHeaders>[0],
  value: string,
): Promise<Response> {
  return exports.default.fetch(
    `${controlBase(organisationId)}/books/months/${value}/pack`,
    { headers: commerceHeaders(session) },
  );
}

/** The stored files of a ZIP file, by the central directory, in its order. */
export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    expect(view.getUint16(at + 10, true)).toBe(0);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    );
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    files.set(name, bytes.slice(start, start + size));
    at += 46 + nameLength;
  }
  return files;
}

export function text(files: Map<string, Uint8Array>, path: string): string {
  const bytes = files.get(path);
  if (bytes === undefined) throw new Error(`No ${path} in the pack`);
  // Keep the byte order mark: the file must start with it. A byte that is
  // not UTF-8 fails the read.
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

/** The rows of a CSV file with fields in quotes, after its BOM. */
export function csvRows(value: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = value.replace(/^﻿/u, "");
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]!;
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" && body[index + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      index += 1;
    } else field += char;
  }
  return rows;
}

/** The month before a YYYY-MM month. */
export function previousMonth(value: string): string {
  const [year, number] = value.split("-").map(Number) as [number, number];
  return number === 1
    ? `${year - 1}-12`
    : `${year}-${String(number - 1).padStart(2, "0")}`;
}

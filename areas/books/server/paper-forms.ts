import type { Result } from "@kiji-kinetics/kernel/result";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { sha256Hex } from "@kiji-kinetics/std";
import { booksPaperLayout } from "@kiji-kinetics/area-books-contract/ui/tax-paper";

import type { BooksFailure } from "./ledger-scope";

const DAY_SECONDS = 86_400;
const BLANK_BYTE_LIMIT = 8 * 1024 * 1024;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

type BooksPaperFailure = BooksFailure & Readonly<{ form?: string }>;

export async function readBooksPaperBlank(
  key: string,
): Promise<Result<ArrayBuffer, BooksPaperFailure>> {
  const layout = booksPaperLayout(key);
  if (layout === undefined)
    return { ok: false, error: { code: "not_found", status: 404 } };
  const url = layout.pdfUrl;
  const measured = async (bytes: ArrayBuffer) =>
    (await sha256Hex(bytes)) === layout.pdfSha256;
  const cache = caches.default;
  const kept = await cache.match(url);
  if (kept !== undefined) {
    const bytes = await kept.arrayBuffer();
    if (await measured(bytes)) return { ok: true, value: bytes };
    await cache.delete(url);
  }
  const bytes = await fetchBlank(url);
  if (bytes === null)
    return {
      ok: false,
      error: { code: "books_paper_unavailable", status: 503 },
    };
  if (!(await measured(bytes)))
    return {
      ok: false,
      error: { code: "books_paper_changed", status: 502, form: layout.code },
    };
  await cache.put(
    url,
    new Response(bytes, {
      headers: {
        "content-type": "application/pdf",
        "cache-control": `public, max-age=${DAY_SECONDS}`,
      },
    }),
  );
  return { ok: true, value: bytes };
}

async function fetchBlank(url: string): Promise<ArrayBuffer | null> {
  let response: Response;
  try {
    response = await runtimeFetch(url, {
      headers: { accept: "application/pdf" },
      redirect: "manual",
    });
  } catch {
    return null;
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    return null;
  }
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > BLANK_BYTE_LIMIT) {
    await response.body?.cancel();
    return null;
  }
  const bytes = await response.arrayBuffer();
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 5));
  return bytes.byteLength <= BLANK_BYTE_LIMIT &&
    PDF_MAGIC.every((byte, index) => head[index] === byte)
    ? bytes
    : null;
}

// The blank forms of the paper route of a return (Plan 113, design 5, route
// 1). The Books page fills a blank form of the tax office in the browser; the
// Worker gives it the blank PDF, which the browser cannot read from the site
// of the tax office. The key of a layout picks the PDF that the layout names,
// so no request can make the Worker fetch another address. The Cache API
// keeps each PDF for a day, so the Worker asks the tax office at most once a
// day for a form in each data centre.
//
// Each layout pins the SHA-256 of the PDF that its positions were measured
// on. A blank with another hash is a new print of the office: the Worker
// refuses it and keeps nothing, so the page draws no box on a form whose
// boxes may have moved. The person prints the plain sheet of the boxes.
import type { Result } from "@kiji-kinetics/kernel/result";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { sha256Hex } from "@kiji-kinetics/std";
import { booksPaperLayout } from "@kiji-kinetics/area-books-contract/ui/tax-paper";

import type { BooksFailure } from "./ledger-scope";

const DAY_SECONDS = 86_400;
/** The largest blank form: the scans of the tax office are under 2 MB. */
const BLANK_BYTE_LIMIT = 8 * 1024 * 1024;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"

/** A refusal of the paper route; `form` names the form of a changed blank. */
type BooksPaperFailure = BooksFailure & Readonly<{ form?: string }>;

/** The blank PDF of the layout with this key, as it was measured. */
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
    // A copy from before the pin: the tax office answers again.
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

/**
 * The bytes of a blank form, or null when the tax office does not answer a
 * PDF. A redirect is not followed: the layout names the exact file.
 */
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

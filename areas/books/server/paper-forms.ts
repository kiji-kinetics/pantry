// The blank forms of the paper route of a return (Plan 113, design 5, route
// 1). The Books page fills a blank form of the tax office in the browser; the
// Worker gives it the blank PDF, which the browser cannot read from the site
// of the tax office. The key of a layout picks the PDF that the layout names,
// so no request can make the Worker fetch another address. The Cache API
// keeps each PDF for a day, so the Worker asks the tax office at most once a
// day for a form in each data centre.
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { booksPaperLayout } from "@kiji-kinetics/area-books-contract/ui/tax-paper";

import type { BooksResult } from "./ledger-scope";

const DAY_SECONDS = 86_400;
/** The largest blank form: the scans of the tax office are under 2 MB. */
const BLANK_BYTE_LIMIT = 8 * 1024 * 1024;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"

/** The blank PDF of the layout with this key. */
export async function readBooksPaperBlank(
  key: string,
): Promise<BooksResult<ArrayBuffer>> {
  const layout = booksPaperLayout(key);
  if (layout === undefined)
    return { ok: false, error: { code: "not_found", status: 404 } };
  const url = layout.pdfUrl;
  const cache = caches.default;
  const kept = await cache.match(url);
  if (kept !== undefined) return { ok: true, value: await kept.arrayBuffer() };
  const bytes = await fetchBlank(url);
  if (bytes === null)
    return {
      ok: false,
      error: { code: "books_paper_unavailable", status: 503 },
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

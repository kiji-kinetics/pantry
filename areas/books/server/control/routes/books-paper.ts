import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

import { readBooksPaperBlank } from "../../paper-forms";

const KEY = /^[a-z0-9_]{1,64}(-[a-z]{1,16})?$/u;

/**
 * The paper route of a return (Plan 113), a part of the Books routes; only an
 * admin and the owner reach it:
 *
 *   GET …/books/paper/<key>   the blank PDF of the tax office that the layout
 *                             with this key names (`booksPaperKey`), when it
 *                             is the file that the layout was measured on;
 *                             else 502 `books_paper_changed` with the code
 *                             of the form (`form`)
 *
 * Null means that the path is not of the paper route.
 */
export async function readBooksPaperRoute(
  rest: readonly string[],
): Promise<Response | null> {
  const [first, key] = rest;
  if (first !== "paper" || rest.length !== 2) return null;
  if (!KEY.test(key ?? "")) return controlError("not_found", 404);
  const blank = await readBooksPaperBlank(key!);
  if (!blank.ok) {
    const { code, status, form } = blank.error;
    return controlJson(
      { ok: false, error: code, ...(form === undefined ? {} : { form }) },
      status,
    );
  }
  return new Response(blank.value, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": "attachment",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=86400",
    },
  });
}

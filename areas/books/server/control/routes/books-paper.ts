import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

import { readBooksPaperBlank } from "../../paper-forms";

const KEY = /^[a-z0-9_]{1,64}(-[a-z]{1,16})?$/u;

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

import { localText } from "./language";
import type { DemoShop } from "./shop";

/*
 * What an area of the demo answers. `path` is the part of the address after
 * the Organisation, with no query.
 */
export type DemoRequest = Readonly<{
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  shop: DemoShop;
}>;

export type DemoAnswer = Readonly<{ status: number; body: unknown }>;

/** The answers of one area; null when the request belongs to another one. */
export type DemoArea = (request: DemoRequest) => DemoAnswer | null;

export function ok(body: object): DemoAnswer {
  return { status: 200, body: { ok: true, ...body } };
}

export function refused(
  error: string,
  message: string,
  status = 409,
): DemoAnswer {
  return { status, body: { ok: false, error, message } };
}

/** The refusal of a change; `details` are the other fields of its route. */
export function notSaved(details: object = {}): DemoAnswer {
  return {
    status: 409,
    body: {
      ok: false,
      error: "demo_not_saved",
      message: localText(
        "This is example data. The change was not saved.",
        "これは見本のデータです。変更は保存されていません。",
      ),
      ...details,
    },
  };
}

export const NOT_SAVED = notSaved();

export function isRead(request: DemoRequest): boolean {
  return request.method === "GET";
}

/** The window of a period read, in milliseconds. */
export function windowOf(
  query: URLSearchParams,
): Readonly<{ from: number; to: number }> {
  return { from: Number(query.get("from")), to: Number(query.get("to")) };
}

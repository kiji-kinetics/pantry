// Fetches that leave through the Organisation's link-fetch Actor: the public
// address that the fake resolver gives and the link-fetch binding of an Actor.
import { HttpResponse, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";

/** The resolver's answer: one public address for an A query, none for others. */
export function resolvePublicAddress({
  request,
}: Parameters<HttpResponseResolver>[0]): Response {
  return HttpResponse.json({
    Status: 0,
    Answer:
      new URL(request.url).searchParams.get("type") === "A"
        ? [{ type: 1, data: "93.184.216.34" }]
        : [],
  });
}

/**
 * Stands in for the link-fetch Actor of a fake public page: it answers each
 * fetch with the page's text and records the link.
 */
export class PublicPage {
  readonly fetched: string[] = [];
  readonly #text: string;

  constructor(text: string) {
    this.#text = text;
  }

  getByName(): this {
    return this;
  }

  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const raw: unknown = await new Request(input, init).json();
    if (!isRecord(raw) || typeof raw.url !== "string")
      throw new Error("The fetch request has no link");
    this.fetched.push(raw.url);
    return HttpResponse.json({
      status: 200,
      contentType: "text/plain",
      location: null,
      bodyBase64: btoa(this.#text),
    });
  }
}

/** Points the Actor's link-fetch binding at `linkFetch`. */
export function bindLinkFetch(linkFetch: object, actor: object): void {
  const bindings = Reflect.get(actor, "env");
  if (!isRecord(bindings)) throw new Error("The Actor has no environment");
  Object.defineProperty(bindings, "MESSAGE_LINK_FETCH", {
    configurable: true,
    value: linkFetch,
  });
}

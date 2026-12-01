// The transport between a page and the payment frame. Every message carries
// the request that the page opened for one document of the frame. Each side
// takes a message only from the exact window, at the exact origin, for the
// exact request, and sends only to the exact origin, never to `*`.
import { exactly, isText, randomId } from "./checks.ts";

const CHANNEL = "purin-checkout-1";
/** How often the page says hello until the frame's document answers. */
const HELLO_MS = 200;

type Envelope = Readonly<{ request: string; body: unknown }>;

/** The window that a message must come from, and its origin. */
type Sender = Readonly<{ window: Window; origin: string }>;

function parseEnvelope(
  event: MessageEvent,
  sender: Sender | null,
): Envelope | null {
  if (
    sender === null ||
    event.source !== sender.window ||
    event.origin !== sender.origin
  )
    return null;
  const data = exactly(event.data, ["channel", "request", "body"]);
  return data?.channel === CHANNEL && isText(data.request, 64)
    ? { request: data.request, body: data.body }
    : null;
}

function post(to: Sender, request: string, body: unknown): void {
  to.window.postMessage({ channel: CHANNEL, request, body }, to.origin);
}

function bodyType(body: unknown): unknown {
  return exactly(body, ["type"])?.type;
}

type PageSide = Readonly<{
  send(body: unknown): void;
  close(): void;
}>;

/**
 * The page's side. The frame can load a new document, for example when a
 * provider sends the buyer back. Each document gets its own request, so a late
 * message of the old one counts no more.
 */
export function openFrame(
  frame: HTMLIFrameElement,
  origin: string,
  handlers: Readonly<{
    /** A document of the frame answered. */
    onReady(): void;
    onMessage(body: unknown): void;
  }>,
): PageSide {
  let request = randomId();
  let ready = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const peer = (): Sender | null =>
    frame.contentWindow === null
      ? null
      : { window: frame.contentWindow, origin };
  const hello = (): void => {
    const to = peer();
    if (to !== null) post(to, request, { type: "hello" });
  };
  const greet = (): void => {
    if (timer !== null) clearInterval(timer);
    hello();
    timer = setInterval(hello, HELLO_MS);
  };
  const onLoad = (): void => {
    ready = false;
    request = randomId();
    greet();
  };
  const onMessage = (event: MessageEvent): void => {
    const message = parseEnvelope(event, peer());
    if (message === null || message.request !== request) return;
    if (bodyType(message.body) === "ready") {
      if (ready) return;
      ready = true;
      if (timer !== null) clearInterval(timer);
      handlers.onReady();
    } else if (ready) handlers.onMessage(message.body);
  };
  window.addEventListener("message", onMessage);
  frame.addEventListener("load", onLoad);
  return {
    send(body) {
      const to = peer();
      if (to !== null) post(to, request, body);
    },
    close() {
      if (timer !== null) clearInterval(timer);
      window.removeEventListener("message", onMessage);
      frame.removeEventListener("load", onLoad);
    },
  };
}

type FrameSide = Readonly<{
  /** The origin of the page, as the browser named it. */
  parentOrigin: string;
  send(body: unknown): void;
}>;

/**
 * The frame's side. It answers one page: the window that embeds it, at the
 * origin of its first hello. The engine then checks that origin against the
 * sites of the storefront, and it answers nothing to any other page.
 */
export function acceptPage(
  onPage: (page: FrameSide) => (body: unknown) => void,
): void {
  if (window.parent === window) return;
  let peer: Sender | null = null;
  let request: string | null = null;
  let handle: ((body: unknown) => void) | null = null;
  window.addEventListener("message", (event) => {
    const sender =
      peer ??
      (/^https?:\/\//u.test(event.origin)
        ? { window: window.parent, origin: event.origin }
        : null);
    const message = parseEnvelope(event, sender);
    if (message === null || sender === null) return;
    if (request === null) {
      if (bodyType(message.body) !== "hello") return;
      const own = message.request;
      peer = sender;
      request = own;
      handle = onPage({
        parentOrigin: sender.origin,
        send: (body) => post(sender, own, body),
      });
    } else if (message.request !== request) return;
    if (bodyType(message.body) === "hello")
      post(sender, request, { type: "ready" });
    else handle?.(message.body);
  });
}

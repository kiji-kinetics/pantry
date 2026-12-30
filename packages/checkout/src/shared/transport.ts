import { exactly, isText, randomId } from "./checks.ts";

const CHANNEL = "kiji-checkout-1";
const HELLO_MS = 200;

type Envelope = Readonly<{ request: string; body: unknown }>;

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

export function openFrame(
  frame: HTMLIFrameElement,
  origin: string,
  handlers: Readonly<{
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
  parentOrigin: string;
  send(body: unknown): void;
}>;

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

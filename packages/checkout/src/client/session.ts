import {
  parseFrameMessage,
  type CheckoutStatus,
  type FrameMessage,
  type OpenMessage,
  type PageCommand,
} from "../shared/protocol.ts";
import { openFrame } from "../shared/transport.ts";

/** How long the page waits for the first message of the frame. */
const FIRST_MESSAGE_MS = 15_000;
/** A document of the frame that does not answer by then is not ours. */
const AWAY_MS = 3_000;

/** What the page does with the frame's messages. */
export type SessionHandlers = Readonly<{
  onSize(height: number): void;
  onStatus(status: CheckoutStatus): void;
  onClose(): void;
  /** The frame shows a page that is not ours, or nothing. */
  onAway?(away: boolean): void;
  /** The messages of a headless frame. */
  onHeadless?(
    message: Extract<FrameMessage, { type: "methods" | "next_step" | "error" }>,
  ): void;
}>;

export type FrameSession = Readonly<{
  send(command: PageCommand): void;
  stop(): void;
}>;

/** Makes the frame element. The permission goes to the checkout origin only. */
export function createFrame(address: string, title: string): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.title = title;
  // It applies when the frame loads, so it is set before the address.
  frame.allow = `payment ${new URL(address).origin}`;
  frame.style.display = "block";
  frame.style.width = "100%";
  frame.style.border = "0";
  frame.src = address;
  return frame;
}

/**
 * Gives the frame the checkout to show. A provider can send the buyer back in
 * the frame, and each new document of it gets the same checkout.
 */
export function runSession(
  frame: HTMLIFrameElement,
  open: OpenMessage,
  handlers: SessionHandlers,
): FrameSession {
  /** Commands that wait for a document of the frame. */
  const waiting: PageCommand[] = [];
  let ready = false;
  let stopped = false;
  let awayTimer: ReturnType<typeof setTimeout> | undefined;
  const waitForReady = (): void => {
    clearTimeout(awayTimer);
    awayTimer = setTimeout(() => {
      if (!stopped) handlers.onAway?.(true);
    }, AWAY_MS);
  };
  const stop = (): void => {
    stopped = true;
    clearTimeout(firstMessage);
    clearTimeout(awayTimer);
    page.close();
  };
  // The frame never answers when its origin is out of reach, or when its
  // policy does not name this page. A frame that answers later must not take
  // a payment that nobody waits for.
  const firstMessage = setTimeout(() => {
    stop();
    frame.remove();
    handlers.onStatus({ kind: "failed", reason: "unavailable" });
    handlers.onClose();
  }, FIRST_MESSAGE_MS);
  const page = openFrame(frame, new URL(frame.src).origin, {
    onReady() {
      clearTimeout(awayTimer);
      handlers.onAway?.(false);
      page.send(open);
      ready = true;
      for (const command of waiting.splice(0)) page.send(command);
    },
    onMessage(body) {
      const message = parseFrameMessage(body);
      if (message === null || stopped) return;
      clearTimeout(firstMessage);
      switch (message.type) {
        case "size":
          return handlers.onSize(message.height);
        case "status":
          return handlers.onStatus(message.status);
        case "close":
          return handlers.onClose();
        default:
          return handlers.onHeadless?.(message);
      }
    },
  });
  frame.addEventListener("load", () => {
    ready = false;
    if (!stopped) waitForReady();
  });
  waitForReady();
  return {
    send(command) {
      if (ready) page.send(command);
      else waiting.push(command);
    },
    stop,
  };
}

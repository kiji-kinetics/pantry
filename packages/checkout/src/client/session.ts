import {
  parseFrameMessage,
  type CheckoutStatus,
  type FrameMessage,
  type OpenMessage,
  type PageCommand,
} from "../shared/protocol.ts";
import { openFrame } from "../shared/transport.ts";

const FIRST_MESSAGE_MS = 15_000;
const AWAY_MS = 3_000;

export type SessionHandlers = Readonly<{
  onSize(height: number): void;
  onStatus(status: CheckoutStatus): void;
  onClose(): void;
  onAway?(away: boolean): void;
  onHeadless?(
    message: Extract<FrameMessage, { type: "methods" | "next_step" | "error" }>,
  ): void;
}>;

export type FrameSession = Readonly<{
  send(command: PageCommand): void;
  stop(): void;
}>;

export function createFrame(address: string, title: string): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.style.display = "block";
  frame.style.width = "100%";
  frame.style.border = "0";
  frame.src = address;
  return frame;
}

export function runSession(
  frame: HTMLIFrameElement,
  open: OpenMessage,
  handlers: SessionHandlers,
): FrameSession {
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

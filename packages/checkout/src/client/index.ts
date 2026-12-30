import type {
  CheckoutMethod,
  MethodOption,
  NextStep,
  Payer,
} from "../shared/methods.ts";
import {
  parseOpen,
  type CheckoutLayout,
  type CheckoutLocale,
  type CheckoutStatus,
  type CheckoutSummary,
  type FailReason,
  type OpenMessage,
  type PlacedOrder,
} from "../shared/protocol.ts";
import { parseTheme, type CheckoutTheme } from "../shared/theme.ts";
import { showDialog } from "./dialog.ts";
import { createFrame, runSession, type FrameSession } from "./session.ts";

const CHECKOUT_ORIGIN = "https://checkout.kiji.sh";

type CheckoutConfig = {
  readonly merchantId: string;
  readonly storefrontId: string;
  readonly checkoutOrigin?: string;
};

export type CheckoutOptions = {
  readonly checkoutId: string;
  readonly token: string;
  readonly layout?: CheckoutLayout;
  readonly methods?: readonly CheckoutMethod[];
  readonly theme?: CheckoutTheme;
  readonly locale?: CheckoutLocale;
  readonly payer?: Payer;
};

export type CheckoutResult =
  | { readonly kind: "paid"; readonly order: PlacedOrder }
  | { readonly kind: "pending" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "failed"; readonly reason: FailReason };

type MountedCheckout = {
  readonly result: Promise<CheckoutResult>;
  onPending(listener: (pending: boolean) => void): () => void;
  unmount(): void;
};

type HeadlessEvent =
  | {
      readonly kind: "next_step";
      readonly method: CheckoutMethod;
      readonly step: NextStep;
    }
  | {
      readonly kind: "order";
      readonly summary: CheckoutSummary;
      readonly methods: readonly MethodOption[];
    }
  | {
      readonly kind: "status";
      readonly status: "open" | "pending" | "paid" | "failed";
    }
  | {
      readonly kind: "error";
      readonly code: string;
      readonly message: string | null;
    };

type HeadlessCheckout = {
  mountCardFrame(element: HTMLElement): void;
  readonly ready: Promise<{
    readonly summary: CheckoutSummary;
    readonly methods: readonly MethodOption[];
  }>;
  select(method: CheckoutMethod, payer?: Payer): void;
  pay(): void;
  on(listener: (event: HeadlessEvent) => void): () => void;
  readonly result: Promise<CheckoutResult>;
  unmount(): void;
};

export type Checkout = {
  open(options: CheckoutOptions): Promise<CheckoutResult>;
  mount(element: HTMLElement, options: CheckoutOptions): MountedCheckout;
  headless(options: CheckoutOptions): HeadlessCheckout;
};

function resultOf(status: CheckoutStatus): CheckoutResult {
  switch (status.kind) {
    case "open":
      return { kind: "cancelled" };
    case "submitting":
    case "confirming":
    case "pending":
      return { kind: "pending" };
    case "paid":
      return { kind: "paid", order: status.order };
    case "failed":
      return { kind: "failed", reason: status.reason };
  }
}

function isPending(status: CheckoutStatus): boolean {
  return resultOf(status).kind === "pending";
}

function listeners<T>() {
  const all = new Set<(value: T) => void>();
  return {
    emit(value: T): void {
      for (const listener of all) listener(value);
    },
    add(listener: (value: T) => void): () => void {
      all.add(listener);
      return () => all.delete(listener);
    },
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

export function createCheckout(config: CheckoutConfig): Checkout {
  const origin = new URL(config.checkoutOrigin ?? CHECKOUT_ORIGIN).origin;
  const address = `${origin}/frame/${encodeURIComponent(config.merchantId)}/${encodeURIComponent(config.storefrontId)}/`;

  function openMessage(
    presentation: OpenMessage["presentation"],
    options: CheckoutOptions,
  ): OpenMessage {
    const message = {
      type: "open",
      checkoutId: options.checkoutId,
      token: options.token,
      presentation,
      layout: options.layout ?? "list",
      methods: options.methods === undefined ? null : [...options.methods],
      theme: parseTheme(options.theme),
      locale: options.locale ?? "en",
      payer: { ...options.payer },
    };
    const open = parseOpen(message);
    if (open === null)
      throw new Error(
        "The checkout needs a checkout id, a buyer token, and a known layout, locale and methods",
      );
    return open;
  }

  function textsOf(open: OpenMessage): { title: string; close: string } {
    return open.locale === "ja"
      ? { title: "お支払い", close: "閉じる" }
      : { title: "Checkout", close: "Close" };
  }

  let opened: Readonly<{
    checkoutId: string;
    result: Promise<CheckoutResult>;
    end(): void;
  }> | null = null;

  function openDialog(options: CheckoutOptions): Promise<CheckoutResult> {
    const open = openMessage("modal", options);
    const { promise, resolve } = deferred<CheckoutResult>();
    let status: CheckoutStatus = { kind: "open" };
    let away = false;
    let ended = false;
    const end = (): void => {
      if (ended) return;
      ended = true;
      session.stop();
      dialog.close();
      if (opened?.end === end) opened = null;
      resolve(resultOf(status));
    };
    const texts = textsOf(open);
    const frame = createFrame(address, texts.title);
    const dialog = showDialog(frame, texts, {
      mayLeave: (how) =>
        status.kind !== "submitting" || (away && how !== "outside"),
      onLeave: end,
    });
    const session = runSession(frame, open, {
      onSize: (height) => dialog.resize(height),
      onStatus(next) {
        status = next;
      },
      onClose: end,
      onAway(next) {
        away = next;
        dialog.away(next);
      },
    });
    opened = { checkoutId: options.checkoutId, result: promise, end };
    return promise;
  }

  return {
    async open(options) {
      if (opened?.checkoutId === options.checkoutId) return opened.result;
      opened?.end();
      return openDialog(options);
    },

    mount(element, options) {
      const open = openMessage("inline", options);
      const { promise, resolve } = deferred<CheckoutResult>();
      const waits = listeners<boolean>();
      let status: CheckoutStatus = { kind: "open" };
      const frame = createFrame(address, textsOf(open).title);
      frame.style.height = "0";
      const session = runSession(frame, open, {
        onSize(height) {
          frame.style.height = `${Math.ceil(height)}px`;
        },
        onStatus(next) {
          const before = isPending(status);
          status = next;
          if (next.kind === "paid" || next.kind === "failed")
            resolve(resultOf(next));
          else if (isPending(next) !== before) waits.emit(!before);
        },
        onClose: () => undefined,
      });
      element.append(frame);
      return {
        result: promise,
        onPending: waits.add,
        unmount() {
          session.stop();
          frame.remove();
          resolve(resultOf(status));
        },
      };
    },

    headless(options) {
      const open = openMessage("headless", options);
      const result = deferred<CheckoutResult>();
      const ready = deferred<Awaited<HeadlessCheckout["ready"]>>();
      ready.promise.catch(() => undefined);
      const events = listeners<HeadlessEvent>();
      let status: CheckoutStatus = { kind: "open" };
      let frame: HTMLIFrameElement | null = null;
      let session: FrameSession | null = null;
      let known = false;
      let removed = false;
      const early: Parameters<FrameSession["send"]>[0][] = [];
      const send: FrameSession["send"] = (command) => {
        if (session === null) early.push(command);
        else session.send(command);
      };
      const notReady = (): void =>
        ready.reject(new Error("The checkout cannot be paid"));
      return {
        mountCardFrame(element) {
          if (frame !== null)
            throw new Error("The card frame is mounted already");
          if (removed) throw new Error("The checkout is unmounted");
          const own = createFrame(address, textsOf(open).title);
          frame = own;
          own.style.height = "0";
          session = runSession(own, open, {
            onSize(height) {
              own.style.height = `${Math.ceil(height)}px`;
            },
            onStatus(next) {
              status = next;
              const told = resultOf(next).kind;
              events.emit({
                kind: "status",
                status: told === "cancelled" ? "open" : told,
              });
              if (next.kind !== "paid" && next.kind !== "failed") return;
              notReady();
              result.resolve(resultOf(next));
            },
            onClose: () => undefined,
            onHeadless(message) {
              if (message.type === "methods") {
                const { summary, methods } = message;
                if (known) events.emit({ kind: "order", summary, methods });
                known = true;
                ready.resolve({ summary, methods });
              } else if (message.type === "next_step")
                events.emit({
                  kind: "next_step",
                  method: message.method,
                  step: message.step,
                });
              else
                events.emit({
                  kind: "error",
                  code: message.code,
                  message: message.message,
                });
            },
          });
          element.append(own);
          for (const command of early.splice(0)) session.send(command);
        },
        ready: ready.promise,
        result: result.promise,
        select: (method, payer = {}) => send({ type: "select", method, payer }),
        pay: () => send({ type: "pay" }),
        on: events.add,
        unmount() {
          removed = true;
          session?.stop();
          frame?.remove();
          notReady();
          result.resolve(resultOf(status));
        },
      };
    },
  };
}

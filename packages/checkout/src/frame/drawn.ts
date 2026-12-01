// The drawn frame, in a dialog or in the page: it reads the checkout, shows the
// screen of its state and runs one payment.
import type { CheckoutMethod, Payer } from "../shared/methods.ts";
import type {
  CheckoutStatus,
  FailReason,
  FrameMessage,
  OpenMessage,
} from "../shared/protocol.ts";
import {
  closedStatus,
  createController,
  nextStepOf,
  type Controller,
  type Outcome,
  type Started,
} from "./controller.ts";
import {
  EngineError,
  type Engine,
  type Payable,
  type Payment,
} from "./engine.ts";
import { showList } from "./list.ts";
import {
  showClosed,
  showConfirming,
  showLoading,
  showNextStep,
  showOffline,
  showPaid,
} from "./screens.ts";
import { createShell, type Shell } from "./shell.ts";
import { textsFor, type Texts } from "./texts.ts";

/** What the next method list shows. */
export type ListOptions = Readonly<{
  error?: string;
  /** Selects this method, for example after a refusal of it. */
  select?: CheckoutMethod;
  /** Selects nothing by itself: the buyer came here to choose again. */
  hold?: boolean;
}>;

/** One press of Pay. A card can be refused, and another one is another press. */
export type Submitted = Readonly<{ paymentAttemptId: string }>;

/** What each screen gets. */
export type Frame = Readonly<{
  open: OpenMessage;
  texts: Texts;
  shell: Shell;
  controller: Controller;
  returnUrl: string;
  /** What the buyer entered. It stays for each list of this checkout. */
  payer: { current: Payer };
  /**
   * The payment that was submitted to the provider and that has no answer
   * yet. The buyer can look at the list meanwhile, and it can still be paid.
   */
  submitted: { current: Submitted | null };
  /** The list on the screen reports again what the page must know. */
  idle: { current: (() => void) | null };
  report(status: CheckoutStatus): void;
  close(): void;
  /** Reads the checkout and shows the screen of its state. */
  boot(list?: ListOptions): Promise<void>;
  /** Shows the list, also over a payment that waits. */
  chooseAgain(list?: ListOptions): Promise<void>;
  /** Shows the screen of this state. */
  route(payment: Payment, list?: ListOptions): void;
  /** Shows what a followed payment came to. */
  outcome(outcome: Outcome, method: CheckoutMethod): void;
  /** Shows the screen of a payment that was started. */
  started(payment: Payable, method: CheckoutMethod, started: Started): void;
  /** Waits for the provider's answer to a payment that was submitted. */
  confirm(paymentAttemptId: string, method: CheckoutMethod): void;
  fail(reason: FailReason): void;
}>;

export function runDrawn(
  open: OpenMessage,
  engine: Engine,
  returnUrl: string,
  send: (message: FrameMessage) => void,
): void {
  const texts = textsFor(open.locale);
  const controller = createController(engine);
  let status: CheckoutStatus = { kind: "open" };
  /** The buyer comes back from a provider in this document. */
  let returned = new URL(returnUrl).pathname === location.pathname;
  const close = (): void => send({ type: "close" });

  const frame: Frame = {
    open,
    texts,
    shell: createShell(open, texts, send, close, () => {
      if (status.kind !== "submitting") close();
    }),
    controller,
    returnUrl,
    payer: { current: open.payer },
    submitted: { current: null },
    idle: { current: null },
    report(next) {
      status = next;
      send({ type: "status", status: next });
    },
    close,
    boot(list = {}) {
      showLoading(frame);
      return read(list, (payment) => frame.route(payment, list));
    },
    chooseAgain: (list = {}) =>
      read(list, (payment) => {
        if (payment.state === "paying" && !payment.received)
          showList(frame, payment, list);
        else frame.route(payment, list);
      }),
    route(payment, list = {}) {
      const back = returned;
      returned = false;
      switch (payment.state) {
        case "placed":
          frame.report(closedStatus(payment));
          return showPaid(frame);
        case "ended":
          return frame.fail(payment.reason);
        case "open":
          return showList(frame, payment, list);
        case "paying":
          if (payment.received || back)
            return frame.confirm(payment.paymentAttemptId, payment.method);
          return void resume(payment, list);
      }
    },
    outcome(outcome, method) {
      frame.submitted.current = null;
      switch (outcome.kind) {
        case "closed":
          return frame.route(outcome.payment);
        case "moved":
          return void frame.boot();
        case "refused":
          return void frame.chooseAgain({
            error: texts.errorDeclined,
            select: method,
          });
        case "ended":
          return frame.route(outcome.payment, {
            error: texts.errorMethodEnded,
            hold: true,
          });
      }
    },
    started(payment, method, started) {
      const step = nextStepOf(started.session);
      if (step === null) return showList(frame, payment, { select: method });
      showNextStep(frame, payment, method, started.paymentAttemptId, step);
    },
    confirm(paymentAttemptId, method) {
      frame.submitted.current = { paymentAttemptId };
      showConfirming(frame, paymentAttemptId, method);
    },
    fail(reason) {
      frame.report({ kind: "failed", reason });
      showClosed(frame, reason);
    },
  };

  /** A payment that is open after a reload, or in another tab. */
  async function resume(
    payment: Payable & { state: "paying" },
    list: ListOptions,
  ): Promise<void> {
    const screen = frame.shell.current();
    try {
      // The buyer can have paid: only the provider knows.
      const outcome = await controller.ask(payment.paymentAttemptId);
      if (!screen.isCurrent()) return;
      if (outcome?.kind === "refused")
        return showList(frame, payment, { select: payment.method, ...list });
      if (outcome?.kind === "ended")
        return frame.route(outcome.payment, {
          error: texts.errorMethodEnded,
          hold: true,
        });
      if (outcome !== null) return frame.outcome(outcome, payment.method);
      if (payment.method === "card")
        return frame.confirm(payment.paymentAttemptId, payment.method);
      const started = await controller.resume(payment);
      if (screen.isCurrent()) frame.started(payment, payment.method, started);
    } catch (error) {
      if (!screen.isCurrent()) return;
      // The provider did not make it, or cannot show it. Another method ends
      // it, so the buyer always has a way on.
      if (error instanceof EngineError && error.kind === "refused")
        return void frame.chooseAgain({ error: texts.errorStart, hold: true });
      showFailure(error, list, true);
    }
  }

  /**
   * Reads the checkout for a screen. A read that comes after another screen is
   * older than that screen.
   */
  async function read(
    list: ListOptions,
    show: (payment: Payment) => void,
  ): Promise<void> {
    controller.drop();
    const screen = frame.shell.current();
    try {
      const payment = await controller.read();
      if (screen.isCurrent()) show(payment);
    } catch (error) {
      if (screen.isCurrent()) showFailure(error, list);
    }
  }

  /** Only an answer of the engine says that this buyer cannot pay here. */
  function showFailure(error: unknown, list: ListOptions, waits = false): void {
    if (error instanceof EngineError && error.kind === "gone")
      frame.fail("unavailable");
    else showOffline(frame, list, waits);
  }

  void frame.boot();
}

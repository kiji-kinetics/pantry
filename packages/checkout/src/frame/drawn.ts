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

export type ListOptions = Readonly<{
  error?: string;
  select?: CheckoutMethod;
  hold?: boolean;
}>;

export type Submitted = Readonly<{ paymentAttemptId: string }>;

export type Frame = Readonly<{
  open: OpenMessage;
  texts: Texts;
  shell: Shell;
  controller: Controller;
  returnUrl: string;
  payer: { current: Payer };
  submitted: { current: Submitted | null };
  idle: { current: (() => void) | null };
  report(status: CheckoutStatus): void;
  close(): void;
  boot(list?: ListOptions): Promise<void>;
  chooseAgain(list?: ListOptions): Promise<void>;
  route(payment: Payment, list?: ListOptions): void;
  outcome(outcome: Outcome, method: CheckoutMethod): void;
  started(payment: Payable, method: CheckoutMethod, started: Started): void;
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

  async function resume(
    payment: Payable & { state: "paying" },
    list: ListOptions,
  ): Promise<void> {
    const screen = frame.shell.current();
    try {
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
      if (error instanceof EngineError && error.kind === "refused")
        return void frame.chooseAgain({ error: texts.errorStart, hold: true });
      showFailure(error, list, true);
    }
  }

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

  function showFailure(error: unknown, list: ListOptions, waits = false): void {
    if (error instanceof EngineError && error.kind === "gone")
      frame.fail("unavailable");
    else showOffline(frame, list, waits);
  }

  void frame.boot();
}

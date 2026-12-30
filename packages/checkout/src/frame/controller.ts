import type { CheckoutMethod, NextStep, Payer } from "../shared/methods.ts";
import type { CheckoutStatus } from "../shared/protocol.ts";
import {
  EngineError,
  contentOf,
  payerOf,
  type Engine,
  type Payable,
  type Payment,
  type Session,
} from "./engine.ts";

const CONFIRM_MS = 1_500;
const ASK_EVERY = 3;
const NO_PAYMENT_ANSWERS = 2;
const PENDING_AFTER_MS = 60_000;

export type Outcome =
  | Readonly<{ kind: "closed"; payment: Payment }>
  | Readonly<{ kind: "refused" }>
  | Readonly<{ kind: "ended"; payment: Payment }>
  | Readonly<{ kind: "moved"; payment: Payable }>;

export type Watch = Readonly<{ stop(): void }>;

export type Started = Readonly<{
  paymentAttemptId: string;
  session: Session;
}>;

type NotStarted =
  Readonly<{ closed: Payment }> | Readonly<{ changed: Payable }>;

export type Controller = ReturnType<typeof createController>;

export function isClosed(payment: Payment): boolean {
  return payment.state === "placed" || payment.state === "ended";
}

export function closedStatus(
  payment: Extract<Payment, { state: "placed" | "ended" }>,
): CheckoutStatus {
  return payment.state === "placed"
    ? {
        kind: "paid",
        order: {
          orderId: payment.orderId,
          recoveryToken: payment.orderRecovery.token,
          recoveryExpiresAt: payment.orderRecovery.expiresAt,
        },
      }
    : { kind: "failed", reason: payment.reason };
}

export function nextStepOf(session: Session): NextStep | null {
  switch (session.kind) {
    case "embedded_public_session":
      return null;
    case "hosted_redirect":
      return { kind: "redirect", url: session.redirectUrl };
    case "voucher":
      return {
        kind: "voucher",
        payBy: session.payBy,
        instructionsUrl: session.instructionsUrl,
        codes: session.codes,
      };
    case "bank_details":
      return {
        kind: "bank_details",
        payBy: session.payBy,
        instructionsUrl: session.instructionsUrl,
        bankName: session.bankName,
        branchName: session.branchName,
        accountType: session.accountType,
        accountNumber: session.accountNumber,
        accountHolder: session.accountHolder,
      };
  }
}

export function createController(engine: Engine) {
  let newest = 0;
  let last: Promise<unknown> = Promise.resolve();
  let asked: Readonly<{ paymentAttemptId: string; asks: string }> | null = null;

  async function startNow(
    method: CheckoutMethod,
    payer: Payer,
    seen: string,
  ): Promise<Started | NotStarted> {
    let payment = await engine.read();
    if (payment.state !== "open" && payment.state !== "paying")
      return { closed: payment };
    if (contentOf(payment) !== seen) return { changed: payment };
    const wanted = method;
    const details = payerOf(wanted, payer);
    const asks = JSON.stringify([wanted, details]);
    const isOther = (paymentAttemptId: string): boolean =>
      Object.keys(details).length > 0 &&
      (asked?.paymentAttemptId !== paymentAttemptId || asked.asks !== asks);
    const start = async (payable: Payable): Promise<Started | NotStarted> => {
      if (contentOf(payable) !== seen) return { changed: payable };
      const started = await engine.start(payable, wanted, payer);
      asked = { paymentAttemptId: started.paymentAttemptId, asks };
      return started;
    };
    if (
      payment.state === "paying" &&
      (payment.received ||
        payment.method !== wanted ||
        isOther(payment.paymentAttemptId))
    ) {
      if (payment.received) return { closed: payment };
      await engine.end(payment.paymentAttemptId);
      payment = await engine.read();
    }
    if (payment.state !== "open" && payment.state !== "paying")
      return { closed: payment };
    try {
      return await start(payment);
    } catch (error) {
      if (
        payment.state !== "paying" ||
        !(error instanceof EngineError) ||
        error.kind !== "refused"
      )
        throw error;
      await engine.end(payment.paymentAttemptId);
      const reopened = await engine.read();
      return reopened.state === "open" ? start(reopened) : { closed: reopened };
    }
  }

  return {
    read: (): Promise<Payment> => engine.read(),

    async start(
      method: CheckoutMethod,
      payer: Payer,
      seen: string,
    ): Promise<Started | NotStarted | null> {
      const own = ++newest;
      const run = last.then(async () => {
        if (own !== newest) return null;
        const started = await startNow(method, payer, seen);
        return own === newest ? started : null;
      });
      last = run.catch(() => null);
      try {
        return await run;
      } catch (error) {
        if (own === newest) throw error;
        return null;
      }
    },

    drop(): void {
      newest += 1;
    },

    async resume(payment: Payable & { state: "paying" }): Promise<Started> {
      return engine.start(payment, payment.method, {});
    },

    async ask(paymentAttemptId: string): Promise<Outcome | null> {
      const { answer, payment } = await engine.refresh(paymentAttemptId);
      switch (answer) {
        case "no_payment":
          return { kind: "refused" };
        case "ended":
          return isClosed(payment)
            ? { kind: "closed", payment }
            : { kind: "ended", payment };
        case "settled":
          return settled(payment, paymentAttemptId);
        case "waiting":
        case "unavailable":
          return null;
      }
    },

    follow(
      paymentAttemptId: string,
      mode: "submitted" | "waiting",
      handlers: Readonly<{
        everyMs?: number;
        onOutcome(outcome: Outcome): void;
        onPending?(): void;
      }>,
    ): Watch {
      const everyMs = handlers.everyMs ?? CONFIRM_MS;
      const startedAt = Date.now();
      let refusals = 0;
      let pending = false;
      const nobodyAnswers = (): void => handlers.onPending?.();
      return repeat(
        everyMs,
        mode === "submitted",
        nobodyAnswers,
        async (round) => {
          const asks = round % ASK_EVERY === 0;
          const outcome = asks
            ? await this.ask(paymentAttemptId)
            : settled(await engine.read(), paymentAttemptId);
          if (outcome?.kind === "refused") {
            refusals += 1;
            if (mode === "waiting" || refusals < NO_PAYMENT_ANSWERS)
              return null;
          }
          if (outcome !== null) return () => handlers.onOutcome(outcome);
          if (!pending && Date.now() - startedAt > PENDING_AFTER_MS) {
            pending = true;
            handlers.onPending?.();
          }
          return null;
        },
      );
    },

    watch(
      everyMs: number,
      mark: () => unknown,
      onRead: (payment: Payment) => boolean,
      onGone: () => void,
    ): Watch {
      return repeat(everyMs, false, onGone, async () => {
        const before = mark();
        const payment = await engine.read();
        return mark() === before && onRead(payment) ? () => undefined : null;
      });
    },
  };
}

function settled(payment: Payment, paymentAttemptId: string): Outcome | null {
  if (payment.state === "placed" || payment.state === "ended")
    return { kind: "closed", payment };
  if (payment.state === "paying")
    return payment.paymentAttemptId === paymentAttemptId
      ? null
      : { kind: "moved", payment };
  return { kind: "ended", payment };
}

function repeat(
  everyMs: number,
  atOnce: boolean,
  onGone: () => void,
  work: (round: number) => Promise<(() => void) | null>,
): Watch {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let round = 0;
  const next = (): void => {
    timer = setTimeout(() => void run(), everyMs);
  };
  const run = async (): Promise<void> => {
    let end: (() => void) | null = null;
    if (!document.hidden) {
      try {
        end = await work(round);
      } catch (error) {
        if (error instanceof EngineError && error.kind === "gone" && !stopped) {
          stopped = true;
          onGone();
        }
      }
      round += 1;
    }
    if (stopped) return;
    if (end === null) next();
    else {
      stopped = true;
      end();
    }
  };
  if (atOnce) void run();
  else next();
  return {
    stop() {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}

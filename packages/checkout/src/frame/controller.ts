// One payment of one checkout, with no screen: the calls in the order of the
// buyer, and what the provider said. Both the drawn frame and the headless
// frame run it, so there is one place that decides about money.
import type { CheckoutMethod, NextStep, Payer } from "../shared/methods.ts";
import type { CheckoutStatus } from "../shared/protocol.ts";
import {
  EngineError,
  contentOf,
  engineMethod,
  payerOf,
  type Engine,
  type Payable,
  type Payment,
  type Session,
} from "./engine.ts";

/** How often the frame reads a payment that was just made. */
const CONFIRM_MS = 1_500;
/** Each nth read of a watch asks the provider too. */
const ASK_EVERY = 3;
/**
 * A provider that says "no payment" this often after a submit has none: its
 * first answer can be older than the card.
 */
const NO_PAYMENT_ANSWERS = 2;
/** A payment that takes longer than this is `pending` for the page. */
const PENDING_AFTER_MS = 60_000;

/** What became of a payment that was submitted. */
export type Outcome =
  /** The checkout is placed, or it cannot be paid any more. */
  | Readonly<{ kind: "closed"; payment: Payment }>
  /** No card was charged: the same payment takes the next card. */
  | Readonly<{ kind: "refused" }>
  /** The payment can bring no money: the buyer chooses again. */
  | Readonly<{ kind: "ended"; payment: Payment }>
  /** Another tab pays with another payment. */
  | Readonly<{ kind: "moved"; payment: Payable }>;

/** A watch that the caller stops, and that stops after its outcome. */
export type Watch = Readonly<{ stop(): void }>;

export type Started = Readonly<{
  paymentAttemptId: string;
  session: Session;
}>;

/** Why a start started nothing. */
type NotStarted =
  /** The checkout was paid or ended first, or the provider has the money. */
  | Readonly<{ closed: Payment }>
  /** The order is not the one that the buyer saw. */
  | Readonly<{ changed: Payable }>;

export type Controller = ReturnType<typeof createController>;

export function isClosed(payment: Payment): boolean {
  return payment.state === "placed" || payment.state === "ended";
}

/** The status that a closed checkout has for the page. */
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

/** The next step of a session with no card fields, as the page draws it. */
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
  /** Starts reach the engine one at a time, and the newest one counts. */
  let newest = 0;
  let last: Promise<unknown> = Promise.resolve();
  /** The payment that this frame started last, with its method and details. */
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
    const wanted = engineMethod(method);
    const details = payerOf(wanted, payer);
    // A voucher for other details is another payment, such as for another
    // store. The details of a payment that another tab started are not known.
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
      // The old payment ends at its provider before the new one starts.
      await engine.end(payment.paymentAttemptId);
      payment = await engine.read();
    }
    if (payment.state !== "open" && payment.state !== "paying")
      return { closed: payment };
    try {
      return await start(payment);
    } catch (error) {
      // An open payment of the same method that this frame did not start.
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

    /**
     * Starts a method for the buyer, who saw `seen` (`contentOf`). A payment
     * of another method, or with other details, ends before this one starts.
     * Null: a newer start, or `drop`, replaced this one.
     */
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

    /** What the last start waits for counts no more. */
    drop(): void {
      newest += 1;
    },

    /** The session of the payment that is open, for a reload. */
    async resume(payment: Payable & { state: "paying" }): Promise<Started> {
      return engine.start(payment, payment.method, {});
    },

    /** Asks the provider one time, for example after a refused card. */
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

    /**
     * Follows a payment until it has an outcome. `submitted`: the browser says
     * that the buyer paid, so the provider is asked at once. `waiting`: the
     * buyer pays at a store, a bank or in an app.
     */
    follow(
      paymentAttemptId: string,
      mode: "submitted" | "waiting",
      handlers: Readonly<{
        everyMs?: number;
        onOutcome(outcome: Outcome): void;
        /** The payment takes longer than the buyer should wait for. */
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
            // A store or an app has no card that could be refused.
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

    /**
     * Watches the checkout while the buyer chooses: another tab, or a late
     * webhook, can pay or end it at any time. `mark` names what the buyer does
     * now: a read that was asked before it says nothing about it. `onGone`:
     * the engine answers this buyer no more, so nothing can be paid here.
     */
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

/** What a read says of the payment that is followed; null: it still waits. */
function settled(payment: Payment, paymentAttemptId: string): Outcome | null {
  if (payment.state === "placed" || payment.state === "ended")
    return { kind: "closed", payment };
  if (payment.state === "paying")
    return payment.paymentAttemptId === paymentAttemptId
      ? null
      : { kind: "moved", payment };
  return { kind: "ended", payment };
}

/**
 * Runs `work` again and again until it gives an end, or until `stop`. A page
 * in the background does not ask, and a call that fails is tried again.
 */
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
        // The engine does not answer this buyer any more: nothing to follow.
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

// Headless mode: the page draws the list, the next steps and the status. The
// frame holds only the provider's fields or button and makes each call, so no
// script of a provider runs on the page.
import type { CheckoutMethod, MethodOption, Payer } from "../shared/methods.ts";
import type {
  CheckoutStatus,
  FrameMessage,
  OpenMessage,
  PageCommand,
} from "../shared/protocol.ts";
import {
  closedStatus,
  createController,
  isClosed,
  nextStepOf,
  type Outcome,
  type Started,
  type Watch,
} from "./controller.ts";
import {
  EngineError,
  contentOf,
  offeredMethods,
  opensAtSelect,
  summaryOf,
  type Engine,
  type Payable,
  type Payment,
} from "./engine.ts";
import {
  mountCard,
  mountWallet,
  type CardAnswer,
  type ProviderPart,
} from "./providers.ts";
import { el, showRoot } from "./view.ts";

const RETRY_MS = 3_000;
const WATCH_MS = 6_000;
const OFFLINE_MS = 10_000;
/** A provider can leave a payment with no answer, such as a closed check. */
const EXIT_AFTER_MS = 8_000;

export function runHeadless(
  open: OpenMessage,
  engine: Engine,
  returnUrl: string,
  send: (message: FrameMessage) => void,
): (command: PageCommand) => void {
  const controller = createController(engine);
  const provider = el("div", { className: "provider" });
  showRoot(
    el(
      "main",
      { className: "frame", attributes: { "data-presentation": "headless" } },
      provider,
    ),
    open,
    (height) => send({ type: "size", height }),
  );
  let reported: CheckoutStatus["kind"] | null = null;
  const report = (status: CheckoutStatus): void => {
    reported = status.kind;
    send({ type: "status", status });
  };
  const fail = (code: string, message: string | null = null): void =>
    send({ type: "error", code, message });

  let offered: readonly MethodOption[] = [];
  let selected: Readonly<{ method: CheckoutMethod; payer: Payer }> | null =
    null;
  let part: ProviderPart | null = null;
  /** The part of the selected method loads. `pay` waits for it. */
  let loading: Promise<void> = Promise.resolve();
  /** The payment that is on the screen or that waits. */
  let attempt: string | null = null;
  /** A payment is at the provider, so a second `pay` does nothing. */
  let busy = false;
  let exitTimer: ReturnType<typeof setTimeout> | null = null;
  /** The order that the page got last: `contentOf`. */
  let seen = "";
  /** A voucher or an app payment waits. Only `pay` replaces it. */
  let waits = false;
  let ended = false;
  let turn = 0;
  let following: Watch | null = null;
  let watching: Watch | null = null;

  /** The provider gets the payment. The page can go on when it never answers. */
  function hold(): void {
    release();
    busy = true;
    exitTimer = setTimeout(() => {
      busy = false;
      report({ kind: "pending" });
    }, EXIT_AFTER_MS);
  }

  function release(): void {
    busy = false;
    if (exitTimer !== null) clearTimeout(exitTimer);
    exitTimer = null;
  }

  function clear(): void {
    turn += 1;
    release();
    part?.destroy();
    part = null;
    following?.stop();
    following = null;
    provider.replaceChildren();
  }

  /** The checkout is placed, or it cannot be paid any more. */
  function end(payment: Payment): void {
    if (ended || (payment.state !== "placed" && payment.state !== "ended"))
      return;
    ended = true;
    clear();
    watching?.stop();
    report(closedStatus(payment));
  }

  function settle(outcome: Outcome): void {
    release();
    waits = false;
    switch (outcome.kind) {
      case "closed":
        return end(outcome.payment);
      case "refused":
        report({ kind: "open" });
        fail("declined");
        return showSelectedAgain();
      case "ended":
        attempt = null;
        clear();
        report({ kind: "open" });
        fail("payment_ended");
        return showSelectedAgain();
      case "moved":
        // Another tab pays with another payment.
        clear();
        return void resume();
    }
  }

  function follow(
    paymentAttemptId: string,
    mode: "submitted" | "waiting",
    everyMs?: number,
  ): void {
    attempt = paymentAttemptId;
    report({ kind: mode === "submitted" ? "confirming" : "pending" });
    following?.stop();
    const own = turn;
    following = controller.follow(paymentAttemptId, mode, {
      ...(everyMs === undefined ? {} : { everyMs }),
      onOutcome(outcome) {
        if (own === turn) settle(outcome);
      },
      onPending() {
        if (own === turn && reported === "confirming")
          report({ kind: "pending" });
      },
    });
  }

  async function onAnswer(answer: CardAnswer): Promise<void> {
    if (attempt === null) return;
    if (answer.kind === "invalid") {
      release();
      return report({ kind: "open" });
    }
    if (answer.kind === "submitted") return follow(attempt, "submitted");
    const own = turn;
    const outcome = await controller.ask(attempt).catch(() => null);
    if (own !== turn) return;
    // The browser can lose the answer of a charge that was made.
    if (outcome === null) return follow(attempt, "submitted");
    if (outcome.kind !== "refused") return settle(outcome);
    release();
    report({ kind: "open" });
    fail("declined", answer.message);
  }

  async function mount(
    method: CheckoutMethod,
    started: Started,
    own: number,
  ): Promise<void> {
    attempt = started.paymentAttemptId;
    const step = nextStepOf(started.session);
    if (step !== null) {
      waits = true;
      send({ type: "next_step", method, step });
      return follow(
        started.paymentAttemptId,
        "waiting",
        step.kind === "redirect" ? undefined : OFFLINE_MS,
      );
    }
    if (started.session.kind !== "embedded_public_session") return;
    const configuration = started.session.publicConfiguration;
    const common = {
      container: provider,
      theme: open.theme,
      locale: open.locale,
      returnUrl,
    };
    const mounted =
      method === "apple_pay" || method === "google_pay"
        ? await mountWallet(configuration, {
            ...common,
            wallet: method,
            onUnavailable() {
              if (own === turn) fail("wallet_unavailable");
            },
            onConfirm() {
              if (own !== turn) return;
              hold();
              report({ kind: "submitting" });
            },
            onAnswer(answer) {
              if (own === turn) void onAnswer(answer);
            },
          })
        : await mountCard(configuration, {
            ...common,
            onReady: () => undefined,
            onLoadError() {
              if (own === turn) fail("unavailable");
            },
          });
    if (own === turn) part = mounted;
    else mounted.destroy();
  }

  async function start(chosen: NonNullable<typeof selected>): Promise<void> {
    const own = turn;
    try {
      const started = await controller.start(chosen.method, chosen.payer, seen);
      if (started === null || own !== turn) return;
      if ("changed" in started) {
        announce(started.changed);
        fail("order_changed");
        // The new fields are for the order that the page draws now.
        return startsAtSelect(chosen.method) ? start(chosen) : undefined;
      }
      if ("closed" in started) {
        if (isClosed(started.closed)) return end(started.closed);
        return void resume();
      }
      if (waits) report({ kind: "open" });
      waits = false;
      await mount(chosen.method, started, own);
    } catch (error) {
      if (own !== turn) return;
      fail(codeOf(error));
      if (error instanceof EngineError && error.kind === "gone") {
        ended = true;
        report({ kind: "failed", reason: "unavailable" });
      }
    }
  }

  const startsAtSelect = (method: CheckoutMethod): boolean =>
    opensAtSelect(method) && !waits;

  function showSelectedAgain(): void {
    if (part === null && selected !== null && startsAtSelect(selected.method))
      loading = start(selected);
  }

  async function pay(): Promise<void> {
    if (selected === null) return fail("no_method");
    if (busy) return;
    const own = turn;
    const order = seen;
    await loading;
    // The page presses for the order that it drew.
    if (own !== turn || order !== seen) return;
    if (busy || ended || selected === null) return;
    const submit = part?.submit;
    if (submit !== undefined && submit !== null) {
      hold();
      report({ kind: "submitting" });
      const answer = await submit().catch((): CardAnswer => ({
        kind: "refused",
        message: null,
      }));
      if (own === turn) await onAnswer(answer);
      return;
    }
    // A method with no fields starts at `pay`, because a start issues a
    // voucher. Over a payment that waits, each method starts at `pay`.
    if (startsAtSelect(selected.method)) {
      if (part === null) fail("unavailable");
      return;
    }
    busy = true;
    loading = start(selected).finally(() => {
      busy = false;
    });
    await loading;
  }

  function command(message: PageCommand): void {
    if (ended) return fail("not_open");
    if (message.type === "pay") return void pay();
    if (busy) return fail("not_open");
    if (!offered.some(({ method }) => method === message.method))
      return fail("method_unavailable");
    controller.drop();
    // A payment that waits stays until `pay`.
    const follower = waits ? following : null;
    if (follower !== null) following = null;
    clear();
    if (follower !== null && attempt !== null)
      follow(attempt, "waiting", OFFLINE_MS);
    selected = { method: message.method, payer: message.payer };
    loading = startsAtSelect(message.method)
      ? start(selected)
      : Promise.resolve();
  }

  /** Gives the page the order and its methods, when it has not got them. */
  function announce(payment: Payable): void {
    offered = offeredMethods(payment, open.methods);
    if (contentOf(payment) === seen) return;
    seen = contentOf(payment);
    send({
      type: "methods",
      summary: summaryOf(payment),
      methods: offered.map(({ method, fields }) => ({
        method,
        fields: [...fields],
      })),
    });
  }

  /** The commands of the page that came before the checkout was read. */
  let early: PageCommand[] | null = [];

  async function resume(): Promise<void> {
    const payment = await firstRead();
    if (payment === null) {
      ended = true;
      return report({ kind: "failed", reason: "unavailable" });
    }
    if (payment.state === "placed" || payment.state === "ended")
      return end(payment);
    announce(payment);
    const own = turn;
    if (payment.state === "paying") {
      const { paymentAttemptId, method } = payment;
      attempt = paymentAttemptId;
      const back = new URL(returnUrl).pathname === location.pathname;
      if (payment.received || (back && early !== null))
        follow(paymentAttemptId, "submitted");
      else if (method === "card") {
        // A reload can come after the buyer paid: only the provider knows.
        const outcome = await controller
          .ask(paymentAttemptId)
          .catch(() => null);
        if (own !== turn) return;
        if (outcome === null) follow(paymentAttemptId, "submitted");
        else if (outcome.kind === "closed") end(outcome.payment);
      } else {
        const started = await controller.resume(payment).catch(() => null);
        if (own !== turn) return;
        if (started !== null) await mount(method, started, own);
      }
    }
    if (ended) return;
    report({ kind: reported ?? "open" } as CheckoutStatus);
    const waiting = early ?? [];
    early = null;
    for (const message of waiting) command(message);
    watching?.stop();
    watching = controller.watch(
      WATCH_MS,
      () => `${turn}:${attempt}:${busy}`,
      (read) => {
        if (read.state !== "placed" && read.state !== "ended") {
          announce(read);
          return false;
        }
        end(read);
        return true;
      },
      () => {
        if (ended || waits || busy) return;
        ended = true;
        clear();
        report({ kind: "failed", reason: "unavailable" });
      },
    );
  }

  /** Null: the engine does not answer this buyer. */
  async function firstRead(): Promise<Payment | null> {
    for (;;) {
      try {
        return await controller.read();
      } catch (error) {
        if (error instanceof EngineError && error.kind === "gone") return null;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  void resume();
  return (message) => {
    if (early === null) command(message);
    else early.push(message);
  };
}

/** The code that the page gets for a start that did not work. */
function codeOf(error: unknown): string {
  if (!(error instanceof EngineError) || error.kind !== "refused")
    return "unavailable";
  if (error.field.startsWith("payer.")) return "details_required";
  return error.field.endsWith("pickupTooSoon") ? "pickup_too_soon" : "not_open";
}

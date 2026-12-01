import type { CheckoutMethod, NextStep } from "../shared/methods.ts";
import type { FailReason } from "../shared/protocol.ts";
import type { Frame, ListOptions } from "./drawn.ts";
import type { Payable } from "./engine.ts";
import { icon, type Screen } from "./shell.ts";
import { el, formatAmount, type Child } from "./view.ts";

/** After this time, a buyer who waits can choose another method. */
const OTHER_METHOD_AFTER_MS = 8_000;
const APP_MS = 2_500;
/** A store or a bank takes hours. The screen still changes by itself. */
const OFFLINE_MS = 10_000;

function showScreen(
  frame: Frame,
  mark: Child,
  heading: string,
  text: string | null,
  ...actions: readonly Child[]
): Screen & Readonly<{ title: HTMLElement }> {
  const title = el("h2", { textContent: heading, tabIndex: -1 });
  const screen = frame.shell.show(
    [
      el(
        "section",
        { className: "screen" },
        mark,
        title,
        text === null ? null : el("p", { textContent: text }),
        ...actions,
      ),
    ],
    { focus: title, announce: heading },
  );
  return { ...screen, title };
}

function spinner(): HTMLElement {
  return el("div", {
    className: "spinner",
    attributes: { "aria-hidden": "true" },
  });
}

function doneButton(frame: Frame): HTMLElement | null {
  return frame.open.presentation === "modal"
    ? el("button", {
        className: "pay",
        type: "button",
        textContent: frame.texts.done,
        onclick: () => frame.close(),
      })
    : null;
}

function otherMethodButton(frame: Frame): HTMLButtonElement {
  return el("button", {
    className: "link",
    type: "button",
    textContent: frame.texts.otherMethod,
    onclick: () => void frame.chooseAgain({ hold: true }),
  });
}

function link(
  address: string | null,
  text: string,
  className: string,
  onclick: (() => void) | null = null,
): HTMLElement | null {
  return address?.startsWith("https://") === true
    ? el("a", {
        className,
        href: address,
        target: "_blank",
        rel: "noopener",
        textContent: text,
        onclick,
      })
    : null;
}

export function showLoading(frame: Frame): void {
  showScreen(frame, spinner(), frame.texts.loading, null);
}

export function showPaid(frame: Frame): void {
  const { texts } = frame;
  showScreen(
    frame,
    el("div", { className: "mark" }, icon("M5 12.5l4.5 4.5L19 7.5")),
    texts.paidTitle,
    texts.paidBody,
    doneButton(frame),
  );
}

export function showClosed(frame: Frame, reason: FailReason): void {
  showScreen(frame, null, frame.texts.failed[reason], null, doneButton(frame));
}

/**
 * The checkout could not be read. It can be paid, so the status stays.
 * `waits`: a payment is open, and the buyer can also take another method.
 */
export function showOffline(
  frame: Frame,
  list: ListOptions,
  waits: boolean,
): void {
  const { texts } = frame;
  showScreen(
    frame,
    null,
    texts.offlineTitle,
    texts.offlineBody,
    el("button", {
      className: "pay",
      type: "button",
      textContent: texts.retry,
      onclick: () => void frame.boot(list),
    }),
    waits ? otherMethodButton(frame) : null,
  );
}

/** Waits for the provider. What the provider said in the browser is a hint. */
export function showConfirming(
  frame: Frame,
  paymentAttemptId: string,
  method: CheckoutMethod,
): void {
  const { texts } = frame;
  frame.report({ kind: "confirming" });
  const other = otherMethodButton(frame);
  other.hidden = true;
  const body = el("p");
  const done = doneButton(frame);
  if (done !== null) done.hidden = true;
  const screen = showScreen(
    frame,
    spinner(),
    texts.confirming,
    null,
    body,
    done,
    other,
  );
  const timer = setTimeout(() => {
    other.hidden = false;
  }, OTHER_METHOD_AFTER_MS);
  const watch = frame.controller.follow(paymentAttemptId, "submitted", {
    onOutcome: (outcome) => frame.outcome(outcome, method),
    onPending() {
      frame.report({ kind: "pending" });
      screen.title.textContent = texts.pendingTitle;
      body.textContent = texts.pendingBody;
      if (done !== null) done.hidden = false;
    },
  });
  screen.onLeave(() => {
    clearTimeout(timer);
    watch.stop();
  });
}

function fact(label: string, value: string | null): HTMLElement | null {
  return value === null || value === ""
    ? null
    : el(
        "div",
        {},
        el("dt", { textContent: label }),
        el("dd", { textContent: value }),
      );
}

function payByText(frame: Frame, payBy: string | null): string | null {
  return payBy === null
    ? null
    : frame.texts.payBy(
        new Intl.DateTimeFormat(frame.open.locale, {
          dateStyle: "long",
          timeStyle: "short",
        }).format(new Date(payBy)),
      );
}

/** What the buyer does next: a voucher, a bank transfer or an app. */
export function showNextStep(
  frame: Frame,
  payment: Payable,
  method: CheckoutMethod,
  paymentAttemptId: string,
  step: NextStep,
): void {
  const { texts } = frame;
  const follow = (screen: Screen, everyMs: number): void => {
    const watch = frame.controller.follow(paymentAttemptId, "waiting", {
      everyMs,
      onOutcome: (outcome) => frame.outcome(outcome, method),
    });
    screen.onLeave(() => watch.stop());
  };
  // The buyer can pay while the frame is closed.
  frame.report({ kind: step.kind === "redirect" ? "confirming" : "pending" });
  switch (step.kind) {
    case "redirect": {
      const name = texts.methods[method];
      const screen = showScreen(
        frame,
        null,
        texts.redirectTitle(name),
        texts.redirectBody,
        link(step.url, texts.redirectOpen(name), "pay", () => {
          frame.shell.say(texts.confirming);
        }),
        otherMethodButton(frame),
      );
      return follow(screen, APP_MS);
    }
    case "voucher":
    case "bank_details": {
      const { amountMinor, currency } = payment.amountDue;
      const facts =
        step.kind === "voucher"
          ? step.codes.flatMap((code) => [
              fact(
                texts.fields.konbiniStore,
                code.stores.map((store) => texts.stores[store]).join(", "),
              ),
              fact(texts.paymentCode, code.paymentCode),
              fact(texts.confirmationCode, code.confirmationCode),
            ])
          : [
              fact(texts.bank.bankName, step.bankName),
              fact(texts.bank.branchName, step.branchName),
              fact(
                texts.bank.accountType,
                texts.accountTypes[step.accountType] ?? step.accountType,
              ),
              fact(texts.bank.accountNumber, step.accountNumber),
              fact(texts.bank.accountHolder, step.accountHolder),
            ];
      const screen = showScreen(
        frame,
        null,
        step.kind === "bank_details"
          ? texts.bankTitle
          : method === "pay_easy"
            ? texts.payEasyTitle
            : texts.voucherTitle,
        payByText(frame, step.payBy),
        el(
          "dl",
          { className: "facts" },
          fact(
            texts.total,
            formatAmount(amountMinor, currency, frame.open.locale),
          ),
          ...facts,
        ),
        link(step.instructionsUrl, texts.instructions, "link"),
        doneButton(frame),
        otherMethodButton(frame),
      );
      return follow(screen, OFFLINE_MS);
    }
  }
}

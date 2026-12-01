import type { CheckoutMethod, MethodOption } from "../shared/methods.ts";
import type { Started, Watch } from "./controller.ts";
import type { Frame, ListOptions } from "./drawn.ts";
import {
  EngineError,
  engineMethod,
  offeredMethods,
  opensAtSelect,
  summaryOf,
  type Payable,
} from "./engine.ts";
import { isComplete, payerForm, type PayerForm } from "./fields.ts";
import {
  mountCard,
  mountWallet,
  type CardAnswer,
  type ProviderPart,
} from "./providers.ts";
import { el, formatAmount } from "./view.ts";

/** The list follows the checkout: another tab can pay or end it. */
const WATCH_MS = 6_000;
const EXIT_AFTER_MS = 8_000;
const FORM_ID = "checkout-form";

function orderSummary(frame: Frame, payment: Payable): HTMLElement {
  const summary = summaryOf(payment);
  const { currency, amountMinor } = summary.amountDue;
  const price = (minor: number): string =>
    formatAmount(minor, currency, frame.open.locale);
  const row = (label: string, value: string): HTMLElement =>
    el(
      "li",
      {},
      el("span", { textContent: label }),
      el("span", { className: "amount", textContent: value }),
    );
  return el(
    "details",
    { className: "summary" },
    el(
      "summary",
      {},
      el("span", { textContent: frame.texts.orderSummary }),
      el("span", { className: "amount", textContent: price(amountMinor) }),
    ),
    el(
      "ul",
      { className: "lines" },
      ...summary.lines.map((line) =>
        row(
          line.quantity > 1
            ? `${line.title ?? ""} × ${line.quantity}`
            : (line.title ?? ""),
          price(line.lineTotalMinor),
        ),
      ),
      ...summary.charges.map(({ kind, amountMinor }) =>
        row(
          frame.texts.charges[kind],
          price(kind === "stored_value" ? -amountMinor : amountMinor),
        ),
      ),
    ),
  );
}

/** The method list, with what the selected method needs. */
export function showList(
  frame: Frame,
  payment: Payable,
  list: ListOptions,
): void {
  const { open, texts, controller, shell, payer } = frame;
  const options = offeredMethods(payment, open.methods);
  const amount = formatAmount(
    payment.amountDue.amountMinor,
    payment.amountDue.currency,
    open.locale,
  );
  // A voucher or an app payment that waits is still the result for the page,
  // until the buyer starts another one.
  const waits = payment.state === "paying" && payment.method !== "card";
  const idle = { kind: waits ? "pending" : "open" } as const;
  frame.report(idle);
  const summary = orderSummary(frame, payment);
  if (options.length === 0) {
    shell.show(
      [summary, el("p", { className: "error", textContent: texts.noMethods })],
      { announce: texts.noMethods },
    );
    return;
  }

  const error = el("p", { className: "error", attributes: { role: "alert" } });
  const provider = el("div", { className: "provider" });
  const inputs = el("div", { className: "fields" });
  const edit = el("button", {
    className: "link",
    type: "button",
    textContent: texts.editDetails,
  });
  const exit = el("button", {
    className: "link",
    type: "button",
    textContent: texts.otherMethod,
    hidden: true,
    onclick() {
      turn += 1;
      void frame.chooseAgain({ hold: true });
    },
  });
  const panel = el(
    "div",
    { className: "panel" },
    inputs,
    provider,
    error,
    exit,
  );
  const button = el("button", {
    className: "pay",
    type: "submit",
    textContent: texts.pay(amount),
    disabled: true,
    attributes: { form: FORM_ID },
  });
  const form = el("form", { id: FORM_ID, noValidate: true });
  const body = el("div", { className: "body" }, form);
  const rows = new Map<CheckoutMethod, HTMLElement>();
  const radios = new Map<CheckoutMethod, HTMLInputElement>();
  const methods = el(
    "fieldset",
    { className: "methods" },
    el("legend", { textContent: texts.methodsLabel }),
  );
  for (const { method } of options) {
    const radio = el("input", { type: "radio", name: "method", value: method });
    radio.onchange = () => select(method);
    const row = el(
      "div",
      { className: "method" },
      el(
        "label",
        {},
        radio,
        el("span", { textContent: texts.methods[method] }),
      ),
    );
    radios.set(method, radio);
    rows.set(method, row);
    methods.append(row);
  }

  /**
   * Puts the screen into the form, so that Enter in Stripe's fields pays.
   * KOMOJU's fields take over the submit of a form that holds them, so with
   * them the form is empty, and the controls name it.
   */
  function place(inForm: boolean): void {
    const parent = inForm ? form : body;
    if (button.parentElement === parent) return;
    const focused = document.activeElement;
    parent.append(methods, panel, button);
    if (focused instanceof HTMLElement && parent.contains(focused))
      focused.focus();
  }
  place(true);

  let part: ProviderPart | null = null;
  /** What the pay button does next: nothing while a method starts. */
  let step: "choose" | "details" | "fields" | "starting" = "choose";
  let details: PayerForm | null = null;
  let selected: CheckoutMethod | null = null;
  /** The payment whose fields are on the screen, or that waits. */
  let attempt = payment.state === "paying" ? payment.paymentAttemptId : null;
  /** A payment is at the provider. */
  let busy = false;
  let exitTimer: ReturnType<typeof setTimeout> | null = null;
  /** Counts the selections and starts. What an old one waited for is over. */
  let turn = 0;

  const screen = shell.show([summary, body], {
    focus:
      list.select === undefined ? (radios.values().next().value ?? null) : null,
  });
  const isCurrent = (own: number): boolean =>
    screen.isCurrent() && own === turn;

  function optionOf(method: CheckoutMethod): MethodOption | undefined {
    return options.find((option) => option.method === method);
  }

  /** While a payment is at the provider, nothing here starts another one. */
  function lock(locked: boolean): void {
    busy = locked;
    for (const control of [...radios.values(), edit]) control.disabled = locked;
    if (locked) button.disabled = true;
    exit.hidden = true;
    if (exitTimer !== null) clearTimeout(exitTimer);
    // A provider can leave a payment with no answer, such as a closed check.
    exitTimer = locked
      ? setTimeout(() => {
          exit.hidden = false;
        }, EXIT_AFTER_MS)
      : null;
  }

  function clearPart(): void {
    part?.destroy();
    part = null;
    provider.replaceChildren();
    button.hidden = false;
    shell.say("");
  }

  /** What the buyer sees of a card that the provider refused. */
  async function afterRefusal(message: string | null): Promise<void> {
    const own = turn;
    const text = message ?? texts.errorDeclined;
    if (attempt === null) return void frame.boot();
    const outcome = await controller.ask(attempt).catch(() => null);
    if (!isCurrent(own)) return;
    // The browser can lose the answer of a charge that was made, and the
    // provider can be out of reach: the next card waits for its answer.
    if (outcome === null) return frame.confirm(attempt, selected ?? "card");
    if (outcome.kind === "ended")
      return frame.route(outcome.payment, {
        error: text,
        ...(selected === null ? {} : { select: selected }),
      });
    if (outcome.kind !== "refused")
      return frame.outcome(outcome, selected ?? "card");
    lock(false);
    frame.report(idle);
    error.textContent = text;
    if (step === "fields") button.disabled = false;
  }

  function onAnswer(answer: CardAnswer): void {
    switch (answer.kind) {
      case "submitted":
        if (attempt !== null) frame.confirm(attempt, selected ?? "card");
        return;
      case "refused":
        return void afterRefusal(answer.message);
      case "invalid":
        lock(false);
        frame.report(idle);
        if (step === "fields") button.disabled = false;
    }
  }

  async function mount(
    method: CheckoutMethod,
    started: Started,
    own: number,
  ): Promise<void> {
    attempt = started.paymentAttemptId;
    if (started.session.kind !== "embedded_public_session")
      return frame.started(payment, method, started);
    const configuration = started.session.publicConfiguration;
    const common = {
      container: provider,
      theme: open.theme,
      locale: open.locale,
      returnUrl: frame.returnUrl,
    };
    const keep = (mounted: ProviderPart): boolean => {
      if (isCurrent(own)) part = mounted;
      else mounted.destroy();
      return part === mounted;
    };
    if (method === "apple_pay" || method === "google_pay") {
      const mounted = await mountWallet(configuration, {
        ...common,
        wallet: method,
        onUnavailable() {
          if (!isCurrent(own)) return;
          error.textContent = texts.walletUnavailable(texts.methods[method]);
          shell.say("");
        },
        onConfirm() {
          if (!isCurrent(own)) return;
          lock(true);
          frame.report({ kind: "submitting" });
        },
        onAnswer(answer) {
          if (isCurrent(own)) onAnswer(answer);
        },
      });
      if (!keep(mounted)) return;
      // The wallet's own button replaces the pay button.
      button.hidden = true;
      shell.say("");
      return;
    }
    let ready = false;
    place(configuration.provider !== "komoju_online");
    const mounted = await mountCard(configuration, {
      ...common,
      onReady(next) {
        ready = next;
        if (isCurrent(own) && step === "fields" && !busy)
          button.disabled = !ready;
      },
      onLoadError() {
        if (isCurrent(own)) showStartError(method, null);
      },
    });
    if (!keep(mounted)) return;
    step = "fields";
    button.textContent = texts.pay(amount);
    button.disabled = !ready;
    shell.say("");
  }

  /** A start did not work: the details stay, and the buyer can try again. */
  function showStartError(method: CheckoutMethod, failure: unknown): void {
    clearPart();
    const field = failure instanceof EngineError ? failure.field : "";
    const wrongDetails = field.startsWith("payer.");
    error.textContent = field.endsWith("pickupTooSoon")
      ? texts.errorPickup
      : texts.errorStart;
    askDetails(method, texts.retry, wrongDetails);
  }

  /** Shows the inputs of the method. `all`: also those that are complete. */
  function askDetails(
    method: CheckoutMethod,
    action: string,
    all: boolean,
  ): void {
    const needed = (optionOf(method)?.fields ?? []).filter(
      (field) => all || !isComplete(field, payer.current),
    );
    details = payerForm(needed, payer.current, texts, FORM_ID);
    inputs.replaceChildren(...details.elements);
    step = "details";
    button.hidden = false;
    button.textContent = action;
    button.disabled = false;
  }

  async function startMethod(method: CheckoutMethod): Promise<void> {
    const own = ++turn;
    clearPart();
    error.textContent = "";
    step = "starting";
    button.disabled = true;
    button.textContent = texts.pay(amount);
    details = null;
    inputs.replaceChildren(
      ...((optionOf(method)?.fields ?? []).length > 0 ? [edit] : []),
    );
    edit.onclick = () => {
      turn += 1;
      controller.drop();
      clearPart();
      askDetails(method, texts.continue, true);
    };
    shell.say(texts.preparing);
    try {
      const started = await controller.start(method, payer.current);
      if (started === null || !isCurrent(own)) return;
      if ("closed" in started) return frame.route(started.closed);
      frame.report({ kind: "open" });
      await mount(method, started, own);
    } catch (failure) {
      if (!isCurrent(own)) return;
      if (failure instanceof EngineError && failure.kind === "gone")
        return frame.fail("unavailable");
      // Another payment cannot be ended now: it decides the checkout.
      if (failure instanceof EngineError && failure.field.includes("payment"))
        if (!failure.field.includes("paymentMethod"))
          return void frame.boot({ error: texts.errorLastStep, hold: true });
      showStartError(method, failure);
    }
  }

  function select(method: CheckoutMethod): void {
    turn += 1;
    controller.drop();
    selected = method;
    clearPart();
    place(true);
    error.textContent = "";
    inputs.replaceChildren();
    // In an accordion, the panel opens inside the row of its method.
    if (open.layout === "accordion") rows.get(method)?.append(panel);
    // Card fields open at once. Every other method starts at the button,
    // because a start issues a voucher or opens an app payment. A payment that
    // waits also ends only at the button: the arrow keys move over each row.
    const eager = opensAtSelect(method);
    const complete = (optionOf(method)?.fields ?? []).every((field) =>
      isComplete(field, payer.current),
    );
    if (eager && complete && !waits) return void startMethod(method);
    askDetails(method, eager ? texts.continue : texts.pay(amount), !eager);
  }

  async function submitFields(): Promise<void> {
    const submit = part?.submit;
    if (submit === undefined || submit === null) return;
    const own = turn;
    error.textContent = "";
    lock(true);
    frame.report({ kind: "submitting" });
    const answer = await submit().catch((): CardAnswer => ({
      kind: "refused",
      message: null,
    }));
    if (isCurrent(own)) onAnswer(answer);
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    if (selected === null || button.disabled) return;
    if (step === "fields") return void submitFields();
    if (step !== "details") return;
    const entered = details?.accept();
    if (entered === null || entered === undefined) return;
    payer.current = { ...payer.current, ...entered };
    void startMethod(selected);
  };

  const watch: Watch = controller.watch(
    WATCH_MS,
    () => `${turn}:${attempt}:${busy}`,
    (read) => {
      if (busy || step === "starting") return false;
      if (read.state === "placed" || read.state === "ended") {
        frame.route(read);
        return true;
      }
      const now = read.state === "paying" ? read.paymentAttemptId : null;
      if (now === attempt) return false;
      // Another tab started a payment, or ended the one on this screen.
      void frame.boot();
      return true;
    },
    // A payment that waits, or that is at the provider, can still be paid.
    () => {
      if (!waits && !busy) frame.fail("unavailable");
    },
  );
  screen.onLeave(() => {
    watch.stop();
    part?.destroy();
    if (exitTimer !== null) clearTimeout(exitTimer);
  });

  // An open card payment comes back after a reload. A buyer who came here to
  // choose again chooses by hand, also the method that waits.
  const only = options.length === 1 ? options[0]?.method : undefined;
  const resumed =
    payment.state === "paying" && !waits ? ("card" as const) : undefined;
  const wanted =
    list.select ?? (list.hold === true ? undefined : (resumed ?? only));
  const first =
    wanted === undefined
      ? undefined
      : (optionOf(wanted) ??
        options.find(
          (option) => engineMethod(option.method) === engineMethod(wanted),
        ));
  if (first !== undefined) {
    const radio = radios.get(first.method);
    if (radio !== undefined) radio.checked = true;
    select(first.method);
  }
  if (list.error !== undefined) error.textContent = list.error;
}

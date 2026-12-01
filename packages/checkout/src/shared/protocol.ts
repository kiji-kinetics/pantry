// The messages between the page and the payment frame. Each side drops a
// message that does not have exactly the form below; transport.ts checks who
// sent it.
import {
  exactly,
  isLinkOrNull,
  isText,
  isTextOrNull,
  listOf,
} from "./checks.ts";
import {
  KONBINI_STORES,
  PAYER_FIELDS,
  isCheckoutMethod,
  type CheckoutMethod,
  type KonbiniStore,
  type MethodOption,
  type NextStep,
  type Payer,
  type PayerField,
} from "./methods.ts";
import { parseTheme, type CheckoutTheme } from "./theme.ts";

/** The width that the frame is designed for. A narrow page gives it less. */
export const FRAME_WIDTH = 440;

const LAYOUTS = ["list", "accordion", "tabs"] as const;
export type CheckoutLayout = (typeof LAYOUTS)[number];

const PRESENTATIONS = ["modal", "inline", "headless"] as const;
type Presentation = (typeof PRESENTATIONS)[number];

const LOCALES = ["en", "ja"] as const;
export type CheckoutLocale = (typeof LOCALES)[number];

export type OpenMessage = {
  readonly type: "open";
  readonly checkoutId: string;
  /** The buyer session's token. The frame sends it to the engine only. */
  readonly token: string;
  /** `headless`: the page draws the list and each next step. */
  readonly presentation: Presentation;
  readonly layout: CheckoutLayout;
  /** The order of the methods and a subset of them, or null for all. */
  readonly methods: readonly CheckoutMethod[] | null;
  readonly theme: CheckoutTheme;
  readonly locale: CheckoutLocale;
  /** What the page knows of the buyer, for the fields of a method. */
  readonly payer: Payer;
};

/** What the page asks of a headless frame. */
export type PageCommand =
  | {
      readonly type: "select";
      readonly method: CheckoutMethod;
      readonly payer: Payer;
    }
  | { readonly type: "pay" };

/** The placed order, with the token that reads it. */
export type PlacedOrder = {
  readonly orderId: string;
  readonly recoveryToken: string;
  readonly recoveryExpiresAt: string;
};

const FAIL_REASONS = [
  "expired",
  "declined",
  "payment_received",
  "unavailable",
] as const;
/**
 * Why the checkout cannot be paid. `payment_received`: the shop has the
 * money, and its staff look at it, so the buyer must not pay again.
 */
export type FailReason = (typeof FAIL_REASONS)[number];

/**
 * Where the checkout stands. `submitting`: the provider takes the payment
 * now. `confirming`: the frame waits for the provider's answer. `pending`: the
 * payment waits for longer, for example at a store.
 */
export type CheckoutStatus =
  | { readonly kind: "open" | "submitting" | "confirming" | "pending" }
  | { readonly kind: "paid"; readonly order: PlacedOrder }
  | { readonly kind: "failed"; readonly reason: FailReason };

const CHARGES = ["tax", "shipping", "duty", "stored_value"] as const;
export type ChargeKind = (typeof CHARGES)[number];

export type CheckoutSummary = {
  readonly amountDue: {
    readonly amountMinor: number;
    readonly currency: string;
  };
  readonly lines: readonly {
    readonly title: string | null;
    readonly quantity: number;
    readonly lineTotalMinor: number;
  }[];
  /** What is added to the lines; `stored_value` is what pays a part of them. */
  readonly charges: readonly {
    readonly kind: ChargeKind;
    readonly amountMinor: number;
  }[];
};

export type FrameMessage =
  | { readonly type: "size"; readonly height: number }
  | { readonly type: "status"; readonly status: CheckoutStatus }
  /** The buyer pressed the close button or the done button. */
  | { readonly type: "close" }
  /** Headless: the checkout and its methods, after the frame read them. */
  | {
      readonly type: "methods";
      readonly summary: CheckoutSummary;
      readonly methods: readonly MethodOption[];
    }
  /** Headless: a next step that the page draws. */
  | {
      readonly type: "next_step";
      readonly method: CheckoutMethod;
      readonly step: NextStep;
    }
  /** Headless: the last command did not work. */
  | {
      readonly type: "error";
      readonly code: string;
      readonly message: string | null;
    };

/** A buyer session's token is a signed text: longer than the other fields. */
const MAX_TOKEN = 8192;

function oneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return values.some((known) => known === value);
}

/** The known fields of a payer, as short texts. Everything else is dropped. */
function parsePayer(input: unknown): Payer {
  if (typeof input !== "object" || input === null) return {};
  const known = input as Readonly<Record<string, unknown>>;
  return Object.fromEntries(
    PAYER_FIELDS.flatMap((field) => {
      const value = known[field];
      return typeof value === "string" && value.length <= 255
        ? [[field, value.trim()] as const]
        : [];
    }),
  );
}

export function parseOpen(value: unknown): OpenMessage | null {
  const open = exactly(value, [
    "type",
    "checkoutId",
    "token",
    "presentation",
    "layout",
    "methods",
    "theme",
    "locale",
    "payer",
  ]);
  if (
    open?.type !== "open" ||
    !isText(open.checkoutId, 255) ||
    !isText(open.token, MAX_TOKEN) ||
    !oneOf(PRESENTATIONS, open.presentation) ||
    !oneOf(LAYOUTS, open.layout) ||
    !oneOf(LOCALES, open.locale) ||
    !(open.methods === null || listOf(open.methods, isCheckoutMethod))
  )
    return null;
  return {
    type: "open",
    checkoutId: open.checkoutId,
    token: open.token,
    presentation: open.presentation,
    layout: open.layout,
    methods: open.methods,
    theme: parseTheme(open.theme),
    locale: open.locale,
    payer: parsePayer(open.payer),
  };
}

export function parseCommand(value: unknown): PageCommand | null {
  if (exactly(value, ["type"])?.type === "pay") return { type: "pay" };
  const select = exactly(value, ["type", "method", "payer"]);
  return select?.type === "select" && isCheckoutMethod(select.method)
    ? {
        type: "select",
        method: select.method,
        payer: parsePayer(select.payer),
      }
    : null;
}

/** A message of the frame, as the page accepts it. */
export function parseFrameMessage(value: unknown): FrameMessage | null {
  const type = (value as Readonly<{ type?: unknown }> | null)?.type;
  switch (type) {
    case "close":
      return exactly(value, ["type"]) === null ? null : { type };
    case "size": {
      const height = exactly(value, ["type", "height"])?.height;
      return typeof height === "number" && height > 0 && height < 10_000
        ? { type, height }
        : null;
    }
    case "status": {
      const status = parseStatus(exactly(value, ["type", "status"])?.status);
      return status === null ? null : { type, status };
    }
    case "methods": {
      const fields = exactly(value, ["type", "summary", "methods"]);
      const summary = parseSummary(fields?.summary);
      return summary !== null && listOf(fields?.methods, isMethodOption)
        ? { type, summary, methods: fields.methods }
        : null;
    }
    case "next_step": {
      const fields = exactly(value, ["type", "method", "step"]);
      return isCheckoutMethod(fields?.method) && isNextStep(fields.step)
        ? { type, method: fields.method, step: fields.step }
        : null;
    }
    case "error": {
      const fields = exactly(value, ["type", "code", "message"]);
      return isText(fields?.code, 64) && isTextOrNull(fields.message)
        ? { type, code: fields.code, message: fields.message }
        : null;
    }
    default:
      return null;
  }
}

function parseStatus(value: unknown): CheckoutStatus | null {
  const kind = (value as Readonly<{ kind?: unknown }> | null)?.kind;
  switch (kind) {
    case "open":
    case "submitting":
    case "confirming":
    case "pending":
      return exactly(value, ["kind"]) === null ? null : { kind };
    case "paid": {
      const order = exactly(exactly(value, ["kind", "order"])?.order, [
        "orderId",
        "recoveryToken",
        "recoveryExpiresAt",
      ]);
      return isText(order?.orderId, 255) &&
        isText(order.recoveryToken, MAX_TOKEN) &&
        isText(order.recoveryExpiresAt, 64)
        ? {
            kind,
            order: {
              orderId: order.orderId,
              recoveryToken: order.recoveryToken,
              recoveryExpiresAt: order.recoveryExpiresAt,
            },
          }
        : null;
    }
    case "failed": {
      const reason = exactly(value, ["kind", "reason"])?.reason;
      return oneOf(FAIL_REASONS, reason) ? { kind, reason } : null;
    }
    default:
      return null;
  }
}

function isAmount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function parseSummary(value: unknown): CheckoutSummary | null {
  const summary = exactly(value, ["amountDue", "lines", "charges"]);
  const due = exactly(summary?.amountDue, ["amountMinor", "currency"]);
  return isAmount(due?.amountMinor) &&
    isText(due.currency, 3) &&
    listOf(summary?.lines, isSummaryLine, 1_000) &&
    listOf(summary.charges, isCharge)
    ? {
        amountDue: { amountMinor: due.amountMinor, currency: due.currency },
        lines: summary.lines,
        charges: summary.charges,
      }
    : null;
}

function isCharge(value: unknown): value is CheckoutSummary["charges"][number] {
  const charge = exactly(value, ["kind", "amountMinor"]);
  return oneOf(CHARGES, charge?.kind) && isAmount(charge.amountMinor);
}

function isSummaryLine(
  value: unknown,
): value is CheckoutSummary["lines"][number] {
  const line = exactly(value, ["title", "quantity", "lineTotalMinor"]);
  return (
    line !== null &&
    (line.title === null || typeof line.title === "string") &&
    isAmount(line.quantity) &&
    isAmount(line.lineTotalMinor)
  );
}

function isPayerField(value: unknown): value is PayerField {
  return oneOf(PAYER_FIELDS, value);
}

function isMethodOption(value: unknown): value is MethodOption {
  const option = exactly(value, ["method", "fields"]);
  return (
    isCheckoutMethod(option?.method) && listOf(option.fields, isPayerField)
  );
}

function isStore(value: unknown): value is KonbiniStore {
  return oneOf(KONBINI_STORES, value);
}

function isVoucherCode(value: unknown): value is object {
  const code = exactly(value, ["stores", "paymentCode", "confirmationCode"]);
  return (
    listOf(code?.stores, isStore) &&
    isTextOrNull(code?.paymentCode) &&
    isTextOrNull(code?.confirmationCode)
  );
}

function isNextStep(value: unknown): value is NextStep {
  switch ((value as Readonly<{ kind?: unknown }> | null)?.kind) {
    case "redirect": {
      const step = exactly(value, ["kind", "url"]);
      return step !== null && step.url !== null && isLinkOrNull(step.url);
    }
    case "voucher": {
      const step = exactly(value, [
        "kind",
        "payBy",
        "instructionsUrl",
        "codes",
      ]);
      return (
        step !== null &&
        isTextOrNull(step.payBy) &&
        isLinkOrNull(step.instructionsUrl) &&
        listOf(step.codes, isVoucherCode)
      );
    }
    case "bank_details": {
      const step = exactly(value, [
        "kind",
        "payBy",
        "instructionsUrl",
        "bankName",
        "branchName",
        "accountType",
        "accountNumber",
        "accountHolder",
      ]);
      return (
        step !== null &&
        isTextOrNull(step.payBy) &&
        isLinkOrNull(step.instructionsUrl) &&
        [
          step.bankName,
          step.branchName,
          step.accountType,
          step.accountNumber,
          step.accountHolder,
        ].every((text) => isText(text))
      );
    }
    default:
      return false;
  }
}

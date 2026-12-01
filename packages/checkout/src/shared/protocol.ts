// The messages between the page and the payment frame. The frame takes a
// message only in exactly the form below. The page takes what it needs of it,
// because the frame can be newer. transport.ts checks who sent it.
import {
  atLeast,
  exactly,
  isLink,
  isText,
  isTextOrNull,
  knownOf,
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
  type VoucherCode,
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

/**
 * A message of the frame, as the page accepts it. The frame can be newer than
 * the page: an unknown field, method or charge is left out, and an unknown
 * reason is `unavailable`.
 */
export function parseFrameMessage(value: unknown): FrameMessage | null {
  const message = atLeast(value, ["type"]);
  switch (message?.type) {
    case "close":
      return { type: "close" };
    case "size": {
      const { height } = message;
      return typeof height === "number" && height > 0 && height < 10_000
        ? { type: "size", height }
        : null;
    }
    case "status": {
      const status = parseStatus(message.status);
      return status === null ? null : { type: "status", status };
    }
    case "methods": {
      const summary = parseSummary(message.summary);
      const methods = knownOf(message.methods, parseMethodOption);
      return summary === null || methods === null
        ? null
        : { type: "methods", summary, methods };
    }
    case "next_step": {
      const { method } = message;
      const step = parseNextStep(message.step);
      return isCheckoutMethod(method) && step !== null
        ? { type: "next_step", method, step }
        : null;
    }
    case "error": {
      const { code, message: text } = message;
      return isText(code, 64) && isTextOrNull(text)
        ? { type: "error", code, message: text }
        : null;
    }
    default:
      return null;
  }
}

function parseStatus(value: unknown): CheckoutStatus | null {
  const status = atLeast(value, ["kind"]);
  switch (status?.kind) {
    case "open":
    case "submitting":
    case "confirming":
    case "pending":
      return { kind: status.kind };
    case "paid": {
      const order = atLeast(status.order, [
        "orderId",
        "recoveryToken",
        "recoveryExpiresAt",
      ]);
      return isText(order?.orderId, 255) &&
        isText(order.recoveryToken, MAX_TOKEN) &&
        isText(order.recoveryExpiresAt, 64)
        ? {
            kind: "paid",
            order: {
              orderId: order.orderId,
              recoveryToken: order.recoveryToken,
              recoveryExpiresAt: order.recoveryExpiresAt,
            },
          }
        : null;
    }
    case "failed":
      return {
        kind: "failed",
        reason: oneOf(FAIL_REASONS, status.reason)
          ? status.reason
          : "unavailable",
      };
    default:
      return null;
  }
}

function isAmount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function parseSummary(value: unknown): CheckoutSummary | null {
  const summary = atLeast(value, ["amountDue", "lines", "charges"]);
  const due = atLeast(summary?.amountDue, ["amountMinor", "currency"]);
  const lines = knownOf(summary?.lines, parseLine, 1_000);
  const charges = knownOf(summary?.charges, parseCharge);
  return isAmount(due?.amountMinor) &&
    isText(due.currency, 3) &&
    lines !== null &&
    charges !== null
    ? {
        amountDue: { amountMinor: due.amountMinor, currency: due.currency },
        lines,
        charges,
      }
    : null;
}

function parseCharge(
  value: unknown,
): CheckoutSummary["charges"][number] | null {
  const charge = atLeast(value, ["kind", "amountMinor"]);
  return oneOf(CHARGES, charge?.kind) && isAmount(charge.amountMinor)
    ? { kind: charge.kind, amountMinor: charge.amountMinor }
    : null;
}

function parseLine(value: unknown): CheckoutSummary["lines"][number] | null {
  const line = atLeast(value, ["title", "quantity", "lineTotalMinor"]);
  return (line?.title === null || typeof line?.title === "string") &&
    isAmount(line.quantity) &&
    isAmount(line.lineTotalMinor)
    ? {
        title: line.title,
        quantity: line.quantity,
        lineTotalMinor: line.lineTotalMinor,
      }
    : null;
}

function isPayerField(value: unknown): value is PayerField {
  return oneOf(PAYER_FIELDS, value);
}

/** A method that needs an unknown detail is left out: nobody could give it. */
function parseMethodOption(value: unknown): MethodOption | null {
  const option = atLeast(value, ["method", "fields"]);
  return isCheckoutMethod(option?.method) && listOf(option.fields, isPayerField)
    ? { method: option.method, fields: option.fields }
    : null;
}

function parseVoucherCode(value: unknown): VoucherCode | null {
  const code = atLeast(value, ["stores", "paymentCode", "confirmationCode"]);
  const stores = knownOf(code?.stores, (store): KonbiniStore | null =>
    oneOf(KONBINI_STORES, store) ? store : null,
  );
  return stores !== null &&
    isTextOrNull(code?.paymentCode) &&
    isTextOrNull(code.confirmationCode)
    ? {
        stores,
        paymentCode: code.paymentCode,
        confirmationCode: code.confirmationCode,
      }
    : null;
}

function parseNextStep(value: unknown): NextStep | null {
  const step = atLeast(value, ["kind"]);
  switch (step?.kind) {
    case "redirect":
      return isLink(step.url) ? { kind: "redirect", url: step.url } : null;
    case "voucher": {
      const { payBy, instructionsUrl } = step;
      const codes = knownOf(step.codes, parseVoucherCode);
      return isTextOrNull(payBy) &&
        (instructionsUrl === null || isLink(instructionsUrl)) &&
        codes !== null
        ? { kind: "voucher", payBy, instructionsUrl, codes }
        : null;
    }
    case "bank_details": {
      const { payBy, instructionsUrl, bankName, branchName } = step;
      const { accountType, accountNumber, accountHolder } = step;
      return isTextOrNull(payBy) &&
        (instructionsUrl === null || isLink(instructionsUrl)) &&
        isText(bankName) &&
        isText(branchName) &&
        isText(accountType) &&
        isText(accountNumber) &&
        isText(accountHolder)
        ? {
            kind: "bank_details",
            payBy,
            instructionsUrl,
            bankName,
            branchName,
            accountType,
            accountNumber,
            accountHolder,
          }
        : null;
    }
    default:
      return null;
  }
}

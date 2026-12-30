import type {
  CounterRegisterDeps,
  CounterRegisterFailure,
  CounterSaleView,
} from "@kiji-kinetics/area-cafe-contract/server/counter-sale";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CommercePickupCheckoutLineV1 } from "@kiji-kinetics/commerce-client";
import type {
  CounterPrinterJob,
  CounterRegisterMenuEntry,
  CounterSaleState,
} from "@kiji-kinetics/control-api";
import { counterRequestKey } from "@kiji-kinetics/control-api/portal/counter-sale";
import type { Env } from "@kiji-kinetics/kernel/env";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { exhaustiveList, sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import {
  openCashSaleDrawer,
  printCounterSaleReceipt,
  recordCounterCashAndOpenDrawer,
  runCounterAfterSaleWithDrawer,
} from "../counter-printing";
import {
  cancelCounterSaleCollection,
  loadCounterRegisterSnapshot,
  openCounterSale,
  readCounterSaleView,
  reconcileCounterSale,
} from "../counter-register";
import { readShopTimeZone } from "../data/shop-hours";

/**
 * A sale at the counter (Plan 90), as operations (FND-12): the Register opens
 * a sale, takes its cash, checks or cancels its card payment, refunds it in
 * cash and prints its receipt. The page and the agent run the same commands.
 *
 * A press on the Register is the decision of the person at the counter. An
 * agent only asks: a person answers one card before a sale opens, before the
 * drawer opens and before paper prints.
 *
 * Commerce gets the key of each command from the sale, not from the caller:
 * a second run of one step replays it, whoever asks.
 */

const CHECKOUT_ID = "^checkout_counter_[A-Za-z0-9_-]{4,64}$";
const SALE_ID = Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,128}$" });
const QUOTE_DIGEST = Type.String({ pattern: "^quote_[a-f0-9]{64}$" });
const CURRENCY = Type.String({ pattern: "^[A-Za-z]{3}$" });
/** A word of Commerce or of a payment provider: a code, a reference, a time. */
const REFERENCE = Type.String({ pattern: "^[ -~]{0,255}$" });
const AMOUNT = Type.Integer({ minimum: 1, maximum: 1_000_000_000_000 });

const SALE_STATES = exhaustiveList<CounterSaleState>()([
  "awaiting_collection",
  "collecting",
  "submission_unknown",
  "declined",
  "captured_unplaced",
  "complete",
  "expired",
]);

const money = Type.Object(
  { amountMinor: Type.Integer(), currency: CURRENCY },
  { additionalProperties: false },
);

const saleRecord = Type.Object(
  { id: RECORD_ID, revision: Type.Integer(), state: REFERENCE },
  { additionalProperties: false },
);

/** The sale as the Register reads it: ids, states, numbers and times. */
const saleFacts = Type.Object(
  {
    schemaVersion: Type.Literal("pantry.counter-sale.v1"),
    checkoutId: RECORD_ID,
    pantryLocationId: REFERENCE,
    revision: Type.Integer(),
    state: Type.Unsafe<CounterSaleState>({ type: "string", enum: SALE_STATES }),
    collectable: Type.Boolean(),
    recoverable: orNull(
      Type.Object(
        {
          paymentAttemptId: RECORD_ID,
          reasonCode: REFERENCE,
          reconcileAfter: REFERENCE,
        },
        { additionalProperties: false },
      ),
    ),
    quote: orNull(
      Type.Object(
        {
          quoteDigest: QUOTE_DIGEST,
          checkoutRevision: Type.Integer(),
          lineCount: Type.Integer(),
          amount: money,
        },
        { additionalProperties: false },
      ),
    ),
    orderId: orNull(RECORD_ID),
    capturedPaymentReference: orNull(REFERENCE),
    pickupCode: orNull(REFERENCE),
    paymentMethod: orNull(oneOf(["card", "felica", "qr_code"])),
    tenderBrand: orNull(REFERENCE),
    providerRefundable: orNull(Type.Boolean()),
    manualTender: orNull(
      Type.Object(
        {
          cashReceivedMinor: orNull(Type.Integer()),
          changeDueMinor: orNull(Type.Integer()),
          currency: CURRENCY,
        },
        { additionalProperties: false },
      ),
    ),
    afterSale: orNull(
      Type.Object(
        {
          order: saleRecord,
          payment: saleRecord,
          fulfillment: saleRecord,
          refundState: oneOf(["none", "pending", "completed", "failed"]),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

const printerJob = Type.Object(
  {
    requestId: REFERENCE,
    task: oneOf(["receipt_print", "cash_drawer_kick"]),
    state: Type.String({ pattern: "^[a-z_]{1,40}$" }),
    replayed: Type.Boolean(),
    createdAt: orNull(Type.Integer()),
    updatedAt: orNull(Type.Integer()),
  },
  { additionalProperties: false },
);

/** The sale after a step, with the task of the cash drawer when it opened. */
const saleOutcome = Type.Object(
  { counterSale: saleFacts, drawer: orNull(printerJob) },
  { additionalProperties: false },
);

type SaleOutcome = Static<typeof saleOutcome>;

/** A word of a provider, cut to what an outcome holds. */
function reference(value: string): string {
  return value.replace(/[^ -~]/gu, "?").slice(0, 255);
}

function referenceOrNull(value: string | null | undefined): string | null {
  return value === null || value === undefined ? null : reference(value);
}

function jobFacts(job: CounterPrinterJob): Static<typeof printerJob> {
  return { ...job, requestId: reference(job.requestId) };
}

function outcomeOf(
  sale: CounterSaleView,
  drawer: CounterPrinterJob | null,
): SaleOutcome {
  const record = (
    each: Readonly<{ id: string; revision: number; state: string }>,
  ) => ({ ...each, state: reference(each.state) });
  return {
    counterSale: {
      schemaVersion: sale.schemaVersion,
      checkoutId: sale.checkoutId,
      pantryLocationId: reference(sale.pantryLocationId),
      revision: sale.revision,
      state: sale.state,
      collectable: sale.collectable,
      recoverable:
        sale.recoverable === null
          ? null
          : {
              paymentAttemptId: sale.recoverable.paymentAttemptId,
              reasonCode: reference(sale.recoverable.reasonCode),
              reconcileAfter: reference(sale.recoverable.reconcileAfter),
            },
      quote: sale.quote,
      orderId: sale.orderId,
      capturedPaymentReference: referenceOrNull(sale.capturedPaymentReference),
      pickupCode: referenceOrNull(sale.pickupCode),
      paymentMethod: sale.paymentMethod ?? null,
      tenderBrand: referenceOrNull(sale.tenderBrand),
      providerRefundable: sale.providerRefundable ?? null,
      manualTender: sale.manualTender ?? null,
      afterSale:
        sale.afterSale === null
          ? null
          : {
              order: record(sale.afterSale.order),
              payment: record(sale.afterSale.payment),
              fulfillment: record(sale.afterSale.fulfillment),
              refundState: sale.afterSale.refundState,
            },
    },
    drawer: drawer === null ? null : jobFacts(drawer),
  };
}

const READ_SALE =
  "Call counter_sale_read, and tell the person what the sale shows. Do not call the tool again in this turn.";

const REFUSALS = {
  counter_sale_not_found: {
    status: 404,
    words: {
      en: "The counter has no sale with that id. Nothing changed.",
      ja: "その会計は見つかりません。変更していません。",
    },
    agent: "Do not guess a checkoutId. Ask the person which sale they mean.",
  },
  counter_sale_changed: {
    status: 409,
    words: {
      en: "The sale changed after it was rung up. Look at the sale and try again. Nothing changed.",
      ja: "会計の内容が変わりました。会計を確認して、もう一度お試しください。変更していません。",
    },
    agent: READ_SALE,
  },
  counter_sale_no_quote: {
    status: 409,
    words: {
      en: "This sale has no total to settle. Ring it up again. Nothing changed.",
      ja: "この会計には精算する合計がありません。もう一度会計してください。変更していません。",
    },
    agent: READ_SALE,
  },
  counter_sale_rejected: {
    status: 409,
    words: {
      en: "The shop refused this step of the sale. Nothing changed.",
      ja: "この会計の操作は受け付けられませんでした。変更していません。",
    },
    agent:
      "The detail gives the code of the shop. Call counter_sale_read, and tell the person. Do not call the tool again in this turn.",
  },
  counter_not_set_up: {
    status: 409,
    words: {
      en: "This counter is not set up for sales. Set it up on Counters & payments first. Nothing changed.",
      ja: "このカウンターは販売の設定がされていません。先に「カウンターと決済」で設定してください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  counter_cash_disabled: {
    status: 409,
    words: {
      en: "This counter does not take cash. Nothing changed.",
      ja: "このカウンターは現金を受け付けていません。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  counter_terminal_missing: {
    status: 409,
    words: {
      en: "This counter has no payment terminal. Nothing changed.",
      ja: "このカウンターには決済端末がありません。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  counter_item_unknown: {
    status: 404,
    words: {
      en: "An item of this sale is not on the menu of the counter. Nothing changed.",
      ja: "この会計の商品はカウンターのメニューにありません。変更していません。",
    },
    agent:
      "The detail gives the place of the line in the list. Call sold_out_read for the items of the menu. Do not guess a variantId.",
  },
  counter_item_needs_choice: {
    status: 409,
    words: {
      en: "An item of this sale needs a choice, such as a size. Ring it up on the Register. Nothing changed.",
      ja: "この会計の商品には、サイズなどの選択が必要です。レジで会計してください。変更していません。",
    },
    agent:
      "The detail gives the place of the line in the list. Tell the person to ring that item up on the Register.",
  },
  counter_cash_short: {
    status: 422,
    words: {
      en: "The cash is less than the total of the sale. Nothing changed.",
      ja: "受け取った現金が会計の合計より少ないです。変更していません。",
    },
    agent:
      "The detail gives the total in minor units. Ask the person how much cash the customer gave.",
  },
  counter_sale_paid: {
    status: 409,
    words: {
      en: "This sale is paid already. Nothing changed.",
      ja: "この会計はすでに支払い済みです。変更していません。",
    },
    agent: READ_SALE,
  },
  counter_sale_not_paid: {
    status: 409,
    words: {
      en: "This sale is not paid and placed, so this step does not apply. Nothing changed.",
      ja: "この会計は支払いと注文の確定が済んでいないため、この操作はできません。変更していません。",
    },
    agent: READ_SALE,
  },
  counter_sale_refunded: {
    status: 409,
    words: {
      en: "This sale is refunded already. Nothing changed.",
      ja: "この会計はすでに返金済みです。変更していません。",
    },
    agent: READ_SALE,
  },
  counter_sale_no_payment_open: {
    status: 409,
    words: {
      en: "This sale has no card payment that waits. Nothing changed.",
      ja: "この会計には処理中のカード決済がありません。変更していません。",
    },
    agent: READ_SALE,
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type SaleRefusal = keyof typeof REFUSALS;

/** The refusals of a step, by their codes. */
function refusalsOf<const Codes extends readonly SaleRefusal[]>(
  codes: Codes,
): Readonly<{ [Code in Codes[number]]: (typeof REFUSALS)[Code] }> {
  return Object.fromEntries(
    codes.map((code) => [code, REFUSALS[code]]),
  ) as Readonly<{ [Code in Codes[number]]: (typeof REFUSALS)[Code] }>;
}

/** The codes of the counter functions, as the refusals of the operations. */
const FAILURE_CODES: Readonly<Record<string, SaleRefusal>> = {
  counter_sale_not_found: "counter_sale_not_found",
  counter_policy_not_found: "counter_not_set_up",
  counter_cash_disabled: "counter_cash_disabled",
  terminal_assignment_not_found: "counter_terminal_missing",
  counter_sale_order_not_found: "counter_sale_not_paid",
  counter_sale_after_sale_not_found: "counter_sale_not_paid",
  counter_sale_not_complete: "counter_sale_not_paid",
};

/** The code that Commerce gave with a rejection, when it gave one. */
function rejectionCode(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const { code, error } = value as Readonly<{
    code?: unknown;
    error?: unknown;
  }>;
  if (typeof code === "string") return reference(code);
  return rejectionCode(error);
}

/**
 * True when Commerce knows the key of the command from an earlier run, and
 * a revision of the shop moved since. That run made the change.
 */
function sameCommandAgain(failure: CounterRegisterFailure): boolean {
  const rejection =
    failure.kind === "commerce"
      ? failure.error.kind === "rejected" && failure.error.error
      : failure.extra?.detail;
  return rejectionCode(rejection) === "idempotency_conflict";
}

/**
 * What a failed counter function means for the step. A command with no
 * certain answer is "not known": the gate records it, and the next run of
 * the step has the same key at Commerce.
 */
function failed<Refusal extends SaleRefusal>(
  failure: CounterRegisterFailure,
  may: readonly Refusal[],
): OperationRun<never, Refusal | "counter_sale_rejected"> {
  if (failure.kind === "commerce") {
    if (failure.sent === true)
      throw new Error("Commerce did not confirm the step of the counter sale");
    const { error } = failure;
    if (error.kind === "rejected")
      return refused("counter_sale_rejected", {
        code: rejectionCode(error.error),
      });
    return error.kind === "http" && error.status >= 400 && error.status < 500
      ? refused("counter_sale_rejected", { code: null })
      : { kind: "unavailable" };
  }
  const code = FAILURE_CODES[failure.code];
  const known = may.find((each) => each === code);
  if (known !== undefined) return refused(known);
  if (failure.status >= 500) return { kind: "unavailable" };
  return refused("counter_sale_rejected", {
    code: rejectionCode(failure.extra?.detail) ?? reference(failure.code),
  });
}

type StepContext = OperationCardContext<Env>;

/** The merchant of the shop, as each counter function takes it. */
async function counterDeps(
  context: StepContext,
): Promise<CounterRegisterDeps | null> {
  const merchant = await operationMerchant(context);
  return merchant === null
    ? null
    : {
        env: context.env,
        scope: context.scope,
        organisationId: context.scope.organisationId,
        merchantId: merchant.merchantId,
        client: merchant.client,
      };
}

/** The counter for a card. An error: a card with no read shows nothing. */
async function cardDeps(context: StepContext): Promise<CounterRegisterDeps> {
  const deps = await counterDeps(context);
  if (deps === null) throw new Error("Commerce gave no counter of the shop");
  return deps;
}

/** The sale for a card, or its refusal. An error: Commerce gave no answer. */
async function cardSale(
  context: StepContext,
  checkoutId: string,
): Promise<CounterSaleView | null> {
  const sale = await readCounterSaleView(await cardDeps(context), checkoutId);
  if (sale.ok) return sale.value;
  if (sale.failure.kind === "error" && sale.failure.status === 404) return null;
  throw new Error("Commerce gave no counter sale");
}

const LABELS = {
  sale: { en: "Sale", ja: "会計" },
  order: { en: "Order", ja: "注文" },
  items: { en: "Items", ja: "商品" },
  payment: { en: "Payment", ja: "支払い方法" },
  total: { en: "Total", ja: "合計" },
  cash: { en: "Cash received", ja: "お預かり" },
  change: { en: "Change", ja: "お釣り" },
  refund: { en: "Refund in cash", ja: "現金での返金" },
  state: { en: "State", ja: "状況" },
  receipt: { en: "Receipt", ja: "レシート" },
} as const satisfies Readonly<Record<string, Words>>;

const STATE: Readonly<Record<CounterSaleState, Words>> = {
  awaiting_collection: { en: "waits for payment", ja: "支払い待ち" },
  collecting: { en: "the terminal waits for the card", ja: "端末がカード待ち" },
  submission_unknown: { en: "payment not known", ja: "支払いの結果が不明" },
  declined: { en: "card declined", ja: "カードが承認されませんでした" },
  captured_unplaced: {
    en: "paid, order not placed",
    ja: "支払い済み・注文未確定",
  },
  complete: { en: "paid and placed", ja: "支払い済み・注文確定" },
  expired: { en: "expired", ja: "期限切れ" },
};

function fact(label: Words, value: OperationFact["after"]): OperationFact {
  return { label, before: null, after: value };
}

/** The line of a card that names the sale: its pickup code, or its total. */
function saleFact(sale: CounterSaleView): OperationFact {
  return typeof sale.pickupCode === "string"
    ? fact(LABELS.order, sale.pickupCode)
    : fact(LABELS.state, STATE[sale.state]);
}

function totalOf(sale: CounterSaleView): string | null {
  return sale.quote === null
    ? null
    : moneyText(sale.quote.amount.amountMinor, sale.quote.amount.currency);
}

const SALE_STEP = {
  subject: ({ checkoutId }: Readonly<{ checkoutId: string }>) => ({
    type: "counter_sale",
    id: checkoutId,
  }),
  // Ids, a count and an amount: the input holds no text.
  content: {
    scope: "counter-sale:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  readBack: "counter_sale_read",
  undo: { kind: "final" },
} as const;

const TAKE = {
  capability: CAPABILITY_KEYS.commerceCounterSaleTake,
  role: "operator",
  readRole: "operator",
} as const;

// ---------------------------------------------------------------------------
// counter_sale.open
// ---------------------------------------------------------------------------

const QUANTITY = Type.Integer({ minimum: 1, maximum: 999 });

const openInput = Type.Object(
  {
    /** Null: the main counter of the café. */
    pantryLocationId: orNull(SALE_ID),
    checkoutId: Type.String({ pattern: CHECKOUT_ID }),
    /** Null: the terminal of the counter, or cash where it has none. */
    tender: orNull(oneOf(["terminal", "cash"])),
    lines: Type.Array(
      Type.Union([
        Type.Object(
          {
            kind: Type.Literal("menu"),
            menuId: SALE_ID,
            menuEntryId: SALE_ID,
            modifierOptionIds: Type.Array(SALE_ID, { maxItems: 40 }),
            quantity: QUANTITY,
          },
          { additionalProperties: false },
        ),
        Type.Object(
          {
            kind: Type.Literal("catalog"),
            variantId: SALE_ID,
            quantity: QUANTITY,
          },
          { additionalProperties: false },
        ),
      ]),
      { minItems: 1, maxItems: 60 },
    ),
  },
  { additionalProperties: false },
);

type OpenInput = Static<typeof openInput>;
type OpenLine = OpenInput["lines"][number];

type OpenRefusal =
  | "counter_sale_rejected"
  | "counter_not_set_up"
  | "counter_cash_disabled"
  | "counter_terminal_missing"
  | "counter_item_unknown"
  | "counter_item_needs_choice";

type Counter = Readonly<{
  pantryLocationId: string;
  /** The keys of the Register at this counter. Null: it sells no menu. */
  entries: readonly (CounterRegisterMenuEntry & { menuId: string })[] | null;
}>;

/**
 * The counter of a sale with the keys of its Register. Null: Commerce gave no
 * answer. Only a sale that names an item by its variant, or no counter, needs
 * this read: the Register names each key itself.
 */
async function counterOf(
  deps: CounterRegisterDeps,
  pantryLocationId: string | null,
): Promise<Counter | null> {
  const loaded = await loadCounterRegisterSnapshot(deps, pantryLocationId);
  if (!loaded.ok) return null;
  const { menu, policy } = loaded.value;
  return {
    pantryLocationId: loaded.value.pantryLocationId,
    entries:
      menu === null || policy?.catalogScope.kind !== "published_menu"
        ? null
        : menu.sections.flatMap((section) =>
            section.entries.map((entry) => ({ ...entry, menuId: menu.menuId })),
          ),
  };
}

type Placed = Readonly<{
  pantryLocationId: string;
  lines: readonly OpenLine[];
}>;

/**
 * The lines as the counter sells them. A counter with a published menu sells
 * its keys only, so an item that a caller names by its variant becomes the
 * key of that item.
 */
async function placeLines(
  deps: CounterRegisterDeps,
  input: OpenInput,
): Promise<Placed | OperationRun<never, OpenRefusal>> {
  const { pantryLocationId, lines } = input;
  if (pantryLocationId !== null) {
    if (lines.every((line) => line.kind === "menu"))
      return { pantryLocationId, lines };
    // A counter that sells catalog items takes the lines as they are.
    const configuration = await deps.client.readPointOfSaleConfiguration(
      deps.merchantId,
      pantryLocationId,
    );
    if (!configuration.ok)
      return configuration.error.kind === "http" &&
        configuration.error.status === 404
        ? refused("counter_not_set_up")
        : { kind: "unavailable" };
    if (configuration.value.catalogScope?.kind !== "published_menu")
      return { pantryLocationId, lines };
  }
  const counter = await counterOf(deps, pantryLocationId);
  if (counter === null) return { kind: "unavailable" };
  if (counter.pantryLocationId === "") return refused("counter_not_set_up");
  const placed: OpenLine[] = [];
  for (const [index, line] of lines.entries()) {
    if (line.kind === "menu" || counter.entries === null) {
      placed.push(line);
      continue;
    }
    const entry = counter.entries.find(
      (each) => each.variantId === line.variantId,
    );
    if (entry === undefined) return refused("counter_item_unknown", { index });
    if (entry.modifierGroups.some((group) => group.minimumSelections > 0))
      return refused("counter_item_needs_choice", { index });
    placed.push({
      kind: "menu",
      menuId: entry.menuId,
      menuEntryId: entry.menuEntryId,
      modifierOptionIds: [],
      quantity: line.quantity,
    });
  }
  return { pantryLocationId: counter.pantryLocationId, lines: placed };
}

/** The ids of the lines come from the sale, so a second run names the same. */
async function checkoutLines(
  checkoutId: string,
  lines: readonly OpenLine[],
): Promise<readonly CommercePickupCheckoutLineV1[]> {
  return Promise.all(
    lines.map(async (line, index) => {
      const digest = await sha256Hex(`${checkoutId}\n${String(index)}`);
      const lineId = `line_${digest.slice(0, 32)}`;
      return {
        cartLineId: `cart_${lineId}`,
        checkoutLineId: lineId,
        source:
          line.kind === "menu"
            ? {
                kind: "menu" as const,
                menuId: line.menuId,
                menuEntryId: line.menuEntryId,
                modifierOptionIds: [...line.modifierOptionIds],
              }
            : { kind: "catalog" as const, variantId: line.variantId },
        quantity: { amount: line.quantity, scale: 0, unit: "each" as const },
      };
    }),
  );
}

const TENDER: Readonly<Record<"terminal" | "cash" | "counter", Words>> = {
  terminal: { en: "card terminal", ja: "決済端末" },
  cash: { en: "cash", ja: "現金" },
  counter: { en: "as the counter is set up", ja: "カウンターの設定どおり" },
};

export const counterSaleOpen = defineOperation({
  id: "counter_sale.open",
  title: { en: "Ring up a sale at the counter", ja: "店頭の会計を始める" },
  description:
    "Ring up one sale at the counter of the café, as staff do on the Register. It makes the sale with its total; it takes no money. Then call counter_sale_cash for a cash sale. " +
    "checkoutId names this one sale: make a new id for each sale, checkout_counter_ and 12 or more random letters and digits, and never use an id a second time. " +
    "pantryLocationId: null for the main counter, or a locationId of terminals_read. tender: cash, terminal, or null for the terminal of the counter. " +
    "lines: one for each item. Use kind catalog with a variantId from sold_out_read and the quantity. The Register uses kind menu with the ids of its keys. An item that needs a choice, such as a size, is for the Register: do not guess an option.",
  input: openInput,
  outcome: saleOutcome,
  refusals: refusalsOf([
    "counter_sale_rejected",
    "counter_not_set_up",
    "counter_cash_disabled",
    "counter_terminal_missing",
    "counter_item_unknown",
    "counter_item_needs_choice",
  ]),
  ...SALE_STEP,
  authority: TAKE,
  // An open sale holds stock for its customer until it is paid or expires,
  // and no step takes it back.
  level: 2,
  repeat: "value",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<OpenRefusal>> => {
    const deps = await cardDeps(context);
    const counter = await counterOf(deps, input.pantryLocationId);
    if (counter === null) throw new Error("Commerce gave no counter");
    if (counter.pantryLocationId === "") return refused("counter_not_set_up");
    const names: string[] = [];
    for (const [index, line] of input.lines.entries()) {
      const entry = counter.entries?.find((each) =>
        line.kind === "menu"
          ? each.menuEntryId === line.menuEntryId
          : each.variantId === line.variantId,
      );
      if (entry === undefined)
        return refused("counter_item_unknown", { index });
      if (
        line.kind === "catalog" &&
        entry.modifierGroups.some((group) => group.minimumSelections > 0)
      )
        return refused("counter_item_needs_choice", { index });
      names.push(`${String(line.quantity)} × ${entry.title}`);
    }
    return {
      kind: "card",
      facts: [
        // The title of a product is text of a person: it is the value.
        { ...fact(LABELS.items, names.join(", ")), written: true },
        fact(LABELS.payment, TENDER[input.tender ?? "counter"]),
      ],
    };
  },
  say: {
    en: ({ counterSale }) =>
      counterSale.quote === null
        ? "The sale is open."
        : `The sale is open. The total is ${moneyText(counterSale.quote.amount.amountMinor, counterSale.quote.amount.currency)}.`,
    ja: ({ counterSale }) =>
      counterSale.quote === null
        ? "会計を始めました。"
        : `会計を始めました。合計は${moneyText(counterSale.quote.amount.amountMinor, counterSale.quote.amount.currency)}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<SaleOutcome, OpenRefusal>> => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const placed = await placeLines(deps, input);
    if ("kind" in placed) return placed;
    const opened = await openCounterSale(deps, {
      pantryLocationId: placed.pantryLocationId,
      checkoutId: input.checkoutId,
      lines: await checkoutLines(input.checkoutId, placed.lines),
      operatorIdentity: context.actor.member.userId,
      idempotencyKey: await counterRequestKey("open", input.checkoutId),
      ...(input.tender === null ? {} : { tenderMode: input.tender }),
    });
    const sale = await readCounterSaleView(deps, input.checkoutId);
    if (!opened.ok) {
      // Commerce has this sale from an earlier run of the step, and the shop
      // changed since: the answer is the sale, as for the first run.
      return sale.ok && sameCommandAgain(opened.failure)
        ? { kind: "done", outcome: outcomeOf(sale.value, null) }
        : failed(opened.failure, [
            "counter_not_set_up",
            "counter_cash_disabled",
            "counter_terminal_missing",
          ]);
    }
    // The sale is open: only its read failed.
    if (!sale.ok) throw new Error("Commerce gave no sale after it opened it");
    return { kind: "done", outcome: outcomeOf(sale.value, null) };
  },
});

// ---------------------------------------------------------------------------
// counter_sale.cash
// ---------------------------------------------------------------------------

type CashRefusal =
  | "counter_sale_not_found"
  | "counter_sale_changed"
  | "counter_sale_no_quote"
  | "counter_sale_rejected"
  | "counter_sale_paid"
  | "counter_cash_short";

const cashInput = Type.Object(
  {
    checkoutId: RECORD_ID,
    /** The cash of the customer, in the minor unit of the sale's currency. */
    cashReceivedMinor: AMOUNT,
    /** The total that the person saw. Null: the total of now. */
    quoteDigest: orNull(QUOTE_DIGEST),
  },
  { additionalProperties: false },
);

type CashInput = Static<typeof cashInput>;

type Quote = NonNullable<CounterSaleView["quote"]>;

/** The total that the cash settles, or the refusal of today. */
function cashQuote(
  sale: CounterSaleView | null,
  { cashReceivedMinor, quoteDigest }: CashInput,
): Quote | OperationRefused<CashRefusal> {
  if (sale === null) return refused("counter_sale_not_found");
  const { quote } = sale;
  if (quote === null) return refused("counter_sale_no_quote");
  if (quoteDigest !== null && quoteDigest !== quote.quoteDigest)
    return refused("counter_sale_changed");
  return cashReceivedMinor < quote.amount.amountMinor
    ? refused("counter_cash_short", { totalMinor: quote.amount.amountMinor })
    : quote;
}

export const counterSaleCash = defineOperation({
  id: "counter_sale.cash",
  title: {
    en: "Take cash for a counter sale",
    ja: "店頭の会計を現金で受け取る",
  },
  description:
    "Record that the customer paid one open counter sale in cash, as staff do on the Register. It places the order, and the cash drawer of the counter opens. Give the checkoutId of the sale and cashReceivedMinor: the cash that the customer gave, in the minor unit of the currency (640 yen is 640). Pantry calculates the change. " +
    "quoteDigest: null. Use it only when the person says that the customer paid in cash, and never to try a payment.",
  input: cashInput,
  outcome: saleOutcome,
  refusals: refusalsOf([
    "counter_sale_not_found",
    "counter_sale_changed",
    "counter_sale_no_quote",
    "counter_sale_rejected",
    "counter_sale_paid",
    "counter_cash_short",
  ]),
  ...SALE_STEP,
  authority: TAKE,
  // Money moves and the drawer opens.
  level: 2,
  repeat: "value",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<CashRefusal>> => {
    const sale = await cardSale(context, input.checkoutId);
    // Nobody decides a second payment of a sale. The run itself takes a
    // second press of the same sale: Commerce answers it with the first one.
    if (sale?.state === "complete") return refused("counter_sale_paid");
    const quote = cashQuote(sale, input);
    if ("kind" in quote) return quote;
    const { amountMinor, currency } = quote.amount;
    return {
      kind: "card",
      facts: [
        fact(LABELS.total, moneyText(amountMinor, currency)),
        fact(LABELS.cash, moneyText(input.cashReceivedMinor, currency)),
        fact(
          LABELS.change,
          moneyText(input.cashReceivedMinor - amountMinor, currency),
        ),
      ],
    };
  },
  say: {
    en: ({ counterSale }) => cashSentence(counterSale, "en"),
    ja: ({ counterSale }) => cashSentence(counterSale, "ja"),
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<SaleOutcome, CashRefusal>> => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const sale = await readCounterSaleView(deps, input.checkoutId);
    if (
      !sale.ok &&
      !(sale.failure.kind === "error" && sale.failure.status === 404)
    )
      return { kind: "unavailable" };
    const quote = cashQuote(sale.ok ? sale.value : null, input);
    if ("kind" in quote) return quote;
    if (sale.ok && sale.value.state === "complete") {
      // A second run of the step, from any till: the sale is as the first
      // run left it. The drawer task of the sale is read, and opens nothing.
      if ((sale.value.manualTender ?? null) === null)
        return refused("counter_sale_paid");
      return {
        kind: "done",
        outcome: outcomeOf(
          sale.value,
          await openCashSaleDrawer(deps, sale.value),
        ),
      };
    }
    const settled = await recordCounterCashAndOpenDrawer(deps, {
      checkoutId: input.checkoutId,
      checkoutRevision: quote.checkoutRevision,
      quoteDigest: quote.quoteDigest,
      cashReceived: {
        amountMinor: input.cashReceivedMinor,
        currency: quote.amount.currency,
      },
      idempotencyKey: await counterRequestKey(
        "cash",
        input.checkoutId,
        quote.quoteDigest,
      ),
    });
    return settled.ok
      ? {
          kind: "done",
          outcome: outcomeOf(settled.value.counterSale, settled.value.drawer),
        }
      : failed(settled.failure, ["counter_sale_not_found"]);
  },
});

function cashSentence(
  sale: SaleOutcome["counterSale"],
  language: keyof Words,
): string {
  const change = sale.manualTender?.changeDueMinor ?? null;
  const currency = sale.manualTender?.currency ?? "JPY";
  if (sale.state !== "complete")
    return language === "en"
      ? `The cash is recorded, and the sale is ${STATE[sale.state].en}.`
      : `現金を記録しました。会計は「${STATE[sale.state].ja}」です。`;
  if (change === null)
    return language === "en"
      ? "The sale is paid in cash."
      : "現金で会計しました。";
  return language === "en"
    ? `The sale is paid in cash. The change is ${moneyText(change, currency)}.`
    : `現金で会計しました。お釣りは${moneyText(change, currency)}です。`;
}

// ---------------------------------------------------------------------------
// counter_sale.cancel, counter_sale.reconcile
// ---------------------------------------------------------------------------

type PaymentRefusal =
  | "counter_sale_not_found"
  | "counter_sale_rejected"
  | "counter_sale_no_payment_open";

const saleInput = Type.Object(
  { checkoutId: RECORD_ID },
  { additionalProperties: false },
);

/** The card of a step on the card payment of a sale that is not placed. */
async function paymentCard(
  context: StepContext,
  checkoutId: string,
  after: Words,
): Promise<OperationCard<PaymentRefusal>> {
  const sale = await cardSale(context, checkoutId);
  if (sale === null) return refused("counter_sale_not_found");
  if (sale.state !== "collecting" && sale.state !== "submission_unknown")
    return refused("counter_sale_no_payment_open");
  const total = totalOf(sale);
  return {
    kind: "card",
    facts: [
      ...(total === null ? [] : [fact(LABELS.total, total)]),
      { label: LABELS.state, before: STATE[sale.state], after },
    ],
  };
}

function stateSentence(
  { counterSale }: SaleOutcome,
  language: keyof Words,
): string {
  return language === "en"
    ? `The sale is now: ${STATE[counterSale.state].en}.`
    : `会計は「${STATE[counterSale.state].ja}」です。`;
}

/**
 * The key of a step that each press asks for anew: the gate gives a second
 * run of one call the key of its first run.
 */
function callKey(action: string, checkoutId: string, key: string) {
  return counterRequestKey(action, checkoutId, key);
}

/**
 * What the two steps on the card payment of a sale share: they name the
 * sale, and the answer is the sale as the payment provider leaves it.
 */
const PAYMENT_STEP = {
  input: saleInput,
  outcome: saleOutcome,
  refusals: refusalsOf([
    "counter_sale_not_found",
    "counter_sale_rejected",
    "counter_sale_no_payment_open",
  ]),
  ...SALE_STEP,
  authority: TAKE,
  level: 2,
  repeat: "key",
  say: {
    en: (outcome: SaleOutcome) => stateSentence(outcome, "en"),
    ja: (outcome: SaleOutcome) => stateSentence(outcome, "ja"),
  },
} as const;

async function runPaymentStep(
  context: OperationContext<Env>,
  step: "cancel" | "reconcile",
  checkoutId: string,
): Promise<OperationRun<SaleOutcome, PaymentRefusal>> {
  const deps = await counterDeps(context);
  if (deps === null) return { kind: "unavailable" };
  const change =
    step === "cancel" ? cancelCounterSaleCollection : reconcileCounterSale;
  const changed = await change(deps, {
    checkoutId,
    idempotencyKey: await callKey(step, checkoutId, context.key),
  });
  return changed.ok
    ? { kind: "done", outcome: outcomeOf(changed.value, null) }
    : failed(changed.failure, ["counter_sale_not_found"]);
}

export const counterSaleCancel = defineOperation({
  id: "counter_sale.cancel",
  title: {
    en: "Cancel the card payment of a counter sale",
    ja: "店頭の会計のカード決済を取り消す",
  },
  description:
    "Cancel the card payment that waits on the terminal for one counter sale, as Cancel does on the Register. Give the checkoutId of the sale. The terminal stops, and Pantry then reads what the payment provider says: a payment that the customer finished stays paid. It refunds nothing. A paid sale has another path: the person cancels it on the Register, and an owner or admin approves.",
  // The terminal stops for the customer who stands there.
  ...PAYMENT_STEP,
  card: (context: StepContext, { checkoutId }) =>
    paymentCard(context, checkoutId, {
      en: "the terminal stops",
      ja: "端末を止めます",
    }),
  run: (context: OperationContext<Env>, { checkoutId }) =>
    runPaymentStep(context, "cancel", checkoutId),
});

export const counterSaleReconcile = defineOperation({
  id: "counter_sale.reconcile",
  title: {
    en: "Check the card payment of a counter sale",
    ja: "店頭の会計のカード決済を確認する",
  },
  description:
    "Ask the payment provider what became of the card payment of one counter sale, as Check terminal does on the Register. Give the checkoutId of the sale. When the customer has paid, Pantry places the order. It takes no new payment and refunds nothing.",
  // A payment that the provider confirms places the order of the customer.
  ...PAYMENT_STEP,
  card: (context: StepContext, { checkoutId }) =>
    paymentCard(context, checkoutId, {
      en: "as the payment provider says",
      ja: "決済会社の記録に合わせます",
    }),
  run: (context: OperationContext<Env>, { checkoutId }) =>
    runPaymentStep(context, "reconcile", checkoutId),
});

// ---------------------------------------------------------------------------
// counter_sale.manual_cash_refund
// ---------------------------------------------------------------------------

type RefundRefusal =
  | "counter_sale_not_found"
  | "counter_sale_rejected"
  | "counter_sale_not_paid"
  | "counter_sale_refunded";

export const counterSaleManualCashRefund = defineOperation({
  id: "counter_sale.manual_cash_refund",
  title: {
    en: "Refund a counter sale in cash",
    ja: "店頭の会計を現金で返金する",
  },
  description:
    "Record that the shop gives the whole amount of one paid counter sale back in cash from the drawer, and open the drawer. Give the checkoutId of the sale. It refunds the whole sale: it takes no amount. It sends no money to a card. An owner or admin decides it. For a refund to the card, the person cancels the sale on the Register.",
  input: saleInput,
  outcome: saleOutcome,
  refusals: refusalsOf([
    "counter_sale_not_found",
    "counter_sale_rejected",
    "counter_sale_not_paid",
    "counter_sale_refunded",
  ]),
  ...SALE_STEP,
  authority: {
    capability: CAPABILITY_KEYS.commerceCounterSaleRefund,
    role: "admin",
    readRole: "operator",
  },
  // Money leaves the drawer: each owner and admin sees the card.
  level: 3,
  repeat: "value",
  card: async (
    context: StepContext,
    { checkoutId },
  ): Promise<OperationCard<RefundRefusal>> => {
    const sale = await cardSale(context, checkoutId);
    if (sale === null) return refused("counter_sale_not_found");
    if (sale.afterSale === null) return refused("counter_sale_not_paid");
    if (sale.afterSale.refundState === "completed")
      return refused("counter_sale_refunded");
    const total = totalOf(sale);
    return {
      kind: "card",
      facts: [
        saleFact(sale),
        ...(total === null ? [] : [fact(LABELS.refund, total)]),
      ],
    };
  },
  say: {
    en: ({ counterSale }) =>
      counterSale.afterSale?.refundState === "completed"
        ? "The sale is refunded in cash."
        : "The refund is not complete. Look at the sale.",
    ja: ({ counterSale }) =>
      counterSale.afterSale?.refundState === "completed"
        ? "現金で返金しました。"
        : "返金は完了していません。会計を確認してください。",
  },
  run: async (
    context: OperationContext<Env>,
    { checkoutId },
  ): Promise<OperationRun<SaleOutcome, RefundRefusal>> => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const before = await readCounterSaleView(deps, checkoutId);
    // A second run of the step: one refund, and the drawer stays shut.
    if (before.ok && before.value.afterSale?.refundState === "completed")
      return { kind: "done", outcome: outcomeOf(before.value, null) };
    const refundedSale = await runCounterAfterSaleWithDrawer(deps, {
      checkoutId,
      action: "manual_cash_refund",
      idempotencyKey: await counterRequestKey("manual-cash-refund", checkoutId),
    });
    return refundedSale.ok
      ? {
          kind: "done",
          outcome: outcomeOf(
            refundedSale.value.counterSale,
            refundedSale.value.drawer,
          ),
        }
      : failed(refundedSale.failure, [
          "counter_sale_not_found",
          "counter_sale_not_paid",
        ]);
  },
});

// ---------------------------------------------------------------------------
// counter_receipt.print
// ---------------------------------------------------------------------------

type PrintRefusal =
  "counter_sale_not_found" | "counter_sale_rejected" | "counter_sale_not_paid";

const COPY: Readonly<Record<"original" | "reprint", Words>> = {
  original: { en: "first copy", ja: "1枚目" },
  reprint: { en: "reprint", ja: "再発行" },
};

export const counterReceiptPrint = defineOperation({
  id: "counter_receipt.print",
  title: {
    en: "Print the receipt of a counter sale",
    ja: "店頭の会計のレシートを印刷",
  },
  description:
    "Print the receipt of one paid counter sale on the receipt printer of its counter, as Print receipt does on the Register. Give the checkoutId of the sale. copy: original for the first receipt, reprint for another copy, which the paper marks as a reprint. timeZone: null. " +
    "Use it only when the person at the counter asks for the paper. state in the answer says what the printer did: done printed; no_printer means that the counter has no printer, and the person prints from the Register.",
  input: Type.Object(
    {
      checkoutId: RECORD_ID,
      copy: oneOf(["original", "reprint"]),
      /** The zone of the page's device. Null: the zone of the shop. */
      timeZone: orNull(Type.String({ pattern: "^[A-Za-z0-9_+/-]{1,64}$" })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object({ job: printerJob }, { additionalProperties: false }),
  refusals: refusalsOf([
    "counter_sale_not_found",
    "counter_sale_rejected",
    "counter_sale_not_paid",
  ]),
  subject: SALE_STEP.subject,
  content: SALE_STEP.content,
  undo: SALE_STEP.undo,
  readBack: "sale_receipt_read",
  authority: TAKE,
  // Paper for the customer at the counter: nobody takes a print back.
  level: 2,
  repeat: "key",
  card: async (
    context: StepContext,
    { checkoutId, copy },
  ): Promise<OperationCard<PrintRefusal>> => {
    const sale = await cardSale(context, checkoutId);
    if (sale === null) return refused("counter_sale_not_found");
    if (sale.orderId === null) return refused("counter_sale_not_paid");
    return {
      kind: "card",
      facts: [saleFact(sale), fact(LABELS.receipt, COPY[copy])],
    };
  },
  say: {
    en: ({ job }) =>
      job.state === "done"
        ? "The receipt printed."
        : job.state === "no_printer"
          ? "This counter has no receipt printer. Print the receipt from the Register."
          : "The receipt did not print. Look at the printer.",
    ja: ({ job }) =>
      job.state === "done"
        ? "レシートを印刷しました。"
        : job.state === "no_printer"
          ? "このカウンターにはレシートプリンターがありません。レジから印刷してください。"
          : "レシートを印刷できませんでした。プリンターを確認してください。",
  },
  run: async (
    context: OperationContext<Env>,
    { checkoutId, copy, timeZone },
  ): Promise<
    OperationRun<Readonly<{ job: Static<typeof printerJob> }>, PrintRefusal>
  > => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const printed = await printCounterSaleReceipt(deps, {
      checkoutId,
      requestId: `print_${await callKey("receipt", checkoutId, context.key)}`,
      timeZone:
        timeZone ??
        (await readShopTimeZone(
          context.scope.database,
          context.scope.organisationId,
        )),
      copy,
    });
    return printed.ok
      ? { kind: "done", outcome: { job: jobFacts(printed.value) } }
      : failed(printed.failure, [
          "counter_sale_not_found",
          "counter_sale_not_paid",
        ]);
  },
});

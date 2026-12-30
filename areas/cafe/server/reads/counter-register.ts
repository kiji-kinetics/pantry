import type {
  CounterRegisterDeps,
  CounterRegisterFailure,
} from "@kiji-kinetics/area-cafe-contract/server/counter-sale";
import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  listActivity,
  personReaderKey,
} from "@kiji-kinetics/operations/activity";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import {
  readCounterPrinter,
  readCounterReceiptSettings,
  readReceiptContent,
  readSalePrinting,
} from "../counter-printing";
import {
  loadCounterRegisterSnapshot,
  readCounterSaleView,
} from "../counter-register";

const ORDERS = 40;
const LINES = 30;

/** A sale that staff opened and did not finish. A paid or expired sale is none. */
const UNFINISHED = [
  "awaiting_collection",
  "collecting",
  "submission_unknown",
  "declined",
  "captured_unplaced",
] as const;
type Unfinished = (typeof UNFINISHED)[number];
/** The newest sales of the counter that the read looks at, and how far back. */
const SALES_CHECKED = 10;
const SALES_OPENED = 50;
const SALES_SINCE_MS = 12 * 60 * 60 * 1_000;

const PRINTER = orNull(
  Type.Object({
    name: writtenText("member", 160),
    drawer: Type.Boolean(),
    connected: Type.Boolean(),
  }),
);
const REGISTRATION_NUMBER = orNull(CODE_WORD);

export const counterRegisterRead = defineRead({
  id: "counter_register.read",
  title: { en: "The Register of a counter", ja: "カウンターのレジ" },
  description:
    "Read if one counter is ready to sell, the open pickup orders that staff see at the Register, and the sales that somebody rang up there and did not finish. Give locationId null for the main counter of the café, or a locationId of terminals_read. counter null means that no counter is set up there. terminal.ready false says why in blockedReason. For a terminal on the shop gateway, device_read gives its last contact. printer null means that the browser prints the receipt. An order says only that it is a gift: packing_slip_read gives the message. " +
    "unfinishedSales lists the sales of the last 12 hours that are not paid and placed: each has the checkoutId that counter_sale_cash, counter_sale_reconcile and counter_sale_cancel take, its state, its total and when it was rung up. Such a sale has no pickup code yet. more true means that the counter rang up more sales than the read looked at. Amounts are in minor units.",
  words: {
    en: "is the register ready, can we take cash, open orders at the counter, till, cash drawer, receipt printer connected, counter not working, orders waiting for pickup, sale not finished, open sale at the register, unpaid sale, sale left open",
    ja: "レジは使えますか、現金は使えますか、カウンターの注文、受け取り待ち、レジの状態、ドロワー、レシートプリンター、未渡しの注文、終わっていない会計、開いたままの会計、未払いの会計、途中の会計",
  },
  role: "operator",
  readers: "asker",
  input: Type.Object(
    { locationId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  subject: ({ locationId }) => ({ type: "counter_register", id: locationId }),
  view: Type.Object({
    locationId: orNull(RECORD_ID),
    counter: orNull(
      Type.Object({
        currency: CODE_WORD,
        cashEnabled: Type.Boolean(),
        tax: Type.Object({
          kind: oneOf(["none", "percentage"]),
          basisPoints: Type.Integer(),
          inclusion: oneOf(["included", "added"]),
        }),
        invoiceRegistrationNumber: REGISTRATION_NUMBER,
      }),
    ),
    terminal: Type.Object({
      assigned: Type.Boolean(),
      ready: Type.Boolean(),
      blockedReason: orNull(CODE_WORD),
      methods: Type.Array(oneOf(["card", "felica", "qr_code"]), {
        maxItems: 3,
      }),
    }),
    printer: PRINTER,
    menu: orNull(
      Type.Object({
        name: writtenText("member", 160),
        items: Type.Integer(),
        notAvailable: Type.Integer(),
      }),
    ),
    ...boundedList(
      "openOrders",
      Type.Object({
        orderId: RECORD_ID,
        code: writtenText("pantry", 40),
        channel: CODE_WORD,
        stage: oneOf(["preparing", "ready"]),
        placedAt: ISO_TIME,
        promisedAt: orNull(ISO_TIME),
        gift: Type.Boolean(),
        lines: Type.Array(writtenText("member", 200), { maxItems: 20 }),
      }),
      ORDERS,
    ),
    unfinishedSales: Type.Object(
      boundedList(
        "sales",
        Type.Object({
          checkoutId: RECORD_ID,
          state: oneOf(UNFINISHED),
          openedAt: ISO_TIME,
          totalMinor: orNull(Type.Integer()),
          currency: orNull(CODE_WORD),
          lines: orNull(Type.Integer()),
        }),
        SALES_CHECKED,
      ),
    ),
  }),
  run: async (context: ReadContext<Env>, { locationId }) => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const loaded = await loadCounterRegisterSnapshot(deps, locationId);
    if (!loaded.ok) return refused(loaded.failure);
    const { policy, terminal, menu, openOrders, pantryLocationId } =
      loaded.value;
    if (locationId !== null && policy === null) return { kind: "missing" };
    const unfinishedSales =
      policy === null
        ? { sales: [], more: false }
        : await readUnfinishedSales(context, deps, pantryLocationId);
    if (unfinishedSales === null) return { kind: "unavailable" };
    const [settings, printer] =
      policy === null
        ? [null, null]
        : await Promise.all([
            readCounterReceiptSettings(
              deps.scope.database,
              deps.organisationId,
              pantryLocationId,
            ),
            readCounterPrinter(deps, pantryLocationId),
          ]);
    const entries = menu?.sections.flatMap((section) => section.entries) ?? [];
    return {
      kind: "found",
      view: {
        locationId: pantryLocationId === "" ? null : pantryLocationId,
        counter:
          policy === null
            ? null
            : {
                currency: policy.currency,
                cashEnabled: policy.cashEnabled,
                tax: {
                  kind: policy.tax.kind,
                  basisPoints: policy.tax.basisPoints,
                  inclusion: policy.tax.inclusion,
                },
                invoiceRegistrationNumber:
                  settings?.invoiceRegistrationNumber ?? null,
              },
        terminal: {
          assigned: terminal.assigned,
          ready: terminal.ready,
          blockedReason: terminal.blockedReason,
          methods: [...terminal.supportedMethods],
        },
        printer: printerOf(printer),
        menu:
          menu === null
            ? null
            : {
                name: menu.name,
                items: entries.length,
                notAvailable: entries.filter(({ available }) => !available)
                  .length,
              },
        openOrders: openOrders.map((order) => ({
          orderId: order.orderId,
          code: order.code,
          channel: order.channel,
          stage: order.stage,
          placedAt: isoTime(Date.parse(order.placedAt)),
          promisedAt:
            order.expectedBy === null
              ? null
              : isoTime(Date.parse(order.expectedBy)),
          gift: order.gift !== null,
          lines: order.lines.map(
            ({ quantity, title, modifiers }) =>
              `${quantity} × ${[title, ...modifiers].join(", ")}`,
          ),
        })),
        more: false,
        unfinishedSales,
      },
    };
  },
});

type UnfinishedSales = {
  sales: {
    checkoutId: string;
    state: Unfinished;
    openedAt: string;
    totalMinor: number | null;
    currency: string | null;
    lines: number | null;
  }[];
  more: boolean;
};

/**
 * The sales that somebody rang up at this counter and did not finish. Commerce
 * lists no sale that is not an order yet, so the read takes the sales from the
 * activity of the Organisation: each `counter_sale.open` of the last hours,
 * without the sales that took their cash. It then asks Commerce for the state
 * of the newest of them. Null: Commerce did not answer for a sale.
 */
async function readUnfinishedSales(
  context: ReadContext<Env>,
  deps: CounterRegisterDeps,
  pantryLocationId: string,
): Promise<UnfinishedSales | null> {
  const lines = {
    db: context.scope.database,
    organisationId: context.scope.organisationId,
    readerKey: personReaderKey(context.member.personId),
    role: context.member.role,
    caseId: null,
    subject: { type: "counter_sale", id: null },
    since: context.now - SALES_SINCE_MS,
    limit: SALES_OPENED,
  } as const;
  const [opened, paid] = await Promise.all([
    listActivity({ ...lines, operation: "counter_sale.open" }),
    listActivity({ ...lines, operation: "counter_sale.cash", status: "done" }),
  ]);
  const finished = new Set(paid.map(({ subject }) => subject?.id));
  const rungUp = new Map<string, number>();
  for (const { subject, startedAt } of opened) {
    const id = subject?.id ?? null;
    if (id !== null && !finished.has(id) && !rungUp.has(id))
      rungUp.set(id, startedAt);
  }
  const newest = [...rungUp].slice(0, SALES_CHECKED);
  const read = await Promise.all(
    newest.map(async ([checkoutId, openedAt]) => ({
      openedAt,
      sale: await readCounterSaleView(deps, checkoutId),
    })),
  );
  const sales: UnfinishedSales["sales"] = [];
  for (const { openedAt, sale } of read) {
    if (!sale.ok) {
      // A card that waits has a line and no sale yet.
      if (sale.failure.kind === "error" && sale.failure.status === 404)
        continue;
      return null;
    }
    const { checkoutId, state, quote } = sale.value;
    const unfinished = UNFINISHED.find((each) => each === state);
    if (
      unfinished === undefined ||
      sale.value.pantryLocationId !== pantryLocationId
    )
      continue;
    sales.push({
      checkoutId,
      state: unfinished,
      openedAt: isoTime(openedAt),
      totalMinor: quote?.amount.amountMinor ?? null,
      currency: quote?.amount.currency ?? null,
      lines: quote?.lineCount ?? null,
    });
  }
  return {
    sales,
    more: rungUp.size > newest.length || opened.length === SALES_OPENED,
  };
}

export const saleReceiptRead = defineRead({
  id: "sale_receipt.read",
  title: { en: "Receipt of a counter sale", ja: "店頭販売のレシート" },
  description:
    "Read the receipt of one sale at the counter: what it says, and if it printed. Give the checkoutId of the sale: counter_sale_read finds it from the pickup code of the receipt. receipt null means that the sale is not complete, so it has no receipt. tasks lists each print of the receipt and each opening of the drawer with its state; printer null means that the browser prints. Amounts are in minor units.",
  words: {
    en: "did the receipt print, reprint, receipt of the last customer, receipt printer error, invoice number on the receipt, change given, drawer did not open",
    ja: "レシートは印刷されましたか、レシートの再発行、領収書、プリンターのエラー、登録番号、インボイス、お釣り、ドロワーが開かない",
  },
  role: "operator",
  readers: "asker",
  input: Type.Object(
    { checkoutId: RECORD_ID },
    { additionalProperties: false },
  ),
  subject: ({ checkoutId }) => ({ type: "counter_sale", id: checkoutId }),
  view: Type.Object({
    checkoutId: RECORD_ID,
    locationId: RECORD_ID,
    saleState: CODE_WORD,
    receipt: orNull(
      Type.Object({
        shopName: writtenText("member", 160),
        issuedAt: ISO_TIME,
        orderId: RECORD_ID,
        pickupCode: orNull(CODE_WORD),
        currency: CODE_WORD,
        totalMinor: Type.Integer(),
        taxIncluded: Type.Boolean(),
        invoiceRegistrationNumber: REGISTRATION_NUMBER,
        paidWith: oneOf(["cash", "card", "felica", "qr_code", "other"]),
        cashReceivedMinor: orNull(Type.Integer()),
        changeMinor: orNull(Type.Integer()),
        ...boundedList(
          "lines",
          Type.Object({
            title: writtenText("member", 200),
            quantity: Type.Number(),
            totalMinor: Type.Integer(),
            taxMinor: Type.Integer(),
          }),
          LINES,
        ),
      }),
    ),
    printer: PRINTER,
    ...boundedList(
      "tasks",
      Type.Object({
        task: oneOf(["receipt_print", "cash_drawer_kick"]),
        state: CODE_WORD,
        askedAt: orNull(ISO_TIME),
        answeredAt: orNull(ISO_TIME),
      }),
      20,
    ),
  }),
  run: async (context: ReadContext<Env>, { checkoutId }) => {
    const deps = await counterDeps(context);
    if (deps === null) return { kind: "unavailable" };
    const sale = await readCounterSaleView(deps, checkoutId);
    if (!sale.ok) return refused(sale.failure);
    const [content, printing] = await Promise.all([
      sale.value.orderId === null ? null : readReceiptContent(deps, sale.value),
      readSalePrinting(deps, sale.value),
    ]);
    if (content?.ok === false) return refused(content.failure);
    const receipt = content?.value ?? null;
    const cash = receipt?.tender.kind === "cash" ? receipt.tender : null;
    return {
      kind: "found",
      view: {
        checkoutId,
        locationId: sale.value.pantryLocationId,
        saleState: sale.value.state,
        receipt:
          receipt === null
            ? null
            : {
                shopName: receipt.shopName,
                issuedAt: isoTime(Date.parse(receipt.issuedAt)),
                orderId: receipt.orderId,
                pickupCode: receipt.pickupCode,
                currency: receipt.currency,
                totalMinor: receipt.totalMinor,
                taxIncluded: receipt.taxIncluded,
                invoiceRegistrationNumber: receipt.invoiceRegistrationNumber,
                paidWith:
                  receipt.tender.kind === "cash"
                    ? ("cash" as const)
                    : (receipt.tender.method ?? ("other" as const)),
                cashReceivedMinor: cash?.receivedMinor ?? null,
                changeMinor: cash?.changeMinor ?? null,
                lines: receipt.lines.map(
                  ({ title, quantity, lineTotalMinor, taxMinor }) => ({
                    title,
                    quantity,
                    totalMinor: lineTotalMinor,
                    taxMinor,
                  }),
                ),
                more: false,
              },
        printer: printerOf(printing.printer),
        tasks: printing.jobs.map(({ task, state, createdAt, updatedAt }) => ({
          task,
          state,
          askedAt: isoTimeOrNull(createdAt),
          answeredAt: state === "sent" ? null : isoTimeOrNull(updatedAt),
        })),
        more: false,
      },
    };
  },
});

async function counterDeps(
  context: ReadContext<Env>,
): Promise<CounterRegisterDeps | null> {
  const merchant = await openMemberMerchant(context.env, readerOf(context));
  return merchant.ok
    ? {
        env: context.env,
        scope: context.scope,
        organisationId: context.scope.organisationId,
        merchantId: merchant.value.merchantId,
        client: merchant.value.client,
      }
    : null;
}

function refused(failure: CounterRegisterFailure) {
  return {
    kind:
      failure.kind === "error" && failure.status === 404
        ? "missing"
        : "unavailable",
  } as const;
}

function printerOf(
  printer: Awaited<ReturnType<typeof readCounterPrinter>>,
): Readonly<{ name: string; drawer: boolean; connected: boolean }> | null {
  return printer === null
    ? null
    : {
        name: printer.name,
        drawer: printer.drawer,
        connected: printer.connected,
      };
}

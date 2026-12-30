import type {
  CounterPrinterJob,
  CounterReceiptPrinter,
  CounterReceiptSettings,
  CounterSaleReceipt,
  PrinterTask,
} from "@kiji-kinetics/control-api";

import { orderLineSummary } from "@kiji-kinetics/area-commerce-contract/server/order-lines";
import { locationHasActiveReceiptPrinter } from "@kiji-kinetics/area-devices-contract/server/receipt-printers";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  renderCounterReceipt,
  type CounterReceiptLine,
} from "./counter-receipt";
import {
  counterLocationFleet,
  executeCounterSaleAfterSale,
  readCounterSaleView,
  recordCounterSaleCash,
  type CounterSaleAfterSaleAction,
} from "./counter-register";
import type {
  CounterRegisterDeps,
  CounterRegisterResult,
  CounterSaleView,
} from "@kiji-kinetics/area-cafe-contract/server/counter-sale";

/**
 * The receipt printer and the cash drawer of a café counter (Plan 90 Phase
 * 5, decision D8). The counter location's DeviceFleetActor holds the task and
 * the printer's gateway answers it. A print or drawer error never changes the
 * sale: the sale is recorded first, and the error comes back beside it.
 *
 * The drawer opens on a cash sale and on a manual cash refund, one time for
 * each: its request id comes from the sale, so a repeated request opens
 * nothing. The agent has no tool for the drawer or for a print (D9).
 *
 * A shop with no receipt printer pays nothing for this: one D1 read finds no
 * printer, and no Durable Object starts.
 */

type OrderRecord = Extract<
  Awaited<ReturnType<CounterRegisterDeps["client"]["readOrderRecord"]>>,
  Readonly<{ ok: true }>
>["value"];
type OrderLine = OrderRecord["order"]["lineItems"][number];

const DEFAULT_TIME_ZONE = "Asia/Tokyo";

type CounterSaleWithDrawer = Readonly<{
  counterSale: CounterSaleView;
  /** Null when the sale did not move cash, so the drawer stays shut. */
  drawer: CounterPrinterJob | null;
}>;

/** Records a cash sale, then opens the drawer of the counter's printer. */
export async function recordCounterCashAndOpenDrawer(
  deps: CounterRegisterDeps,
  input: Parameters<typeof recordCounterSaleCash>[1],
): Promise<CounterRegisterResult<CounterSaleWithDrawer>> {
  const settled = await recordCounterSaleCash(deps, input);
  if (!settled.ok) return settled;
  const drawer =
    settled.value.state === "complete"
      ? await openCashSaleDrawer(deps, settled.value)
      : null;
  return { ok: true, value: { counterSale: settled.value, drawer } };
}

/**
 * Opens the drawer for a sale that is paid in cash. The request id comes
 * from the sale: a second call reads the first task, and opens nothing.
 */
export function openCashSaleDrawer(
  deps: CounterRegisterDeps,
  sale: Pick<CounterSaleView, "checkoutId" | "pantryLocationId">,
): Promise<CounterPrinterJob> {
  return runPrinterTask(deps, {
    locationId: sale.pantryLocationId,
    checkoutId: sale.checkoutId,
    task: "cash_drawer_kick",
    requestId: `drawer_sale_${sale.checkoutId}`,
    receipt: null,
  });
}

/**
 * Runs one after-sale action. A manual cash refund that completed opens the
 * drawer, so the person can hand the cash back.
 */
export async function runCounterAfterSaleWithDrawer(
  deps: CounterRegisterDeps,
  input: Readonly<{
    checkoutId: string;
    action: CounterSaleAfterSaleAction;
    idempotencyKey: string;
    reason?: string;
  }>,
): Promise<CounterRegisterResult<CounterSaleWithDrawer>> {
  const done = await executeCounterSaleAfterSale(deps, input);
  if (!done.ok) return done;
  const drawer =
    input.action === "manual_cash_refund" &&
    done.value.afterSale?.refundState === "completed"
      ? await runPrinterTask(deps, {
          locationId: done.value.pantryLocationId,
          checkoutId: input.checkoutId,
          task: "cash_drawer_kick",
          requestId: `drawer_refund_${input.checkoutId}`,
          receipt: null,
        })
      : null;
  return { ok: true, value: { counterSale: done.value, drawer } };
}

/** Prints the receipt of one completed sale on the counter's printer. */
export async function printCounterSaleReceipt(
  deps: CounterRegisterDeps,
  input: Readonly<{
    checkoutId: string;
    requestId: string;
    timeZone: string | null;
    copy: "original" | "reprint";
  }>,
): Promise<CounterRegisterResult<CounterPrinterJob>> {
  const sale = await readCounterSaleView(deps, input.checkoutId);
  if (!sale.ok) return sale;
  const content = await readReceiptContent(deps, sale.value);
  if (!content.ok) return content;
  const job = await runPrinterTask(deps, {
    locationId: sale.value.pantryLocationId,
    checkoutId: input.checkoutId,
    task: "receipt_print",
    requestId: input.requestId,
    receipt: renderCounterReceipt({
      ...content.value,
      timeZone: input.timeZone ?? DEFAULT_TIME_ZONE,
      copy: input.copy,
    }),
  });
  return { ok: true, value: job };
}

type ReceiptContent = Omit<
  Parameters<typeof renderCounterReceipt>[0],
  "timeZone" | "copy"
>;

/**
 * What the receipt of one completed sale says. A print renders it, and the
 * agent reads it.
 */
export async function readReceiptContent(
  deps: CounterRegisterDeps,
  sale: CounterSaleView,
): Promise<CounterRegisterResult<ReceiptContent>> {
  if (sale.orderId === null) return failure("counter_sale_not_complete", 409);
  const [record, configuration, settings] = await Promise.all([
    deps.client.readOrderRecord(deps.merchantId, sale.orderId),
    deps.client.readPointOfSaleConfiguration(
      deps.merchantId,
      sale.pantryLocationId,
    ),
    readCounterReceiptSettings(
      deps.scope.database,
      deps.organisationId,
      sale.pantryLocationId,
    ),
  ]);
  if (!record.ok)
    return { ok: false, failure: { kind: "commerce", error: record.error } };
  if (!configuration.ok)
    return {
      ok: false,
      failure: { kind: "commerce", error: configuration.error },
    };
  const order = record.value.order;
  const cash = sale.manualTender ?? null;
  return {
    ok: true,
    value: {
      shopName: configuration.value.presentationPolicy.merchantDisplayName,
      locale: configuration.value.presentationPolicy.locale,
      issuedAt: order.occurredAt,
      pickupCode: sale.pickupCode ?? null,
      orderId: order.id,
      currency: order.totals.total.currency,
      lines: order.lineItems.map(receiptLine),
      totalMinor: order.totals.total.amountMinor,
      taxIncluded: order.totals.taxIncluded === true,
      configuredRateBasisPoints:
        configuration.value.tax.kind === "percentage"
          ? configuration.value.tax.basisPoints
          : null,
      invoiceRegistrationNumber: settings.invoiceRegistrationNumber,
      tender:
        cash !== null && cash.cashReceivedMinor !== null
          ? {
              kind: "cash",
              receivedMinor: cash.cashReceivedMinor,
              changeMinor: cash.changeDueMinor ?? 0,
            }
          : {
              kind: "electronic",
              method: sale.paymentMethod ?? null,
              brand: sale.tenderBrand ?? null,
            },
    },
  };
}

/** The counter's printer and the print and drawer tasks of one sale. */
export async function readCounterSaleReceipt(
  deps: CounterRegisterDeps,
  checkoutId: string,
): Promise<CounterRegisterResult<CounterSaleReceipt>> {
  const sale = await readCounterSaleView(deps, checkoutId);
  return sale.ok
    ? { ok: true, value: await readSalePrinting(deps, sale.value) }
    : sale;
}

/** The same for a sale that the caller has read. */
export async function readSalePrinting(
  deps: CounterRegisterDeps,
  sale: Pick<CounterSaleView, "checkoutId" | "pantryLocationId">,
): Promise<CounterSaleReceipt> {
  const fleet = await printerFleet(deps, sale.pantryLocationId);
  if (fleet === null) return { ok: true, printer: null, jobs: [] };
  const [printer, jobs] = await Promise.all([
    fleet.counterPrinter(),
    fleet.printerJobs(sale.checkoutId),
  ]);
  return { ok: true, printer, jobs: [...jobs] };
}

/** The receipt printer of one counter; null when none stands there. */
export async function readCounterPrinter(
  deps: CounterRegisterDeps,
  locationId: string,
): Promise<CounterReceiptPrinter | null> {
  return (
    (await (await printerFleet(deps, locationId))?.counterPrinter()) ?? null
  );
}

export async function readCounterReceiptSettings(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  pantryLocationId: string,
): Promise<CounterReceiptSettings> {
  const row = await db
    .prepare(
      `SELECT invoice_registration_number FROM cafe_counter_receipt_setting
        WHERE organisation_id = ? AND pantry_location_id = ?`,
    )
    .bind(organisationId, pantryLocationId)
    .first<{ invoice_registration_number: string | null }>();
  return {
    pantryLocationId,
    invoiceRegistrationNumber: row?.invoice_registration_number ?? null,
  };
}

/** Saves the receipt settings of one counter. An unchanged value writes nothing. */
export async function writeCounterReceiptSettings(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    settings: CounterReceiptSettings;
    userId: string;
    now: number;
  }>,
): Promise<CounterReceiptSettings> {
  const current = await readCounterReceiptSettings(
    db,
    input.organisationId,
    input.settings.pantryLocationId,
  );
  if (
    current.invoiceRegistrationNumber ===
    input.settings.invoiceRegistrationNumber
  )
    return current;
  await db
    .prepare(
      `INSERT INTO cafe_counter_receipt_setting (
         organisation_id, pantry_location_id, invoice_registration_number,
         updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, pantry_location_id) DO UPDATE SET
         invoice_registration_number = excluded.invoice_registration_number,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
    .bind(
      input.organisationId,
      input.settings.pantryLocationId,
      input.settings.invoiceRegistrationNumber,
      input.userId,
      input.now,
    )
    .run();
  return input.settings;
}

async function runPrinterTask(
  deps: CounterRegisterDeps,
  input: Readonly<{
    locationId: string;
    checkoutId: string;
    task: PrinterTask;
    requestId: string;
    receipt: Parameters<
      NonNullable<ReturnType<typeof counterLocationFleet>>["runPrinterTask"]
    >[0]["receipt"];
  }>,
): Promise<CounterPrinterJob> {
  const unsent = (
    state: "no_printer" | "result_unknown",
  ): CounterPrinterJob => ({
    requestId: input.requestId,
    task: input.task,
    state,
    replayed: false,
    createdAt: null,
    updatedAt: null,
  });
  const fleet = await printerFleet(deps, input.locationId);
  if (fleet === null) return unsent("no_printer");
  try {
    return await fleet.runPrinterTask({
      task: input.task,
      requestId: input.requestId,
      checkoutId: input.checkoutId,
      receipt: input.receipt,
    });
  } catch {
    // The task's fate is unknown, and the sale is already recorded.
    return unsent("result_unknown");
  }
}

/**
 * The DeviceFleetActor of a location where an active receipt printer stands
 * on an active gateway; null when none does. The Devices contract reads its
 * records and writes nothing.
 */
async function printerFleet(deps: CounterRegisterDeps, locationId: string) {
  return (await locationHasActiveReceiptPrinter(
    deps.scope.database,
    deps.organisationId,
    locationId,
  ))
    ? counterLocationFleet(deps, locationId)
    : null;
}

function receiptLine(line: OrderLine): CounterReceiptLine {
  const { title, quantity, choices } = orderLineSummary(line);
  return {
    title,
    quantity,
    modifiers: choices,
    lineTotalMinor: line.lineTotal.amountMinor,
    taxMinor: line.tax.amountMinor,
  };
}

function failure(code: string, status: number): CounterRegisterResult<never> {
  return { ok: false, failure: { kind: "error", code, status } };
}

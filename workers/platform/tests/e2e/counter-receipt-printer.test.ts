import { expect, it } from "vitest";
import {
  counterPrinterJobMessage,
  parseCounterReceiptPrintResponse,
  parseCounterSaleReceipt,
  type CounterPrinterJob,
} from "@kiji-kinetics/control-api";
import { parseEnvelope as parseCounterSaleEnvelope } from "@kiji-kinetics/control-api/portal/counter-sale";
import { isRecord } from "@kiji-kinetics/std";

import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  OAT_MILK_MOD,
  counterStep,
  menuLine,
  newCheckoutId,
  openSale,
  saleOf,
  setupRegisterShop,
  takeCash,
} from "./counter-register-support";
import {
  COUNTER_PRINTER,
  GatewayRelay,
  openCounterPrinter,
  PRINTER,
  PRINTER_NAME,
} from "./counter-printer-support";
import {
  connectGateway,
  helloAndWait,
  readDeviceList,
  requireKitchenDevice,
  send,
} from "./device-fleet-support";
import { shopGatewayAdapter } from "./gateway-relay-support";

/**
 * Plan 90 Phase 5: the receipt printer and the cash drawer of a café counter.
 * The socket of this journey only carries messages. Each print or drawer
 * task goes to the real gateway program (`shop-gateway answer`, through
 * `tests/shop-gateway-adapters.ts`), whose journal and simulated printer
 * decide what prints. The printer's plain-text rendering stays in
 * output/e2e/shop-gateway/receipt-printer/printer/printer-1.txt.
 */

const HOME = "receipt-printer";
const REGISTRATION = "T1234567890123";
const RECEIPT_END = "- - - - cut - - - -";
const DRAWER_OPENED = "[ cash drawer opened ]";

it(
  "prints one receipt and opens the drawer once for a cash sale, survives a socket drop without a second print, shows paper out while the sale stays complete, and refuses a viewer",
  { timeout: 180_000 },
  receiptPrinterJourney,
);

async function receiptPrinterJourney(): Promise<void> {
  const { organisationId, locationId, base, owner, staff, viewer } =
    await setupRegisterShop("reg-print");
  await shopGatewayAdapter("reset", HOME);

  // 1. A gateway at this counter reports a receipt printer with a drawer, and
  //    the owner confirms it on the Devices page.
  const { relay, credential } = await openCounterPrinter(
    { organisationId, locationId, owner: owner.session },
    HOME,
  );

  // 2. The owner sets the Qualified Invoice registration number; an operator
  //    may not change it.
  const operatorSettings = await send(
    `${base}/commerce/counter-receipt-settings`,
    staff.session,
    "PUT",
    { pantryLocationId: locationId, invoiceRegistrationNumber: REGISTRATION },
  );
  expect(operatorSettings.status).toBe(404);
  const ownerSettings = await send(
    `${base}/commerce/counter-receipt-settings`,
    owner.session,
    "PUT",
    { pantryLocationId: locationId, invoiceRegistrationNumber: REGISTRATION },
  );
  expect(ownerSettings.status, JSON.stringify(ownerSettings.body)).toBe(200);

  // 3. A cash sale with ¥2,000 completes and opens the drawer one time.
  const checkoutId = newCheckoutId();
  const opened = await openSale(staff.session, organisationId, {
    pantryLocationId: locationId,
    checkoutId,
    tenderMode: "cash",
    lines: [
      menuLine(COOKIE_ENTRY, [], 2),
      menuLine(DRINK_ENTRY, [OAT_MILK_MOD], 1),
    ],
  });
  expect(opened.status, JSON.stringify(opened.body)).toBe(200);
  const quote = saleOf(opened.body).quote!;
  const cashInput = {
    checkoutId,
    cashReceivedMinor: 2_000,
    quoteDigest: quote.quoteDigest,
  };
  const cash = await counterStep(
    staff.session,
    organisationId,
    "counter_sale.cash",
    cashInput,
    `cash_${checkoutId}`,
  );
  expect(cash.status, JSON.stringify(cash.body)).toBe(200);
  const sale = saleOf(cash.body);
  expect(sale.state).toBe("complete");
  expect(drawerOf(cash.body)).toMatchObject({
    task: "cash_drawer_kick",
    state: "done",
  });
  // The same press a second time answers the same sale and opens nothing.
  const cashAgain = await counterStep(
    staff.session,
    organisationId,
    "counter_sale.cash",
    cashInput,
    `cash_${checkoutId}`,
  );
  expect(saleOf(cashAgain.body).orderId).toBe(sale.orderId);
  // Another press of the same sale, as from a second till, opens nothing too.
  const cashOtherPress = await takeCash(
    staff.session,
    organisationId,
    { checkoutId, quote },
    2_000,
  );
  expect(saleOf(cashOtherPress.body).orderId).toBe(sale.orderId);
  expect(count(await printed(), DRAWER_OPENED)).toBe(1);

  // 4. A viewer may not read the printer or print.
  const viewerRead = await send(
    `${base}/commerce/counter-sales/${checkoutId}/receipt`,
    viewer.session,
    "GET",
  );
  expect(viewerRead.status).toBe(404);
  expect(viewerRead.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const viewerPrint = await print(organisationId, checkoutId, viewer.session);
  expect(viewerPrint.status).toBe(404);
  expect(count(await printed(), RECEIPT_END)).toBe(0);

  // 5. The operator prints the receipt: one receipt, with the sale's figures.
  const first = await print(organisationId, checkoutId, staff.session);
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(jobOf(first.body)).toMatchObject({ state: "done", replayed: false });
  const receipt = await printed();
  expect(count(receipt, RECEIPT_END)).toBe(1);
  const total = quote.amount.amountMinor;
  for (const expected of [
    "Kiji Patisserie",
    `登録番号 ${REGISTRATION}`,
    spaced(sale.pickupCode!),
    "Taro Cookie x2",
    "Oat",
    "合計",
    "10%対象",
    "内消費税",
  ])
    expect(receipt, expected).toContain(expected);
  expect(receipt).toMatch(new RegExp(`合計 +${yen(total)}`, "u"));
  expect(receipt).toMatch(new RegExp(`お預かり +${yen(2_000)}`, "u"));
  expect(receipt).toMatch(new RegExp(`お釣り +${yen(2_000 - total)}`, "u"));

  // 6. The socket drops after the printer printed and before the answer
  //    came back. The task stays open, and the gateway's next hello settles
  //    it from the gateway's journal with no second print.
  relay.dropAfterNextPrint = true;
  const dropped = await print(
    organisationId,
    checkoutId,
    staff.session,
    "reprint",
  );
  expect(dropped.status, JSON.stringify(dropped.body)).toBe(200);
  const droppedJob = jobOf(dropped.body);
  expect(droppedJob.state).toBe("sent");
  expect(count(await printed(), RECEIPT_END)).toBe(2);
  const reconnected = new GatewayRelay(await connectGateway(credential), HOME);
  await helloAndWait(reconnected.gateway, [COUNTER_PRINTER]);
  await expect
    .poll(async () => (await saleReceipt(base, checkoutId, staff.session)).jobs)
    .toContainEqual(
      expect.objectContaining({
        requestId: droppedJob.requestId,
        state: "done",
        replayed: true,
      }),
    );
  expect(count(await printed(), RECEIPT_END)).toBe(2);

  // 7. A printer with no paper prints nothing. The Register says why, the
  //    Devices page shows the fault, and the sale stays complete.
  reconnected.status = "paper_out";
  const empty = await print(
    organisationId,
    checkoutId,
    staff.session,
    "reprint",
  );
  expect(empty.status, JSON.stringify(empty.body)).toBe(200);
  const emptyJob = jobOf(empty.body);
  expect(emptyJob.state).toBe("paper_out");
  expect(counterPrinterJobMessage(emptyJob)).toBe(
    "The printer has no paper. Put in a new roll, then print again.",
  );
  await expect
    .poll(async () =>
      requireKitchenDevice(
        await readDeviceList(organisationId, owner.session),
        PRINTER_NAME,
      ),
    )
    .toMatchObject({ health: "fault", faultCode: "PAPER_OUT" });
  const afterPaperOut = parseCounterSaleEnvelope(
    (
      await send(
        `${base}/commerce/counter-sales/${checkoutId}`,
        staff.session,
        "GET",
      )
    ).body,
  );
  expect(afterPaperOut).toMatchObject({
    state: "complete",
    orderId: sale.orderId,
  });
  expect(count(await printed(), RECEIPT_END)).toBe(2);

  // 8. The paper is back. A print works again and the Devices page clears.
  reconnected.status = "ready";
  const refilled = await print(
    organisationId,
    checkoutId,
    staff.session,
    "reprint",
  );
  expect(jobOf(refilled.body)).toMatchObject({ state: "done" });
  await expect
    .poll(async () =>
      requireKitchenDevice(
        await readDeviceList(organisationId, owner.session),
        PRINTER_NAME,
      ),
    )
    .toMatchObject({ health: "ok", faultCode: null });

  const final = await printed();
  expect(count(final, RECEIPT_END)).toBe(3);
  expect(count(final, DRAWER_OPENED)).toBe(1);
  expect(count(final, "[ 再発行 ]")).toBe(2);
  console.log(
    "COUNTER_RECEIPT_PRINTER_EVIDENCE",
    JSON.stringify({ textFile: final.length > 0 ? artifactFile : null }),
  );
  console.log(final);
  await reconnected.gateway.close();
}

let artifactFile = "";

async function printed(): Promise<string> {
  const answer = await shopGatewayAdapter("printed", HOME, {
    sourceKey: PRINTER,
  });
  artifactFile = String(answer.textFile);
  return String(answer.text);
}

/** Print receipt on the Register: the operation `counter_receipt.print`. */
function print(
  organisationId: string,
  checkoutId: string,
  session: IssuedControlSession,
  copy: "original" | "reprint" = "original",
) {
  return counterStep(session, organisationId, "counter_receipt.print", {
    checkoutId,
    copy,
    timeZone: "Asia/Tokyo",
  });
}

async function saleReceipt(
  base: string,
  checkoutId: string,
  session: IssuedControlSession,
) {
  const read = await send(
    `${base}/commerce/counter-sales/${checkoutId}/receipt`,
    session,
    "GET",
  );
  const receipt = parseCounterSaleReceipt(read.body);
  if (receipt === null) throw new Error(JSON.stringify(read.body));
  return receipt;
}

/** The outcome of a counter step: the facts that the Register reads. */
function outcomeOf(body: unknown): Readonly<Record<string, unknown>> {
  if (!isRecord(body) || !isRecord(body.outcome))
    throw new Error(JSON.stringify(body));
  return body.outcome;
}

function jobOf(body: unknown): CounterPrinterJob {
  const parsed = parseCounterReceiptPrintResponse({
    ok: true,
    ...outcomeOf(body),
  });
  if (parsed === null) throw new Error(JSON.stringify(body));
  return parsed.job;
}

function drawerOf(body: unknown): unknown {
  return outcomeOf(body).drawer;
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

function yen(minor: number): string {
  return `¥${minor.toLocaleString("en-US")}`;
}

/** The text rendering shows a double-size letter with a space after it. */
function spaced(text: string): string {
  return [...text]
    .map((letter) => `${letter} `)
    .join("")
    .trimEnd();
}

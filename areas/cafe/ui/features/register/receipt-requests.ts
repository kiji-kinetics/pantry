import {
  parseCounterReceiptPrintResponse,
  parseCounterSaleReceipt,
  type CounterPrinterJob,
  type CounterSaleReceipt,
} from "@kiji-kinetics/control-api";
import { counterRequestKey } from "@kiji-kinetics/control-api/portal/counter-sale";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/** The receipt control's calls to the Platform. */

export async function readSaleReceipt(
  organisationId: string,
  checkoutId: string,
): Promise<CounterSaleReceipt> {
  const read = parseCounterSaleReceipt(
    await controlRead(`${salePath(organisationId, checkoutId)}/receipt`),
  );
  if (read === null) throw new Error("The receipt printer could not be read.");
  return read;
}

/** Prints on the bound printer, through the operation `counter_receipt.print`. */
export async function printOnPrinter(
  organisationId: string,
  checkoutId: string,
  copy: "original" | "reprint",
): Promise<CounterPrinterJob> {
  const outcome = await requestOperation(
    organisationId,
    "counter_receipt.print",
    {
      checkoutId,
      copy,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    // Each press is one print. A retry of the same press prints nothing more.
    await counterRequestKey("receipt", checkoutId, crypto.randomUUID()),
  );
  const printed = parseCounterReceiptPrintResponse({ ok: true, ...outcome });
  if (printed === null) throw new Error("The print answer could not be read.");
  return printed.job;
}

function salePath(organisationId: string, checkoutId: string): string {
  return controlPath(
    organisationId,
    `commerce/counter-sales/${encodeURIComponent(checkoutId)}`,
  );
}

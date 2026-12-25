// The Portal chat agent's read of the Supplier Directory (Plan 81). The
// changes of the directory are operations (`../../operations/suppliers.ts`).
import { normalizeInvoiceRegistrationNumber } from "@kiji-kinetics/control-api";
import type {
  KitchenToolContext,
  SupplierToolRead,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { CommerceReadRequestError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import { SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID } from "@kiji-kinetics/commerce-client";
import {
  listEntryDecimal,
  listEntryText,
} from "../../purchasing/purchasing-lists";

/** The Suppliers page shows this many, and so does the agent's read. */
const SUPPLIER_READ_LIMIT = 100;

export async function readSuppliersForEmbeddedHarness(
  context: KitchenToolContext,
): Promise<SupplierToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await context.commerce.prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "supplier_directory",
    "supplier",
  );
  const query = context.commerce.supplierDirectoryQuery(SUPPLIER_READ_LIMIT);
  if (!query.ok) {
    throw new Error("supplier query invalid");
  }
  const read = await context.commerce.readNamedCommerceQuery({
    organisationId: String(execution.scope.organisationId),
    merchantId: work.prepared.merchantId,
    grants: work.prepared.grants,
    requestAuthority: lease.requestAuthority,
    causationId: String(lease.turn.turnId),
    query: query.value,
    allowedSensitivity: "internal",
    reader: work.prepared.reader,
    now: work.prepared.now,
  });
  if (!read.ok) {
    context.commerce.requestableReportRead(
      "supplier_directory",
      new CommerceReadRequestError(read.error),
    );
  }
  const names = new Map<string, string>();
  for (const entity of read.value.entities) {
    names.set(String(entity.reference.entityId), entity.displayName);
  }
  const value: SupplierToolRead = {
    suppliers: read.value.listEntries.map((entry) => {
      const supplierId = String(entry.entityRef.entityId);
      const text = listEntryText.bind(null, entry.attributeValues);
      const days = entry.attributeValues.find(
        (attribute) => attribute.attributeId === "lead_time_days",
      )?.value;
      const invoiceRegistrationNumber = normalizeInvoiceRegistrationNumber(
        text(SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID),
      );
      return {
        supplierId,
        name: names.get(supplierId) ?? supplierId,
        leadTimeDays: days?.kind === "integer" ? Number(days.value) : null,
        contactName: text("contact_name"),
        email: text("email"),
        phone: text("phone"),
        minimumOrderQuantity: listEntryDecimal(
          entry.attributeValues,
          "minimum_order_quantity",
        ),
        minimumOrderUnit: text("minimum_order_unit"),
        purchasingNotes: text("purchasing_notes"),
        invoiceRegistrationNumber: invoiceRegistrationNumber.ok
          ? invoiceRegistrationNumber.value
          : null,
      };
    }),
    more: read.value.nextCursor !== null,
  };
  await context.commerce.admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    Number(read.value.merchantRevision),
    "supplier",
  );
  return value;
}

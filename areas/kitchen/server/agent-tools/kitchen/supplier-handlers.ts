// The Portal chat agent's supplier tools (Plan 81): the read of the Supplier
// Directory, a new supplier, and a supplier's T-number (Plan 110 phase 3).
// Each change runs the function of the person's route, with the person's
// checks and receipts.
import {
  normalizeInvoiceRegistrationNumber,
  supplierIdFromName,
} from "@kiji-kinetics/control-api";
import { StaffPageRequestError } from "@kiji-kinetics/agent-tools/errors";
import type {
  KitchenToolContext,
  SupplierCreateRequest,
  SupplierInvoiceRegistrationRequest,
  SupplierToolRead,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { admittedSessionOperation } from "@kiji-kinetics/agent/actors/session-execution-admission";
import { createCommerceEntityPlaneClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { CommerceReadRequestError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import { SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID } from "@kiji-kinetics/commerce-client";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  parseSupplierCreation,
  registerSupplier,
  type SupplierRegistrationError,
} from "../../purchasing/supplier-creation";
import {
  INVOICE_REGISTRATION_NUMBER_DETAIL,
  setSupplierInvoiceRegistration,
  supplierInvoiceRegistrationRoute,
  SUPPLIER_INVOICE_REGISTRATION_OPERATION,
  type SupplierInvoiceRegistrationError,
} from "../../purchasing/supplier-invoice-registration";
import {
  listEntryDecimal,
  listEntryText,
} from "../../purchasing/purchasing-lists";

const SUPPLIER_DIRECTORY_SCOPE = "supplier-directory:shop";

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

export async function createSupplierForEmbeddedHarness(
  context: KitchenToolContext,
  request: SupplierCreateRequest,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { env, execution } = context;
  const supplierId =
    typeof request.displayName === "string"
      ? supplierIdFromName(request.displayName)
      : null;
  if (supplierId === null) {
    throw new StaffPageRequestError(
      "A supplier's name needs at least one Latin letter or digit, as on the Suppliers page. Nothing changed. Ask the person for a name that has one.",
    );
  }
  const parsed = parseSupplierCreation({ ...request, supplierId });
  if (!parsed.ok) {
    throw new StaffPageRequestError(
      `${parsed.error.detail ?? "The supplier fields are invalid"}. Nothing changed. Correct the fields, or ask the person.`,
    );
  }
  const write = await prepareSupplierWrite(context, "operator");
  return {
    kind: "staff_page",
    work: write.work,
    unavailable: "supplier information-flow authority unavailable",
    effect: {
      sink: write.sink,
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/suppliers`,
      operation: "commerce.supplier.create",
      body: parsed.value,
      operationId,
      result: () =>
        `The supplier ${parsed.value.displayName} is in the directory, with id ${supplierId}. Purchasing work opens for the items that it provides.`,
      run: async (key) => {
        const registered = await registerSupplier({
          client: write.client,
          db: execution.scope.database,
          queue: env.EVENT_Q,
          organisationId: execution.scope.organisationId,
          merchantId: write.work.context.merchantId,
          integrationAccountId: write.integrationAccountId,
          principalId: write.work.member.userId,
          idempotencyKey: key,
          supplier: parsed.value,
          now: Date.now(),
        });
        return registered.ok
          ? stepDone({ supplierId })
          : stepRefused(supplierRefusal(registered.error));
      },
      // Registration already refreshed the projection.
      settled: () => Promise.resolve(),
    },
    content: write.content,
  };
}

/** Sets or clears a supplier's T-number, as an admin does on the page. */
export async function setSupplierInvoiceRegistrationForEmbeddedHarness(
  context: KitchenToolContext,
  request: SupplierInvoiceRegistrationRequest,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { env, execution } = context;
  const number = normalizeInvoiceRegistrationNumber(
    request.invoiceRegistrationNumber,
  );
  if (!number.ok) {
    throw new StaffPageRequestError(
      `${INVOICE_REGISTRATION_NUMBER_DETAIL}. Nothing changed. Ask the person for the number on the supplier's invoice.`,
    );
  }
  const write = await prepareSupplierWrite(context, "admin");
  return {
    kind: "staff_page",
    work: write.work,
    unavailable: "supplier information-flow authority unavailable",
    effect: {
      sink: write.sink,
      route: supplierInvoiceRegistrationRoute(
        execution.scope.organisationId,
        request.supplierId,
      ),
      operation: SUPPLIER_INVOICE_REGISTRATION_OPERATION,
      body: { invoiceRegistrationNumber: number.value },
      operationId,
      result: () =>
        number.value === null
          ? `The supplier ${request.supplierId} has no invoice registration number now.`
          : `The supplier ${request.supplierId} has the invoice registration number ${number.value}.`,
      run: async (key) => {
        const saved = await setSupplierInvoiceRegistration({
          client: write.client,
          queue: env.EVENT_Q,
          organisationId: execution.scope.organisationId,
          merchantId: write.work.context.merchantId,
          integrationAccountId: write.integrationAccountId,
          principalId: write.work.member.userId,
          idempotencyKey: key,
          supplierId: request.supplierId,
          invoiceRegistrationNumber: number.value,
        });
        return saved.ok
          ? stepDone({
              supplierId: request.supplierId,
              invoiceRegistrationNumber: number.value,
            })
          : stepRefused(invoiceRegistrationRefusal(saved.error));
      },
      // The change already refreshed the projection.
      settled: () => Promise.resolve(),
    },
    content: write.content,
  };
}

/**
 * What a change of the directory needs: the person's work on the Suppliers
 * page at `role`, the sink of the change, and a client that names the person.
 */
async function prepareSupplierWrite(
  context: KitchenToolContext,
  role: "operator" | "admin",
) {
  const { env, execution, lease, assignment } = context;
  const work = await context.commerce.prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "supplier_directory",
    "supplier",
    role,
  );
  const client = createCommerceEntityPlaneClient(
    env,
    admittedSessionOperation(
      execution,
      lease,
      env.COMMERCE.fetch.bind(env.COMMERCE),
    ),
    {
      kind: "organisation",
      organisationId: String(execution.scope.organisationId),
      actor: String(work.member.personId),
    },
  );
  if (client === null) {
    throw new Error("supplier Commerce unavailable");
  }
  const integrationAccountId = parseIntegrationAccountId(
    work.prepared.integrationAccountId,
  );
  if (!integrationAccountId.ok) {
    throw new Error("supplier integration account invalid");
  }
  return {
    work,
    client,
    integrationAccountId: integrationAccountId.value,
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.commerceSupplierCreate,
      integrationAccountId: "platform",
      resourceScope: SUPPLIER_DIRECTORY_SCOPE,
      approvalSatisfied: false,
    },
    content: {
      member: work.member,
      edit: {
        draft: "Supplier",
        capabilityId: CAPABILITY_KEYS.commerceSupplierCreate,
        integrationAccountId: "platform",
        resourceScope: SUPPLIER_DIRECTORY_SCOPE,
      },
    },
  };
}

function supplierRefusal(error: SupplierRegistrationError): string {
  switch (error.code) {
    case "invalid":
    case "invoice_registration_number_invalid":
      return `${error.detail ?? "The supplier fields are invalid"}. Nothing changed. Correct the fields, or ask the person.`;
    case "purchasing_inactive":
      return PURCHASING_INACTIVE;
    case "command_rejected":
      return `The shop refused this supplier (${error.detail ?? "refused"}). A supplier with this name may exist, or an item may not. Call supplier_read and recipe_read, and tell the person what you see. Do not retry with the same details.`;
    case "unavailable":
    case "email_operational_contact_sync_failed":
    case "commerce_scope_mismatch":
    case "commerce_projection_refresh_unavailable":
      // The directory may hold the supplier. A repeat of this call finishes it.
      throw new Error(`supplier registration: ${error.code}`);
    default:
      return assertNever(error);
  }
}

function invoiceRegistrationRefusal(
  error: SupplierInvoiceRegistrationError,
): string {
  switch (error.code) {
    case "supplier_not_found":
      return "The directory has no supplier with this id. Nothing changed. Call supplier_read, and use a supplierId from it.";
    case "purchasing_inactive":
      return PURCHASING_INACTIVE;
    case "command_rejected":
      return `The shop refused this change (${error.detail}). Nothing changed. Call supplier_read, and tell the person what you see.`;
    case "commerce_unavailable":
    case "commerce_projection_refresh_unavailable":
      // A repeat of this call finishes the change.
      throw new Error(`supplier invoice registration: ${error.code}`);
    default:
      return assertNever(error);
  }
}

const PURCHASING_INACTIVE =
  "Purchasing is not on in this shop, so it has no supplier directory. An admin turns it on with Activate purchasing on the Suppliers page. Nothing changed. Tell the person.";

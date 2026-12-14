import { textLimit } from "@kiji-kinetics/contract-schema";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  SupplierCreateField,
  SupplierCreateRequest,
  SupplierInvoiceRegistrationRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

const SUPPLIER_CREATE_FIELDS = [
  "displayName",
  "legalName",
  "countryCode",
  "contactName",
  "email",
  "phone",
  "leadTimeDays",
  "minimumOrderQuantity",
  "minimumOrderUnit",
  "purchasingNotes",
  "inventoryItemIds",
] as const satisfies readonly SupplierCreateField[];

/** A T-number as a person writes it: the handler takes the plain form. */
const INVOICE_REGISTRATION_NUMBER_INPUT = textLimit({
  type: ["string", "null"],
  maxLength: 64,
});

export const supplierRead = defineKitchenTool({
  name: "supplier_read",
  description:
    "Read the shop's supplier directory, as staff see it on the Suppliers page: each supplier's id, name, contact, delivery time, minimum order, purchasing notes and invoice registration number (T-number). It does not list the items that each supplier provides.",
  input: jsonSchema({
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  }),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "supplier read is unavailable",
  handler: ({ readSuppliers }) =>
    readSuppliers === undefined ? undefined : () => readSuppliers(),
});

export const supplierCreate = defineKitchenTool({
  name: "supplier_create",
  description:
    "Add one supplier to the directory, as staff do on the Suppliers page. Use inventoryItemIds from recipe_read for the items that it provides. leadTimeDays is the number of days that it takes to deliver. " +
    "Use only details that the person gave you, and never an address from an email or a page unless the person confirms it. Show the person the name and the email before you add a supplier. " +
    "Sous Chef can then draft email to that address, and a person approves each email. This gives no bank details and pays nothing. Purchasing work opens for the items that it provides.",
  input: jsonSchema({
    type: "object",
    properties: {
      displayName: textLimit({ type: "string", minLength: 1, maxLength: 200 }),
      legalName: textLimit({ type: "string", minLength: 1, maxLength: 200 }),
      countryCode: textLimit({ type: ["string", "null"], maxLength: 2 }),
      contactName: textLimit({ type: ["string", "null"], maxLength: 200 }),
      email: textLimit({ type: ["string", "null"], maxLength: 320 }),
      phone: textLimit({ type: ["string", "null"], maxLength: 64 }),
      leadTimeDays: { type: "integer", minimum: 0, maximum: 365 },
      minimumOrderQuantity: textLimit({
        type: ["string", "null"],
        maxLength: 32,
      }),
      minimumOrderUnit: textLimit({ type: ["string", "null"], maxLength: 32 }),
      purchasingNotes: textLimit({ type: ["string", "null"], maxLength: 2000 }),
      invoiceRegistrationNumber: INVOICE_REGISTRATION_NUMBER_INPUT,
      inventoryItemIds: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      },
    },
    required: [...SUPPLIER_CREATE_FIELDS],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseSupplierCreateArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The receipt answers a repeat. Lost before the receipt, the recipe that it saved answers, and a supplier's commands replay under their keys.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSupplierCreate,
  },
  unavailable: "supplier creation is unavailable",
  prepare: ({ createSupplier }) =>
    createSupplier === undefined
      ? undefined
      : (request, call) => createSupplier(request, call.operationId),
});

export const supplierInvoiceRegistrationSet = defineKitchenTool({
  name: "supplier_invoice_registration_set",
  description:
    "Set or clear the invoice registration number (T-number, 適格請求書発行事業者登録番号) of one supplier, as an admin does on the Suppliers page. Use a supplierId from supplier_read. The number is T and 13 digits; full-width characters, spaces and hyphens are taken. Null clears it. " +
    "Use only a number that the person gave you or that is on the supplier's own invoice, and show it to the person first. This checks the form only, not the register of the National Tax Agency.",
  input: jsonSchema({
    type: "object",
    properties: {
      supplierId: { type: "string", pattern: "^[A-Za-z0-9_:.-]{1,128}$" },
      invoiceRegistrationNumber: INVOICE_REGISTRATION_NUMBER_INPUT,
    },
    required: ["supplierId", "invoiceRegistrationNumber"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseSupplierInvoiceRegistrationArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The receipt answers a repeat, and the same number again writes nothing.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSupplierCreate,
  },
  unavailable: "supplier change is unavailable",
  prepare: ({ setSupplierInvoiceRegistration }) =>
    setSupplierInvoiceRegistration === undefined
      ? undefined
      : (request, call) =>
          setSupplierInvoiceRegistration(request, call.operationId),
});

function parseSupplierCreateArgs(input: unknown): SupplierCreateRequest {
  if (!isRecord(input)) {
    throw new TypeError("supplier_create arguments are invalid");
  }
  // The T-number is the one field that a call may leave out.
  const fields = Object.fromEntries(
    Object.entries(input).filter(
      ([key]) => key !== "invoiceRegistrationNumber",
    ),
  );
  if (!hasExactKeys(fields, SUPPLIER_CREATE_FIELDS)) {
    throw new TypeError("supplier_create arguments are invalid");
  }
  return input as SupplierCreateRequest;
}

function parseSupplierInvoiceRegistrationArgs(
  input: unknown,
): SupplierInvoiceRegistrationRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["supplierId", "invoiceRegistrationNumber"]) ||
    typeof input.supplierId !== "string" ||
    (input.invoiceRegistrationNumber !== null &&
      typeof input.invoiceRegistrationNumber !== "string")
  ) {
    throw new TypeError(
      "supplier_invoice_registration_set arguments are invalid",
    );
  }
  return {
    supplierId: input.supplierId,
    invoiceRegistrationNumber: input.invoiceRegistrationNumber,
  };
}

// A supplier's qualified-invoice registration number (the "T-number", Plan
// 110 phase 3). The Supplier Directory of the commerce engine stores it on
// the supplier's entry. A person sets it on the Suppliers page, the Portal
// chat agent sets it with the person's checks, and the Books read it for a
// supplier bill.
import type { CommerceEntityPlaneClient } from "@kiji-kinetics/commerce-client";
import {
  SUPPLIER_DIRECTORY_LIST_ID,
  SUPPLIER_DIRECTORY_LIST_REVISION,
  SUPPLIER_ENTITY_TYPE_ID,
  SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID,
} from "@kiji-kinetics/commerce-client";
import {
  INVOICE_REGISTRATION_NUMBER_INVALID,
  normalizeInvoiceRegistrationNumber,
} from "@kiji-kinetics/control-api";
import { commerceListEntryPatchCommand } from "@kiji-kinetics/area-commerce-contract/server/list-entry-commands";
import { createCommerceEntityPlaneClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { createCommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { ListEntryAttributeValue } from "@kiji-kinetics/commerce-contracts";
import { parseListEntryAttributeValues } from "@kiji-kinetics/commerce-contracts/list-records";
import {
  ensurePurchasingList,
  listEntryText,
  loadPurchasingListEntries,
  type PurchasingListEntries,
  type PurchasingListEntry,
} from "./purchasing-lists";

/** A supplier as a bill names it: its id, its name and its T-number. */
export type SupplierInvoiceIdentity = Readonly<{
  supplierId: string;
  displayName: string;
  invoiceRegistrationNumber: string | null;
}>;

/** The bindings that a read of the Supplier Directory needs. */
type SupplierDirectoryEnv = Pick<
  Env,
  "COMMERCE" | "COMMERCE_BASE_URL" | "COMMERCE_SERVICE_TOKEN"
>;

export type SupplierDirectoryReadError =
  "commerce_unavailable" | "commerce_binding_missing" | "purchasing_inactive";

type SupplierDirectoryClient = Pick<
  CommerceEntityPlaneClient,
  "publishedResourceMetadata" | "publishPurchasingPreset" | "query"
>;

/**
 * Each supplier of the shop's directory with its T-number, for a supplier
 * picker. The caller checks that the person may read the suppliers.
 */
export async function readSupplierInvoiceIdentities(
  input: Readonly<{
    env: SupplierDirectoryEnv;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
  }>,
): Promise<
  Result<readonly SupplierInvoiceIdentity[], SupplierDirectoryReadError>
> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: input.db,
    organisationId: input.organisationId,
  });
  if (!binding.ok) return { ok: false, error: "commerce_binding_missing" };
  const client = createCommerceEntityPlaneClient(input.env, undefined, {
    kind: "organisation",
    organisationId: String(input.organisationId),
  });
  if (client === null) return { ok: false, error: "commerce_unavailable" };
  const directory = await readSupplierDirectory(
    client,
    String(input.organisationId),
    binding.value.merchantId,
  );
  if (!directory.ok) return directory;
  return {
    ok: true,
    value: directory.value.entries.map(
      supplierInvoiceIdentity.bind(null, directory.value),
    ),
  };
}

/** One supplier of the shop's directory with its T-number. */
export async function readSupplierInvoiceIdentity(
  input: Readonly<{
    env: SupplierDirectoryEnv;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    supplierId: string;
  }>,
): Promise<
  Result<
    SupplierInvoiceIdentity,
    SupplierDirectoryReadError | "supplier_not_found"
  >
> {
  const all = await readSupplierInvoiceIdentities(input);
  if (!all.ok) return all;
  const supplier = all.value.find(
    (candidate) => candidate.supplierId === input.supplierId,
  );
  return supplier === undefined
    ? { ok: false, error: "supplier_not_found" }
    : { ok: true, value: supplier };
}

export type SupplierInvoiceRegistrationError =
  | Readonly<{
      code:
        | "supplier_not_found"
        | "purchasing_inactive"
        | "commerce_unavailable"
        | "commerce_projection_refresh_unavailable";
      detail?: never;
    }>
  | Readonly<{ code: "command_rejected"; detail: string }>;

export type SupplierInvoiceRegistration = Readonly<{
  supplierId: string;
  invoiceRegistrationNumber: string | null;
  /** False when the directory already held this number. */
  changed: boolean;
}>;

const SAVE_ATTEMPT_LIMIT = 3;

/** The operation of the person's route, which the agent's change also names. */
export const SUPPLIER_INVOICE_REGISTRATION_OPERATION =
  "commerce.supplier.invoice_registration.set";

/** The person's route that sets a supplier's T-number. */
export function supplierInvoiceRegistrationRoute(
  organisationId: OrganisationId | string,
  supplierId: string,
): string {
  return `/v1/control/organisations/${String(organisationId)}/commerce/suppliers/${encodeURIComponent(supplierId)}/invoice-registration-number`;
}

/**
 * The body `{ invoiceRegistrationNumber }`: the plain T-number, or null to
 * clear it. Any other form is refused.
 */
export function parseSupplierInvoiceRegistrationChange(
  body: Readonly<Record<string, unknown>>,
): Result<
  string | null,
  Readonly<{
    code: typeof INVOICE_REGISTRATION_NUMBER_INVALID;
    detail: string;
  }>
> {
  const keys = Object.keys(body);
  const parsed =
    keys.length === 1 && keys[0] === "invoiceRegistrationNumber"
      ? normalizeInvoiceRegistrationNumber(body.invoiceRegistrationNumber)
      : null;
  return parsed?.ok === true
    ? { ok: true, value: parsed.value }
    : {
        ok: false,
        error: {
          code: INVOICE_REGISTRATION_NUMBER_INVALID,
          detail: INVOICE_REGISTRATION_NUMBER_DETAIL,
        },
      };
}

/** The words of a refused T-number, for a person and for the agent. */
export const INVOICE_REGISTRATION_NUMBER_DETAIL =
  "An invoice registration number is T and 13 digits, such as T1234567890123";

/**
 * Sets or clears a supplier's T-number. `invoiceRegistrationNumber` is the
 * plain form of `normalizeInvoiceRegistrationNumber`, or null. A shop with the
 * first Supplier Directory gets the current one first. The same number again
 * writes nothing.
 */
export async function setSupplierInvoiceRegistration(
  input: Readonly<{
    client: SupplierDirectoryClient &
      Pick<CommerceEntityPlaneClient, "command">;
    queue: Pick<Queue, "send">;
    organisationId: OrganisationId;
    merchantId: string;
    integrationAccountId: IntegrationAccountId;
    principalId: string;
    idempotencyKey: string;
    supplierId: string;
    invoiceRegistrationNumber: string | null;
  }>,
): Promise<
  Result<SupplierInvoiceRegistration, SupplierInvoiceRegistrationError>
> {
  const organisationId = String(input.organisationId);
  for (let attempt = 0; attempt < SAVE_ATTEMPT_LIMIT; attempt += 1) {
    const list = await ensurePurchasingList({
      client: input.client,
      organisationId,
      merchantId: input.merchantId,
      listId: SUPPLIER_DIRECTORY_LIST_ID,
      minimumRevision: SUPPLIER_DIRECTORY_LIST_REVISION,
      missing: "refuse",
    });
    if (!list.ok)
      return failure(
        list.error === "purchasing_inactive"
          ? "purchasing_inactive"
          : "commerce_unavailable",
      );
    const entries = await loadPurchasingListEntries(
      input.client,
      input.merchantId,
      SUPPLIER_DIRECTORY_LIST_ID,
    );
    if (entries === null) return failure("commerce_unavailable");
    const entry = entries.entries.find(
      isSupplierEntry.bind(null, input.supplierId),
    );
    if (entry === undefined) return failure("supplier_not_found");
    const unchanged = {
      ok: true as const,
      value: {
        supplierId: input.supplierId,
        invoiceRegistrationNumber: input.invoiceRegistrationNumber,
        changed: false,
      },
    };
    if (storedNumber(entry) === input.invoiceRegistrationNumber)
      return unchanged;
    const command = commerceListEntryPatchCommand({
      organisationId,
      merchantId: input.merchantId,
      principalId: input.principalId,
      commandId: `${input.idempotencyKey.slice(0, 88)}:supplier_invoice:${attempt}`,
      merchantRevision: Number(list.value.merchantRevision),
      listRevision: list.value.listRevision,
      listId: SUPPLIER_DIRECTORY_LIST_ID,
      entryId: String(entry.entryId),
      entryRevision: Number(entry.revision),
      attributeValues: [
        ...entry.attributeValues.filter(
          (attribute) =>
            String(attribute.attributeId) !==
            SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID,
        ),
        ...invoiceRegistrationValue(input.invoiceRegistrationNumber),
      ],
    });
    let response: Awaited<ReturnType<CommerceEntityPlaneClient["command"]>>;
    try {
      response = await input.client.command(command);
    } catch {
      return failure("commerce_unavailable");
    }
    if (!response.ok) return failure("commerce_unavailable");
    if (response.value.status === "rejected") {
      // A sale or another edit moved the shop between the read and the
      // patch: read again.
      if (response.value.error.code === "revision_conflict") continue;
      return {
        ok: false,
        error: { code: "command_rejected", detail: response.value.error.code },
      };
    }
    try {
      await input.queue.send(
        createCommerceOutboxReconcileQueueMessage({
          requestId: newRequestId(),
          receivedAt: Date.now(),
          organisationId: input.organisationId,
          integrationAccountId: input.integrationAccountId,
        }),
        { contentType: "json" },
      );
    } catch {
      return failure("commerce_projection_refresh_unavailable");
    }
    return { ok: true, value: { ...unchanged.value, changed: true } };
  }
  return failure("commerce_unavailable");
}

/** The supplier ids and names of the directory, and their T-numbers. */
async function readSupplierDirectory(
  client: SupplierDirectoryClient,
  organisationId: string,
  merchantId: string,
): Promise<Result<PurchasingListEntries, SupplierDirectoryReadError>> {
  const list = await ensurePurchasingList({
    client,
    organisationId,
    merchantId,
    listId: SUPPLIER_DIRECTORY_LIST_ID,
    // A read of the first directory finds no T-number, and writes nothing.
    minimumRevision: 1,
    missing: "refuse",
  });
  if (!list.ok)
    return {
      ok: false,
      error:
        list.error === "purchasing_inactive"
          ? "purchasing_inactive"
          : "commerce_unavailable",
    };
  const entries = await loadPurchasingListEntries(
    client,
    merchantId,
    SUPPLIER_DIRECTORY_LIST_ID,
  );
  return entries === null
    ? { ok: false, error: "commerce_unavailable" }
    : { ok: true, value: entries };
}

function supplierInvoiceIdentity(
  directory: PurchasingListEntries,
  entry: PurchasingListEntry,
): SupplierInvoiceIdentity {
  const supplierId = String(entry.entityRef.entityId);
  return {
    supplierId,
    displayName: directory.displayNames.get(supplierId) ?? supplierId,
    invoiceRegistrationNumber: storedNumber(entry),
  };
}

/**
 * The T-number of a directory entry. The plain form is the only stored form;
 * a value that another path wrote in another form reads as no number.
 */
function storedNumber(entry: PurchasingListEntry): string | null {
  const stored = normalizeInvoiceRegistrationNumber(
    listEntryText(
      entry.attributeValues,
      SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID,
    ),
  );
  return stored.ok ? stored.value : null;
}

function isSupplierEntry(
  supplierId: string,
  entry: PurchasingListEntry,
): boolean {
  return (
    entry.entityRef.origin === "custom" &&
    String(entry.entityRef.typeId) === SUPPLIER_ENTITY_TYPE_ID &&
    String(entry.entityRef.entityId) === supplierId
  );
}

/** The attribute value of a T-number, or none for no number. */
export function invoiceRegistrationValue(
  invoiceRegistrationNumber: string | null,
): readonly ListEntryAttributeValue[] {
  if (invoiceRegistrationNumber === null) return [];
  const parsed = parseListEntryAttributeValues([
    {
      attributeId: SUPPLIER_INVOICE_REGISTRATION_ATTRIBUTE_ID,
      scope: {
        kind: "custom",
        entityTypeId: SUPPLIER_ENTITY_TYPE_ID,
        typeRevision: 1,
      },
      definitionRevision: 1,
      sensitivity: "internal",
      value: { kind: "short_text", value: invoiceRegistrationNumber },
    },
  ]);
  if (!parsed.ok) throw new Error("The T-number attribute value is invalid");
  return parsed.value;
}

function failure(
  code:
    | "supplier_not_found"
    | "purchasing_inactive"
    | "commerce_unavailable"
    | "commerce_projection_refresh_unavailable",
): Readonly<{ ok: false; error: SupplierInvoiceRegistrationError }> {
  return { ok: false, error: { code } };
}

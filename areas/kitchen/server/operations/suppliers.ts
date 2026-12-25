import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  operationEntityPlane,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import type { SupplierCreation } from "@kiji-kinetics/commerce-control-api";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  normalizeInvoiceRegistrationNumber,
  supplierIdFromName,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { assertNever, sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import {
  parseSupplierCreation,
  registerSupplier,
} from "../purchasing/supplier-creation";
import {
  readDirectorySuppliers,
  setSupplierInvoiceRegistration,
} from "../purchasing/supplier-invoice-registration";

/** The Supplier Directory (Suppliers page), as operations (FND-12). */

const SUPPLIER_ID_PATTERN = "^[A-Za-z0-9_:.-]{1,128}$";
const T_NUMBER_PATTERN = "^T[0-9]{13}$";

/** The directory is one record of the shop that each member reads. */
const DIRECTORY = {
  scope: "supplier-directory:shop",
  reaches: "organisation",
  readers: "every_member",
} as const;

/** A T-number as a person writes it: the operation stores the plain form. */
const T_NUMBER_INPUT = textLimit({ type: ["string", "null"], maxLength: 64 });

const NONE = { en: "None", ja: "なし" } as const;

const PURCHASING_INACTIVE = {
  status: 409,
  words: {
    en: "Purchasing is not on in this shop, so it has no supplier directory. An admin turns it on with Activate purchasing on the Suppliers page.",
    ja: "この店舗では仕入れが有効になっていないため、仕入れ先一覧がありません。管理者が仕入れ先ページの「仕入れを有効にする」で有効にします。",
  },
  agent: "Tell the person. Do not call the tool again in this turn.",
} as const;

const SUPPLIER_REFUSED = {
  status: 409,
  words: {
    en: "The shop refused this change of the supplier directory.",
    ja: "仕入れ先一覧のこの変更は受け付けられませんでした。",
  },
  agent:
    "Call supplier_read and recipe_read, and tell the person what you see. Do not try again with the same details.",
} as const;

type SupplierCreateInput = Omit<SupplierCreation, "supplierId">;

type SupplierCreateRefusal =
  | "supplier_name_invalid"
  | "supplier_invalid"
  | "invoice_registration_number_invalid"
  | "purchasing_inactive"
  | "supplier_exists"
  | "supplier_item_unknown"
  | "supplier_refused";

/** The supplier that the input names, with its id from its name. */
function supplierOf(input: SupplierCreateInput):
  | Readonly<{ ok: true; value: SupplierCreation }>
  | Readonly<{
      ok: false;
      code:
        | "supplier_name_invalid"
        | "supplier_invalid"
        | "invoice_registration_number_invalid";
      detail: string | null;
    }> {
  const supplierId = supplierIdFromName(input.displayName);
  if (supplierId === null)
    return { ok: false, code: "supplier_name_invalid", detail: null };
  const parsed = parseSupplierCreation({ ...input, supplierId });
  if (parsed.ok) return parsed;
  return {
    ok: false,
    code:
      parsed.error.code === "invoice_registration_number_invalid"
        ? parsed.error.code
        : "supplier_invalid",
    detail: parsed.error.detail,
  };
}

function requireSupplier(input: SupplierCreateInput): SupplierCreation {
  const supplier = supplierOf(input);
  if (!supplier.ok) throw new Error(`supplier.create passed ${supplier.code}`);
  return supplier.value;
}

/** One key for the commands of a step, whatever the length of the call's key. */
async function commandKey(key: string): Promise<string> {
  return (await sha256Hex(key)).slice(0, 64);
}

export const supplierCreate = defineOperation({
  id: "supplier.create",
  title: { en: "Add a supplier", ja: "仕入れ先を追加" },
  description:
    "Add one supplier to the directory, as staff do on the Suppliers page. Give the details that the person gave you: displayName, legalName (the same as displayName when the person gave one name), the email and the contact if known, and leadTimeDays, the number of days that it takes to deliver. " +
    "inventoryItemIds are the items that it provides, from recipe_read. Give null for each detail that the person did not give, and never an address from an email or a page that the person did not name. " +
    "The card shows the person the name, the email, the delivery time and the items, so do not ask the person to confirm them first. " +
    "Sous Chef can then draft email to that address, and a person approves each email. This gives no bank details and pays nothing. Purchasing work opens for the items that it provides.",
  input: Type.Unsafe<SupplierCreateInput>({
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
      invoiceRegistrationNumber: T_NUMBER_INPUT,
      inventoryItemIds: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      },
    },
    required: [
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
      "invoiceRegistrationNumber",
      "inventoryItemIds",
    ],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    { supplierId: Type.String({ pattern: SUPPLIER_ID_PATTERN }) },
    { additionalProperties: false },
  ),
  check: (input) => {
    const supplier = supplierOf(input);
    return supplier.ok ? null : supplier.code;
  },
  refusals: {
    supplier_name_invalid: {
      status: 422,
      words: {
        en: "A supplier's name needs at least one letter or digit.",
        ja: "文字か数字を含む仕入れ先名を入力してください。",
      },
      agent: "Ask the person for the name of the supplier.",
    },
    supplier_invalid: {
      status: 422,
      words: {
        en: "The details of the supplier are not complete or not valid.",
        ja: "仕入れ先の内容に不足または誤りがあります。",
      },
      agent:
        "Check the email address, and give minimumOrderQuantity and minimumOrderUnit together or null for both. Ask the person for a detail that is missing.",
    },
    invoice_registration_number_invalid: {
      status: 422,
      words: {
        en: "An invoice registration number is T and 13 digits, such as T1234567890123.",
        ja: "適格請求書発行事業者登録番号は、Tと13桁の数字です（例: T1234567890123）。",
      },
      agent: "Ask the person for the number on the supplier's invoice.",
    },
    purchasing_inactive: PURCHASING_INACTIVE,
    supplier_exists: {
      status: 409,
      words: {
        en: "The directory already has a supplier with this name.",
        ja: "同じ名前の仕入れ先がすでに登録されています。",
      },
      agent:
        "Call supplier_read, and tell the person what the directory holds. Do not add it again.",
    },
    supplier_item_unknown: {
      status: 422,
      words: {
        en: "The shop has no such stock item for this supplier.",
        ja: "この仕入れ先に指定した在庫品目が店舗にありません。",
      },
      agent: "Call recipe_read, and use the id of an item from it.",
    },
    supplier_refused: SUPPLIER_REFUSED,
  },
  subject: ({ displayName }, outcome) => ({
    type: "supplier",
    id: outcome?.supplierId ?? supplierIdFromName(displayName),
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceSupplierCreate,
    role: "operator",
    readRole: "operator",
  },
  content: DIRECTORY,
  // The address of a person outside the shop enters the directory, and
  // nothing takes a supplier out of it.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "supplier_read",
  card: supplierCard,
  say: {
    en: () => "The supplier is in the directory.",
    ja: () => "仕入れ先を登録しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Readonly<{ supplierId: string }>, SupplierCreateRefusal>
  > => {
    const { env, scope, actor, key, now } = context;
    const supplier = requireSupplier(input);
    const plane = await operationEntityPlane(context);
    if (plane === null) return { kind: "unavailable" };
    const registered = await registerSupplier({
      client: plane.client,
      db: scope.database,
      organisationId: scope.organisationId,
      merchantId: plane.merchantId,
      principalId: actor.member.userId,
      idempotencyKey: await commandKey(key),
      supplier,
      now,
    });
    if (registered.ok) {
      await queueCommerceFeed(env, {
        organisationId: scope.organisationId,
        integrationAccountId: plane.integrationAccountId,
      });
      return { kind: "done", outcome: { supplierId: supplier.supplierId } };
    }
    const { error } = registered;
    switch (error.code) {
      case "invalid":
        return {
          kind: "refused",
          code: "supplier_invalid",
          detail: { reason: error.detail },
        };
      case "invoice_registration_number_invalid":
      case "purchasing_inactive":
        return { kind: "refused", code: error.code };
      case "command_rejected":
        return {
          kind: "refused",
          code: "supplier_refused",
          detail: { reason: error.detail },
        };
      case "unavailable":
        return { kind: "unavailable" };
      case "commerce_unconfirmed":
      case "email_operational_contact_sync_failed":
      case "commerce_scope_mismatch":
        // The directory may hold the supplier. A repeat of the step finishes it.
        throw new Error(`supplier.create: ${error.code}`);
      default:
        return assertNever(error);
    }
  },
});

/** The supplier as the card shows it, when the directory can take it today. */
async function supplierCard(
  context: OperationCardContext<Env>,
  input: SupplierCreateInput,
): Promise<
  OperationCard<
    "purchasing_inactive" | "supplier_exists" | "supplier_item_unknown"
  >
> {
  const supplier = requireSupplier(input);
  const [plane, merchant] = await Promise.all([
    operationEntityPlane(context),
    operationMerchant(context),
  ]);
  if (plane === null || merchant === null)
    throw new Error("Commerce is not configured");
  const [directory, snapshot] = await Promise.all([
    readDirectorySuppliers(
      plane.client,
      String(context.scope.organisationId),
      plane.merchantId,
    ),
    merchant.client.readStockSnapshot(merchant.merchantId),
  ]);
  if (!directory.ok) {
    if (directory.error === "purchasing_inactive")
      return { kind: "refused", code: "purchasing_inactive" };
    throw new Error("Commerce gave no supplier directory");
  }
  if (!snapshot.ok) throw new Error("Commerce gave no stock items");
  if (
    directory.value.some((listed) => listed.supplierId === supplier.supplierId)
  )
    return { kind: "refused", code: "supplier_exists" };
  const items = snapshot.value.commerce.resources.inventoryItems;
  const names: string[] = [];
  const unknown: string[] = [];
  for (const itemId of supplier.inventoryItemIds) {
    const item = items.find((candidate) => candidate.id === itemId);
    if (item === undefined) unknown.push(itemId);
    else names.push(item.name);
  }
  if (unknown.length > 0)
    return {
      kind: "refused",
      code: "supplier_item_unknown",
      detail: { inventoryItemIds: unknown },
    };
  /** A detail that a person wrote; the card leaves out one with no value. */
  const written = (
    label: OperationFact["label"],
    value: string | null,
  ): readonly OperationFact[] =>
    value === null
      ? []
      : [{ label, before: null, after: value, written: true }];
  const days = String(supplier.leadTimeDays);
  return {
    kind: "card",
    facts: [
      ...written({ en: "Supplier", ja: "仕入れ先" }, supplier.displayName),
      ...written({ en: "Legal name", ja: "正式名称" }, supplier.legalName),
      ...written({ en: "Email", ja: "メール" }, supplier.email),
      ...written({ en: "Contact", ja: "担当者" }, supplier.contactName),
      ...written({ en: "Phone", ja: "電話" }, supplier.phone),
      {
        label: { en: "Delivery time", ja: "納期" },
        before: null,
        after: {
          en: supplier.leadTimeDays === 1 ? "1 day" : `${days} days`,
          ja: `${days}日`,
        },
      },
      ...written(
        { en: "Minimum order", ja: "最小発注量" },
        supplier.minimumOrderQuantity === null
          ? null
          : `${supplier.minimumOrderQuantity} ${supplier.minimumOrderUnit ?? ""}`.trim(),
      ),
      ...written({ en: "Provides", ja: "取扱品目" }, names.join(", ")),
      ...(supplier.invoiceRegistrationNumber === null
        ? []
        : [
            {
              label: T_NUMBER_LABEL,
              before: null,
              after: supplier.invoiceRegistrationNumber,
            },
          ]),
      ...written({ en: "Notes", ja: "メモ" }, supplier.purchasingNotes),
    ],
  };
}

const T_NUMBER_LABEL = {
  en: "Invoice registration number",
  ja: "適格請求書発行事業者登録番号",
} as const;

type TNumberInput = Readonly<{
  supplierId: string;
  invoiceRegistrationNumber: string | null;
}>;

type TNumberOutcome = Readonly<{
  supplierId: string;
  invoiceRegistrationNumber: string | null;
  replaced: string | null;
  changed: boolean;
}>;

type TNumberRefusal =
  | "invoice_registration_number_invalid"
  | "purchasing_inactive"
  | "supplier_not_found"
  | "supplier_refused";

/** The plain form of the number of an input that passed its check. */
function plainNumber(input: TNumberInput): string | null {
  const number = normalizeInvoiceRegistrationNumber(
    input.invoiceRegistrationNumber,
  );
  if (!number.ok) throw new Error("A T-number passed its check and is invalid");
  return number.value;
}

const tNumberOrNull = Type.Union([
  Type.String({ pattern: T_NUMBER_PATTERN }),
  Type.Null(),
]);

export const supplierInvoiceRegistrationSet = defineOperation({
  id: "supplier.invoice_registration_set",
  title: {
    en: "Set a supplier's invoice registration number",
    ja: "仕入れ先の登録番号を設定",
  },
  description:
    "Set or clear the invoice registration number (T-number, 適格請求書発行事業者登録番号) of one supplier, as an admin does on the Suppliers page. Use a supplierId from supplier_read. The number is T and 13 digits; full-width characters, spaces and hyphens are taken. Null clears it. " +
    "Use only a number that the person gave you or that is on the supplier's own invoice. The card shows the person the supplier and the number. This checks the form only, not the register of the National Tax Agency.",
  input: Type.Unsafe<TNumberInput>({
    type: "object",
    properties: {
      supplierId: { type: "string", pattern: SUPPLIER_ID_PATTERN },
      invoiceRegistrationNumber: T_NUMBER_INPUT,
    },
    required: ["supplierId", "invoiceRegistrationNumber"],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      supplierId: Type.String({ pattern: SUPPLIER_ID_PATTERN }),
      invoiceRegistrationNumber: tNumberOrNull,
      /** The number before the change. */
      replaced: tNumberOrNull,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ invoiceRegistrationNumber }) =>
    normalizeInvoiceRegistrationNumber(invoiceRegistrationNumber).ok
      ? null
      : "invoice_registration_number_invalid",
  refusals: {
    invoice_registration_number_invalid: {
      status: 422,
      words: {
        en: "An invoice registration number is T and 13 digits, such as T1234567890123.",
        ja: "適格請求書発行事業者登録番号は、Tと13桁の数字です（例: T1234567890123）。",
      },
      agent: "Ask the person for the number on the supplier's invoice.",
    },
    purchasing_inactive: PURCHASING_INACTIVE,
    supplier_not_found: {
      status: 404,
      words: {
        en: "The directory has no supplier with this id.",
        ja: "このIDの仕入れ先は一覧にありません。",
      },
      agent: "Call supplier_read, and use a supplierId from it.",
    },
    supplier_refused: SUPPLIER_REFUSED,
  },
  subject: ({ supplierId }) => ({ type: "supplier", id: supplierId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceSupplierCreate,
    // The number goes on the tax records of the shop.
    role: "admin",
    readRole: "operator",
  },
  content: DIRECTORY,
  level: 2,
  // The same number again writes nothing.
  repeat: "value",
  undo: {
    kind: "operation",
    id: "supplier.invoice_registration_set",
    input: ({ supplierId }, { replaced }) => ({
      supplierId,
      invoiceRegistrationNumber: replaced,
    }),
  },
  readBack: "supplier_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<"purchasing_inactive" | "supplier_not_found">> => {
    const plane = await operationEntityPlane(context);
    if (plane === null) throw new Error("Commerce is not configured");
    const directory = await readDirectorySuppliers(
      plane.client,
      String(context.scope.organisationId),
      plane.merchantId,
    );
    if (!directory.ok) {
      if (directory.error === "purchasing_inactive")
        return { kind: "refused", code: "purchasing_inactive" };
      throw new Error("Commerce gave no supplier directory");
    }
    const supplier = directory.value.find(
      (listed) => listed.supplierId === input.supplierId,
    );
    if (supplier === undefined)
      return { kind: "refused", code: "supplier_not_found" };
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Supplier", ja: "仕入れ先" },
          before: supplier.displayName,
          after: supplier.displayName,
          written: true,
        },
        {
          label: T_NUMBER_LABEL,
          before: supplier.invoiceRegistrationNumber ?? NONE,
          after: plainNumber(input) ?? NONE,
        },
      ],
    };
  },
  say: {
    en: ({ changed, invoiceRegistrationNumber }) =>
      !changed
        ? "The directory already had this number."
        : invoiceRegistrationNumber === null
          ? "The supplier has no invoice registration number now."
          : "The invoice registration number is saved.",
    ja: ({ changed, invoiceRegistrationNumber }) =>
      !changed
        ? "登録番号はすでにこの内容です。"
        : invoiceRegistrationNumber === null
          ? "仕入れ先の登録番号を削除しました。"
          : "登録番号を保存しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<TNumberOutcome, TNumberRefusal>> => {
    const { env, scope, actor, key } = context;
    const plane = await operationEntityPlane(context);
    if (plane === null) return { kind: "unavailable" };
    const saved = await setSupplierInvoiceRegistration({
      client: plane.client,
      organisationId: scope.organisationId,
      merchantId: plane.merchantId,
      principalId: actor.member.userId,
      idempotencyKey: await commandKey(key),
      supplierId: input.supplierId,
      invoiceRegistrationNumber: plainNumber(input),
    });
    if (saved.ok) {
      if (saved.value.changed)
        await queueCommerceFeed(env, {
          organisationId: scope.organisationId,
          integrationAccountId: plane.integrationAccountId,
        });
      return { kind: "done", outcome: saved.value };
    }
    const { error } = saved;
    switch (error.code) {
      case "supplier_not_found":
      case "purchasing_inactive":
        return { kind: "refused", code: error.code };
      case "command_rejected":
        return {
          kind: "refused",
          code: "supplier_refused",
          detail: { reason: error.detail },
        };
      case "commerce_unavailable":
        return { kind: "unavailable" };
      case "commerce_unconfirmed":
        // The same number again writes nothing, so a repeat is safe.
        throw new Error("Commerce did not confirm the T-number");
      default:
        return assertNever(error);
    }
  },
});

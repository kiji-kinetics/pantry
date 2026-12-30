import { Type, type Static, type TSchema } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { Value } from "typebox/value";

export const VAULT_ITEM_LIMIT = 200;
export const VAULT_ORIGIN_LIMIT = 5;

function text(maxLength: number) {
  return textLimit(Type.String({ minLength: 1, maxLength }));
}

function optionalText(maxLength: number) {
  return Type.Union([Type.Null(), text(maxLength)]);
}

const strict = { additionalProperties: false } as const;
const timestamp = NonNegativeInteger;
const revision = PositiveInteger;

const vaultItemIdSchema = Type.String({
  pattern: "^([0-9a-f]{32}|[0-9a-z]{26})$",
});
const vaultStoreKindSchema = Type.Union([
  Type.Literal("pantry"),
  Type.Literal("onepassword"),
]);
const onePasswordVaultIdSchema = Type.String({
  pattern: "^[0-9a-z]{26}$",
});
const vaultOriginSchema = textLimit(
  Type.String({
    pattern: "^https://[a-z0-9.-]+(:[0-9]{1,5})?$",
    maxLength: 262,
  }),
);
const originsSchema = Type.Array(vaultOriginSchema, {
  minItems: 1,
  maxItems: VAULT_ORIGIN_LIMIT,
  uniqueItems: true,
});
const viewOriginsSchema = Type.Array(vaultOriginSchema, {
  maxItems: 20,
  uniqueItems: true,
});
const labelSchema = text(80);
const usernameSchema = text(254);
const passwordSchema = text(1024);

const vaultAddressSchema = Type.Object(
  {
    line1: text(200),
    line2: optionalText(200),
    city: text(120),
    region: optionalText(120),
    postalCode: optionalText(20),
    country: Type.String({ pattern: "^[A-Z]{2}$" }),
  },
  strict,
);

const vaultContactSchema = Type.Object(
  {
    fullName: text(120),
    company: optionalText(120),
    email: optionalText(254),
    phone: optionalText(40),
    address: Type.Union([Type.Null(), vaultAddressSchema]),
    taxRegistrationNumber: optionalText(40),
  },
  strict,
);

const vaultItemViewSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("website_login"),
      itemId: vaultItemIdSchema,
      store: vaultStoreKindSchema,
      label: labelSchema,
      origins: viewOriginsSchema,
      username: usernameSchema,
      revision,
      createdAt: timestamp,
      updatedAt: timestamp,
      passwordUpdatedAt: timestamp,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("contact_profile"),
      itemId: vaultItemIdSchema,
      store: vaultStoreKindSchema,
      label: labelSchema,
      contact: vaultContactSchema,
      revision,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    strict,
  ),
]);

const vaultStoreViewSchema = Type.Union([
  Type.Object({ kind: Type.Literal("pantry") }, strict),
  Type.Object(
    {
      kind: Type.Literal("onepassword"),
      vaultTitle: text(200),
      connectedAt: timestamp,
      reachable: Type.Boolean(),
    },
    strict,
  ),
]);

const vaultStoreSummarySchema = Type.Object(
  {
    ok: Type.Literal(true),
    store: Type.Union([
      Type.Object({ kind: Type.Literal("pantry") }, strict),
      Type.Object(
        {
          kind: Type.Literal("onepassword"),
          vaultTitle: text(200),
          connectedAt: timestamp,
        },
        strict,
      ),
    ]),
  },
  strict,
);

const vaultItemListSchema = Type.Object(
  {
    ok: Type.Literal(true),
    store: vaultStoreViewSchema,
    items: Type.Array(vaultItemViewSchema),
  },
  strict,
);

const vaultStoreCommandSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("connect_onepassword"),
      token: text(8192),
      vaultId: Type.Union([Type.Null(), onePasswordVaultIdSchema]),
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal("disconnect_onepassword") }, strict),
  Type.Object(
    { kind: Type.Literal("move_items"), to: vaultStoreKindSchema },
    strict,
  ),
]);

const vaultStoreResultSchema = Type.Union([
  Type.Object(
    {
      ok: Type.Literal(true),
      kind: Type.Literal("store"),
      store: vaultStoreViewSchema,
    },
    strict,
  ),
  Type.Object(
    {
      ok: Type.Literal(true),
      kind: Type.Literal("choose_vault"),
      vaults: Type.Array(
        Type.Object(
          {
            vaultId: onePasswordVaultIdSchema,
            title: text(200),
            itemCount: NonNegativeInteger,
          },
          strict,
        ),
      ),
    },
    strict,
  ),
  Type.Object(
    {
      ok: Type.Literal(true),
      kind: Type.Literal("moved"),
      store: vaultStoreViewSchema,
      moved: NonNegativeInteger,
      remaining: NonNegativeInteger,
    },
    strict,
  ),
]);

const vaultEventKindSchema = Type.Union([
  Type.Literal("item_added"),
  Type.Literal("item_edited"),
  Type.Literal("sign_in_replaced"),
  Type.Literal("item_removed"),
  Type.Literal("item_moved"),
  Type.Literal("store_connected"),
  Type.Literal("store_disconnected"),
]);

const vaultEventListSchema = Type.Object(
  {
    ok: Type.Literal(true),
    events: Type.Array(
      Type.Object(
        {
          eventId: Type.String({ pattern: "^[0-9a-f]{32}$" }),
          kind: vaultEventKindSchema,
          itemId: Type.Union([Type.Null(), vaultItemIdSchema]),
          itemLabel: Type.Union([Type.Null(), labelSchema]),
          store: vaultStoreKindSchema,
          at: timestamp,
        },
        strict,
      ),
    ),
  },
  strict,
);

const vaultItemCreateSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("website_login"),
      label: labelSchema,
      origins: originsSchema,
      username: usernameSchema,
      password: passwordSchema,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("contact_profile"),
      label: labelSchema,
      contact: vaultContactSchema,
    },
    strict,
  ),
]);

const vaultItemCommandSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("edit_login"),
      expectedRevision: revision,
      label: labelSchema,
      origins: originsSchema,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("replace_sign_in"),
      expectedRevision: revision,
      username: usernameSchema,
      password: passwordSchema,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("edit_contact"),
      expectedRevision: revision,
      label: labelSchema,
      contact: vaultContactSchema,
    },
    strict,
  ),
  Type.Object(
    { kind: Type.Literal("remove"), expectedRevision: revision },
    strict,
  ),
]);

const vaultItemResultSchema = Type.Union([
  Type.Object({ ok: Type.Literal(true), item: vaultItemViewSchema }, strict),
  Type.Object({ ok: Type.Literal(true), removed: vaultItemIdSchema }, strict),
]);

export type VaultContact = Static<typeof vaultContactSchema>;
export type VaultItemView = Static<typeof vaultItemViewSchema>;
export type VaultItemKind = VaultItemView["kind"];
export type VaultItemCreate = Static<typeof vaultItemCreateSchema>;
export type VaultItemCommand = Static<typeof vaultItemCommandSchema>;
export type VaultItemResult = Static<typeof vaultItemResultSchema>;
export type VaultStoreKind = Static<typeof vaultStoreKindSchema>;
export type VaultStoreView = Static<typeof vaultStoreViewSchema>;
export type VaultItemList = Static<typeof vaultItemListSchema>;
export type VaultStoreSummary = Static<typeof vaultStoreSummarySchema>["store"];
export type VaultStoreCommand = Static<typeof vaultStoreCommandSchema>;
export type VaultStoreResult = Static<typeof vaultStoreResultSchema>;
export type VaultEventKind = Static<typeof vaultEventKindSchema>;
export type VaultEvent = Static<typeof vaultEventListSchema>["events"][number];

function checked<T extends TSchema>(schema: T, raw: unknown): Static<T> | null {
  return Value.Check(schema, raw) ? raw : null;
}

export function parseVaultItemList(raw: unknown): VaultItemList | null {
  const list = checked(vaultItemListSchema, raw);
  return list !== null && list.items.every(hasWrittenOrigins) ? list : null;
}

export function parseVaultStoreSummary(raw: unknown): VaultStoreSummary | null {
  return checked(vaultStoreSummarySchema, raw)?.store ?? null;
}

export function parseVaultStoreCommand(raw: unknown): VaultStoreCommand | null {
  return checked(vaultStoreCommandSchema, raw);
}

export function parseVaultStoreResult(raw: unknown): VaultStoreResult | null {
  return checked(vaultStoreResultSchema, raw);
}

export function parseVaultEventList(
  raw: unknown,
): readonly VaultEvent[] | null {
  return checked(vaultEventListSchema, raw)?.events ?? null;
}

export function parseVaultItemResult(raw: unknown): VaultItemResult | null {
  const result = checked(vaultItemResultSchema, raw);
  if (result === null) return null;
  return "item" in result && !hasWrittenOrigins(result.item) ? null : result;
}

export function parseVaultItemCreate(raw: unknown): VaultItemCreate | null {
  const create = checked(vaultItemCreateSchema, raw);
  return create !== null && hasWrittenOrigins(create) ? create : null;
}

export function parseVaultItemCommand(raw: unknown): VaultItemCommand | null {
  const command = checked(vaultItemCommandSchema, raw);
  return command !== null && hasWrittenOrigins(command) ? command : null;
}

export function isVaultItemView(raw: unknown): raw is VaultItemView {
  return Value.Check(vaultItemViewSchema, raw) && hasWrittenOrigins(raw);
}

export function isVaultContact(raw: unknown): raw is VaultContact {
  return Value.Check(vaultContactSchema, raw);
}

export function isVaultOriginList(raw: unknown): raw is string[] {
  return (
    Array.isArray(raw) &&
    raw.every(
      (origin) => typeof origin === "string" && isWrittenVaultOrigin(origin),
    )
  );
}

function hasWrittenOrigins(value: object): boolean {
  return !("origins" in value) || isVaultOriginList(value.origins);
}

function isWrittenVaultOrigin(origin: string): boolean {
  return normalizeVaultOrigin(origin) === origin;
}

export function normalizeVaultOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    !url.hostname.includes(".") ||
    url.hostname.startsWith(".") ||
    url.hostname.endsWith(".") ||
    /^[0-9.]+$/.test(url.hostname)
  )
    return null;
  return Value.Check(vaultOriginSchema, url.origin) ? url.origin : null;
}

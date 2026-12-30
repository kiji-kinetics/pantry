import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { normalizedTextSchema } from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

export const COMMERCE_SHOP_NAME_LIMIT = 5;

const COMMERCE_RESERVED_SHOP_NAMES: ReadonlySet<string> = new Set([
  "about",
  "abuse",
  "account",
  "accounts",
  "admin",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "billing",
  "blog",
  "cafe",
  "cdn",
  "checkout",
  "dashboard",
  "demo",
  "dev",
  "docs",
  "email",
  "example",
  "health",
  "help",
  "home",
  "hostmaster",
  "login",
  "mail",
  "menu",
  "menus",
  "order",
  "orders",
  "pay",
  "payments",
  "portal",
  "postmaster",
  "products",
  "root",
  "pantry",
  "seams",
  "security",
  "shop",
  "shops",
  "signin",
  "signup",
  "staging",
  "static",
  "status",
  "store",
  "support",
  "test",
  "tv",
  "commerce",
  "webmaster",
  "www",
]);

export function commerceShopNameProblem(
  name: string,
): "format" | "reserved" | undefined {
  if (!/^[a-z](?:[a-z0-9]|-(?!-)){1,28}[a-z0-9]$/u.test(name)) return "format";
  return COMMERCE_RESERVED_SHOP_NAMES.has(name) ? "reserved" : undefined;
}

function shopNameError(): string {
  return "is not a shop name";
}

const commerceShopNameSchema = Type.Refine(
  Type.String(),
  isShopNameForm,
  shopNameError,
);

function isShopNameForm(value: string): boolean {
  return commerceShopNameProblem(value) !== "format";
}

const commerceStorefrontShopNameV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.storefront-shop-name.v1"),
  merchantId: text,
  storefrontId: text,
  name: Type.Union([commerceShopNameSchema, Type.Null()]),
  previousNames: ImmutableArray(commerceShopNameSchema),
});
export type CommerceStorefrontShopNameV1 = Static<
  typeof commerceStorefrontShopNameV1Schema
>;

const setCommerceStorefrontShopNameV1Schema = ReadonlyStrictObject({
  name: textLimit(Type.String({ maxLength: 64 })),
});

const commerceStorefrontShopNameChangeV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-shop-name-change.v1"),
    outcome: Type.Literal("set"),
    shopName: commerceStorefrontShopNameV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-shop-name-change.v1"),
    outcome: Type.Literal("refused"),
    reason: Type.Union([
      Type.Literal("invalid"),
      Type.Literal("reserved"),
      Type.Literal("taken"),
      Type.Literal("limit"),
    ]),
  }),
]);
export type CommerceStorefrontShopNameChangeV1 = Static<
  typeof commerceStorefrontShopNameChangeV1Schema
>;

const commerceShopNameV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-name.v1"),
  name: commerceShopNameSchema,
  merchantId: text,
  storefrontId: text,
  current: Type.Boolean(),
  currentName: commerceShopNameSchema,
});
export type CommerceShopNameV1 = Static<typeof commerceShopNameV1Schema>;

export const parseCommerceStorefrontShopNameV1 = wireRecordParser(
  commerceStorefrontShopNameV1Schema,
);
export const parseCommerceStorefrontShopNameChangeV1 = wireRecordParser(
  commerceStorefrontShopNameChangeV1Schema,
);
export const parseSetCommerceStorefrontShopNameV1 = wireRecordParser(
  setCommerceStorefrontShopNameV1Schema,
);
export const parseCommerceShopNameV1 = wireRecordParser(
  commerceShopNameV1Schema,
);

import {
  COMMERCE_SHOP_NAME_LIMIT,
  commerceShopNameProblem,
  type CommerceShopNameV1,
  type CommerceStorefrontShopNameChangeV1,
  type CommerceStorefrontShopNameV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-names";
import { isRecord } from "@kiji-kinetics/std";

export type ShopNameOwner = Readonly<{
  merchantId: string;
  storefrontId: string;
  currentName: string;
}>;

export function parseShopNameOwner(value: unknown): ShopNameOwner | undefined {
  return isRecord(value) &&
    typeof value.merchantId === "string" &&
    typeof value.storefrontId === "string" &&
    typeof value.currentName === "string"
    ? {
        merchantId: value.merchantId,
        storefrontId: value.storefrontId,
        currentName: value.currentName,
      }
    : undefined;
}

type ShopNameNamespace = Readonly<{
  getByName(name: string): Readonly<{
    claim(owner: ShopNameOwner): Promise<"claimed" | "taken">;
    owner(): Promise<ShopNameOwner | null>;
  }>;
}>;

export async function lookUpShopName(
  names: ShopNameNamespace,
  name: string,
): Promise<CommerceShopNameV1 | undefined> {
  if (commerceShopNameProblem(name) === "format") return undefined;
  const owner = await names.getByName(name).owner();
  if (owner === null) return undefined;
  return {
    schemaVersion: "commerce.shop-name.v1",
    name,
    merchantId: owner.merchantId,
    storefrontId: owner.storefrontId,
    current: owner.currentName === name,
    currentName: owner.currentName,
  };
}

export type ShopNameRegistry = Readonly<{
  read(
    merchantId: string,
    storefrontId: string,
  ): Promise<CommerceStorefrontShopNameV1>;
  set(
    merchantId: string,
    storefrontId: string,
    name: string,
  ): Promise<CommerceStorefrontShopNameChangeV1>;
}>;

type KeyValueStorage = Readonly<{
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
}>;

type StoredNames = Readonly<{
  name: string | null;
  previousNames: readonly string[];
}>;

export function merchantShopNameRegistry(
  storage: KeyValueStorage,
  names: ShopNameNamespace,
  log: (event: string, detail: string) => void,
): ShopNameRegistry {
  let queue: Promise<unknown> = Promise.resolve();
  const read = async (
    merchantId: string,
    storefrontId: string,
  ): Promise<CommerceStorefrontShopNameV1> => {
    const stored = parseStoredNames(
      await storage.get(storageKey(merchantId, storefrontId)),
    );
    return {
      schemaVersion: "commerce.storefront-shop-name.v1",
      merchantId,
      storefrontId,
      name: stored.name,
      previousNames: stored.previousNames,
    };
  };
  const change = async (
    merchantId: string,
    storefrontId: string,
    name: string,
  ): Promise<CommerceStorefrontShopNameChangeV1> => {
    const problem = commerceShopNameProblem(name);
    if (problem !== undefined)
      return refused(problem === "format" ? "invalid" : "reserved");
    const key = storageKey(merchantId, storefrontId);
    const stored = parseStoredNames(await storage.get(key));
    if (stored.name === name) return set(await read(merchantId, storefrontId));
    const held = stored.previousNames.length + (stored.name === null ? 0 : 1);
    if (
      !stored.previousNames.includes(name) &&
      held >= COMMERCE_SHOP_NAME_LIMIT
    )
      return refused("limit");
    const owner = { merchantId, storefrontId, currentName: name };
    if ((await names.getByName(name).claim(owner)) === "taken")
      return refused("taken");
    const previousNames = [
      ...stored.previousNames.filter((previous) => previous !== name),
      ...(stored.name === null ? [] : [stored.name]),
    ];
    await storage.put(key, { name, previousNames });
    for (const previous of previousNames) {
      try {
        await names.getByName(previous).claim(owner);
      } catch (error) {
        log(
          "commerce.shop_name_pointer_failed",
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return set(await read(merchantId, storefrontId));
  };
  return {
    read,
    set: (merchantId, storefrontId, name) => {
      const next = queue.then(() => change(merchantId, storefrontId, name));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

function set(
  shopName: CommerceStorefrontShopNameV1,
): CommerceStorefrontShopNameChangeV1 {
  return {
    schemaVersion: "commerce.storefront-shop-name-change.v1",
    outcome: "set",
    shopName,
  };
}

function refused(
  reason: Extract<
    CommerceStorefrontShopNameChangeV1,
    { outcome: "refused" }
  >["reason"],
): CommerceStorefrontShopNameChangeV1 {
  return {
    schemaVersion: "commerce.storefront-shop-name-change.v1",
    outcome: "refused",
    reason,
  };
}

function storageKey(merchantId: string, storefrontId: string): string {
  return `shop_name:${merchantId}:${storefrontId}`;
}

function parseStoredNames(value: unknown): StoredNames {
  if (
    !isRecord(value) ||
    !(value.name === null || typeof value.name === "string") ||
    !Array.isArray(value.previousNames)
  )
    return { name: null, previousNames: [] };
  return {
    name: value.name,
    previousNames: value.previousNames.filter(
      (previous: unknown): previous is string => typeof previous === "string",
    ),
  };
}

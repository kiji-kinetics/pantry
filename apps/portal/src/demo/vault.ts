import type { VaultEvent, VaultItemView } from "@kiji-kinetics/control-api";
import type { CredentialAccountRecord } from "@kiji-kinetics/control-api/portal/credential-inventory";

import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { LOCATIONS, supplierName } from "./catalogue";
import { DAY, HOUR } from "./clock";
import { demoText } from "./language";
import { DEMO_PERSON } from "./shop";
import { ACCOUNTS, ORGANISATION_ID, ORGANISATION_NAME } from "./workspace";

/*
 * The Vault of the demo shop: the website logins and contact profiles that
 * the agents use, the history of them, and the keys of the connected
 * services. No view carries a secret, as in a real shop.
 */

const TEXT = demoText(
  defineMessages({
    en: {
      orders: (supplier: string) => `${supplier} orders`,
      wholesale: (supplier: string) => `${supplier} wholesale`,
      delivery: "Delivery partner portal",
      invoices: "Invoices",
      address: {
        line1: "2-14-5 Kagurazaka",
        city: "Shinjuku-ku",
        region: "Tokyo",
      },
    },
    ja: {
      orders: (supplier) => `${supplier}の発注`,
      wholesale: (supplier) => `${supplier}の卸売`,
      delivery: "デリバリーパートナーのポータル",
      invoices: "請求書",
      address: { line1: "神楽坂2-14-5", city: "新宿区", region: "東京都" },
    },
  }),
);

/** An item or event ID is 32 hex characters; the demo counts them. */
function hexId(prefix: string, index: number): string {
  return `${prefix}${index.toString(16)}`.padEnd(32, "0");
}

function login(
  index: number,
  label: string,
  origins: readonly string[],
  username: string,
  addedDays: number,
  passwordDays = addedDays,
): VaultItemView {
  const now = Date.now();
  return {
    kind: "website_login",
    itemId: hexId("a", index),
    store: "pantry",
    label,
    origins: [...origins],
    username,
    revision: passwordDays === addedDays ? 1 : 2,
    createdAt: now - addedDays * DAY,
    updatedAt: now - passwordDays * DAY,
    passwordUpdatedAt: now - passwordDays * DAY,
  };
}

function contact(
  index: number,
  label: string,
  email: string,
  taxRegistrationNumber: string | null,
): VaultItemView {
  const at = Date.now() - 150 * DAY;
  return {
    kind: "contact_profile",
    itemId: hexId("b", index),
    store: "pantry",
    label,
    contact: {
      fullName: DEMO_PERSON.displayName,
      company: ORGANISATION_NAME,
      email,
      phone: "+81 3-5550-0142",
      address: {
        line1: TEXT.address.line1,
        line2: null,
        city: TEXT.address.city,
        region: TEXT.address.region,
        postalCode: "162-0825",
        country: "JP",
      },
      taxRegistrationNumber,
    },
    revision: 1,
    createdAt: at,
    updatedAt: at,
  };
}

function items(): readonly VaultItemView[] {
  return [
    login(
      1,
      TEXT.orders(supplierName("hinata_dairy")),
      ["https://orders.hinata-dairy.example"],
      "orders@demo.example",
      140,
      6,
    ),
    login(
      2,
      TEXT.wholesale(supplierName("komorebi_mills")),
      ["https://wholesale.komorebi-mills.example"],
      "orders@demo.example",
      96,
    ),
    login(
      3,
      supplierName("orizuru_packaging"),
      ["https://shop.orizuru-packaging.example"],
      "hello@demo.example",
      61,
      20,
    ),
    login(
      4,
      TEXT.delivery,
      [
        "https://merchant.delivery-partner.example",
        "https://restaurant.delivery-partner.example",
      ],
      "cafe@demo.example",
      33,
    ),
    contact(1, LOCATIONS.shop.name, "hello@demo.example", null),
    contact(2, TEXT.invoices, "accounts@demo.example", "T1234567890123"),
  ];
}

function events(): readonly VaultEvent[] {
  const now = Date.now();
  const [dairy, mills, packaging, delivery, shop, invoices] = items();
  const event = (
    index: number,
    kind: VaultEvent["kind"],
    item: VaultItemView | undefined,
    at: number,
  ): VaultEvent => ({
    eventId: hexId("e", index),
    kind,
    itemId: item?.itemId ?? null,
    itemLabel: item?.label ?? null,
    store: "pantry",
    at,
  });
  return [
    event(1, "sign_in_replaced", dairy, now - 6 * DAY),
    event(2, "sign_in_replaced", packaging, now - 20 * DAY),
    event(3, "item_added", delivery, now - 33 * DAY),
    event(4, "item_edited", invoices, now - 48 * DAY),
    event(5, "item_added", packaging, now - 61 * DAY),
    event(6, "item_added", mills, now - 96 * DAY),
    event(7, "item_added", dairy, now - 140 * DAY),
    event(8, "item_added", shop, now - 150 * DAY),
  ];
}

const AUTH_MODES: Readonly<Record<string, string>> = {
  slack: "shared_pantry_app",
  whatsapp: "webhook_secret",
  square: "api_key",
};

/** The key that each connected service stored, with no secret in it. */
function credentialAccounts(): readonly CredentialAccountRecord[] {
  const now = Date.now();
  return ACCOUNTS.map(({ provider, displayName }, index) => {
    const storedAt = now - (120 - index * 22) * DAY;
    // The shop connected Square again last week.
    const rotatedAt = provider === "square" ? now - 7 * DAY : null;
    const generation = rotatedAt === null ? 1 : 2;
    return {
      integrationAccountId: `account_demo_${provider}`,
      provider,
      environment: "development",
      displayName,
      lifecycle: "active",
      isDefaultForProvider: true,
      createdAt: storedAt,
      updatedAt: rotatedAt ?? storedAt,
      connection: {
        providerConnectionId: `connection_demo_${provider}`,
        lifecycle: "active",
        authMode: AUTH_MODES[provider] ?? "oauth",
        activeGeneration: generation,
        grantedScopes: [],
      },
      generations: [
        {
          credentialGeneration: generation,
          lifecycle: "active",
          failureCode: null,
          createdAt: rotatedAt ?? storedAt,
          activatedAt: (rotatedAt ?? storedAt) + HOUR,
          supersededAt: null,
          revokedAt: null,
          vault: {
            status: "active",
            keyVersion: "v1",
            storedAt,
            rotatedAt,
            revokedAt: null,
          },
        },
      ],
      webhooks: [],
      rotations: [],
      revocation: null,
      lastManifestObservationAt: now - 3 * HOUR,
    };
  });
}

export const vaultArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/vault/items":
      return ok({ store: { kind: "pantry" }, items: items() });
    case "/vault/store":
      return ok({ store: { kind: "pantry" } });
    case "/vault/events":
      return ok({ events: events() });
    case "/credentials":
      return {
        status: 200,
        body: {
          kind: "success",
          schema_version: "pantry.credential-inventory.v1",
          inventory: {
            organisationId: ORGANISATION_ID,
            accounts: credentialAccounts(),
          },
        },
      };
    default:
      return null;
  }
};

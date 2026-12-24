import {
  listAttributedVaultEvents,
  listVaultStoreItems,
  VAULT_EVENT_LIMIT,
} from "@kiji-kinetics/authority/credential-vault/index";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";

const ITEMS = 100;
const STORE = oneOf(["pantry", "onepassword"]);

/** What the Vault holds: the name, the kind and the state of each item. */
export const vaultItemsRead = defineRead({
  id: "vault_items.read",
  title: { en: "Vault items", ja: "Vaultの項目" },
  description:
    "Read which sign-ins and contact cards the Vault of the shop holds, by name, kind and last change. It never gives a user name, a password, a website or a contact detail: a person reads these on the Vault page. store says where new items go: Pantry or a 1Password vault. reachable false means that 1Password did not answer now, so its items are missing from the list. Its itemId goes into vault_events_read.",
  words: {
    en: "vault, saved passwords, do we have a login for, supplier website login, 1Password, saved sign-ins, contact card, when was the password changed",
    ja: "Vault、保存したパスワード、ログインは保存してありますか、仕入先のサイトのログイン、1Password、連絡先カード、パスワードはいつ変えましたか",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "vault_items", id: null }),
  view: Type.Object({
    store: Type.Object({
      kind: STORE,
      name: orNull(writtenText("member", 200)),
      connectedAt: orNull(ISO_TIME),
      reachable: Type.Boolean(),
    }),
    ...boundedList(
      "items",
      Type.Object({
        itemId: RECORD_ID,
        name: writtenText("member", 80),
        kind: oneOf(["website_login", "contact_profile"]),
        store: STORE,
        createdAt: ISO_TIME,
        changedAt: ISO_TIME,
        /** Null for a contact card, which has no password. */
        passwordChangedAt: orNull(ISO_TIME),
      }),
      ITEMS,
    ),
  }),
  run: async ({ env, scope }: ReadContext<Env>) => {
    const { store, items } = await listVaultStoreItems({ env, scope });
    return {
      kind: "found",
      view: {
        store:
          store.kind === "pantry"
            ? {
                kind: store.kind,
                name: null,
                connectedAt: null,
                reachable: true,
              }
            : {
                kind: store.kind,
                name: store.vaultTitle,
                connectedAt: isoTime(store.connectedAt),
                reachable: store.reachable,
              },
        items: items.map((item) => ({
          itemId: item.itemId,
          name: item.label,
          kind: item.kind,
          store: item.store,
          createdAt: isoTime(item.createdAt),
          changedAt: isoTime(item.updatedAt),
          passwordChangedAt:
            item.kind === "website_login"
              ? isoTime(item.passwordUpdatedAt)
              : null,
        })),
        more: items.length > ITEMS,
      },
    };
  },
});

/** Who changed what in the Vault. */
export const vaultEventsRead = defineRead({
  id: "vault_events.read",
  title: { en: "Vault changes", ja: "Vaultの変更" },
  description:
    "Read the last changes of the Vault, or of one item: what happened, when and by whom, the newest first. sign_in_replaced means that a person saved a new user name or password. itemId comes from vault_items_read; null gives the changes of the whole Vault, also of removed items. person is null when they left the shop. It never gives a value that was saved.",
  words: {
    en: "who changed the password, who removed the login, vault history, who added the sign-in, when did we connect 1Password, vault changes",
    ja: "パスワードを変えたのは誰ですか、ログインを消した人、Vaultの履歴、ログインを追加した人、1Passwordをいつ接続しましたか、Vaultの変更",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { itemId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  subject: ({ itemId }) => ({ type: "vault_item", id: itemId }),
  view: Type.Object(
    boundedList(
      "events",
      Type.Object({
        kind: oneOf([
          "item_added",
          "item_edited",
          "sign_in_replaced",
          "item_removed",
          "item_moved",
          "store_connected",
          "store_disconnected",
        ]),
        itemId: orNull(RECORD_ID),
        name: orNull(writtenText("member", 80)),
        store: STORE,
        person: orNull(writtenText("member", 200)),
        at: ISO_TIME,
      }),
      VAULT_EVENT_LIMIT,
    ),
  ),
  run: async ({ env, scope }: ReadContext<Env>, input) => {
    const [events, members] = await Promise.all([
      listAttributedVaultEvents(scope, input.itemId),
      listOrganisationMembers({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
    ]);
    if (input.itemId !== null && events.length === 0) {
      // An item that came from 1Password itself has no event.
      const { store, items } = await listVaultStoreItems({ env, scope });
      if (!items.some(({ itemId }) => itemId === input.itemId))
        return {
          kind:
            store.kind === "onepassword" && !store.reachable
              ? "unavailable"
              : "missing",
        };
    }
    const people = new Map<string, string>(
      members.map(({ userId, displayName }) => [userId, displayName]),
    );
    return {
      kind: "found",
      view: {
        events: events.map(({ event, actorUserId }) => ({
          kind: event.kind,
          itemId: event.itemId,
          name: event.itemLabel,
          store: event.store,
          person: people.get(actorUserId) ?? null,
          at: isoTime(event.at),
        })),
        more: events.length === VAULT_EVENT_LIMIT,
      },
    };
  },
});

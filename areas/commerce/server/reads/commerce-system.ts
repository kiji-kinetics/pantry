import { readCommerceSystemSyncStatus } from "@kiji-kinetics/area-commerce-contract/server/system-readiness";
import { resolveOrganisationCommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { listCommerceCapabilityActivations } from "../data/commerce-capability-activation";

/** The commerce system of the shop, as Settings shows it. */
export const commerceSystemRead = defineRead({
  id: "commerce_system.read",
  title: { en: "The commerce system", ja: "販売システムの状態" },
  description:
    "Read which commerce system the shop uses and if Pantry is up to date with it. system null: the shop has not set one up, so it has no catalog, no orders and no Register. sync ready: up to date; syncing: the first read has not finished; delayed: Pantry is behind since lastSyncedAt. onlineShop and core: null means that nobody turned the feature on or off, so it follows the system.",
  words: {
    en: "is the shop connected, is checkout working, commerce setup, last sync, are orders arriving, online shop turned on, is Pantry up to date, shop system",
    ja: "販売システム、チェックアウトは動いていますか、最後の同期、注文が届かない、ネットショップは有効ですか、初期設定、連携の状態",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "commerce_system", id: null }),
  view: Type.Object({
    system: orNull(oneOf(["builtin_commerce"])),
    sync: orNull(oneOf(["ready", "syncing", "delayed"])),
    lastSyncedAt: orNull(ISO_TIME),
    core: orNull(oneOf(["configured", "active", "inactive"])),
    onlineShop: orNull(oneOf(["configured", "active", "inactive"])),
  }),
  run: async ({ env, scope, now }: ReadContext<Env>) => {
    const { database: db, organisationId } = scope;
    const system = await resolveOrganisationCommerceSystem({
      db,
      organisationId,
    });
    if (!system.ok)
      return system.error.code === "commerce_system_not_found"
        ? {
            kind: "found",
            view: {
              system: null,
              sync: null,
              lastSyncedAt: null,
              core: null,
              onlineShop: null,
            },
          }
        : { kind: "unavailable" };
    const [sync, activations] = await Promise.all([
      readCommerceSystemSyncStatus({ env, organisationId, now }),
      listCommerceCapabilityActivations({ db, organisationId }),
    ]);
    if (!sync.ok || !activations.ok) return { kind: "unavailable" };
    const stateOf = (capability: "core" | "online_commerce") =>
      activations.value.find((item) => item.capability === capability)
        ?.lifecycle.state ?? null;
    return {
      kind: "found",
      view: {
        system: system.value.kind,
        sync: sync.value.kind,
        lastSyncedAt:
          sync.value.kind === "syncing"
            ? null
            : isoTime(sync.value.lastSyncedAt),
        core: stateOf("core"),
        onlineShop: stateOf("online_commerce"),
      },
    };
  },
});

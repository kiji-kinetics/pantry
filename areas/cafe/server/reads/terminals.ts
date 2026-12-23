import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import {
  readCounterTerminals,
  readTerminalConfiguration,
} from "../counter-terminals";

const COUNTERS = 40;

/** The card terminals of the counters, as the Terminals page shows them. */
export const terminalsRead = defineRead({
  id: "terminals.read",
  title: { en: "Card terminals", ja: "決済端末" },
  description:
    "Read the counters that take cards and what the shop still needs to take cards at a counter. takesCards false says that this counter cannot take a card now: blockedReason, connection (the Square account), paymentsLinked and settingsCurrent say why. places lists each place that has a counter, with terminal false when no terminal stands there. squareAccounts with no location, or an empty list, means that a person must connect Square first. For the last contact of a terminal on the shop gateway, call device_read with its deviceId. A pairing code is only on the Terminals page.",
  words: {
    en: "card reader, Square terminal, can we take cards, card machine, payment terminal not working, which counter, iPad register, contactless, connect Square",
    ja: "決済端末、カードリーダー、カードは使えますか、クレジット決済、端末が動かない、レジのカウンター、スクエア、タッチ決済、iPadレジ",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "terminals", id: null }),
  view: Type.Object({
    /** False: the shop has no commerce system, so it has no counter. */
    commerceSystem: Type.Boolean(),
    environment: orNull(oneOf(["development", "production"])),
    terminals: Type.Object(
      boundedList(
        "counters",
        Type.Object({
          locationId: RECORD_ID,
          place: orNull(writtenText("member", 120)),
          kind: oneOf([
            "sandbox_simulated",
            "paired_physical",
            "lan_gateway_device",
            "square_pos_app",
          ]),
          deviceId: RECORD_ID,
          takesCards: Type.Boolean(),
          blockedReason: orNull(CODE_WORD),
          connection: CODE_WORD,
          paymentsLinked: Type.Boolean(),
          settingsCurrent: Type.Boolean(),
        }),
        COUNTERS,
      ),
    ),
    /** Counters whose record Pantry cannot read; they exist. */
    unreadable: Type.Integer(),
    counterPlaces: Type.Object(
      boundedList(
        "places",
        Type.Object({
          locationId: RECORD_ID,
          place: orNull(writtenText("member", 120)),
          currency: CODE_WORD,
          terminal: Type.Boolean(),
        }),
        COUNTERS,
      ),
    ),
    square: Type.Object(
      boundedList(
        "accounts",
        Type.Object({
          name: writtenText("member", 160),
          locations: Type.Array(writtenText("member", 160), { maxItems: 20 }),
        }),
        10,
      ),
    ),
  }),
  run: async (context: ReadContext<Env>) => {
    const { env, scope, now } = context;
    const [terminals, configuration, merchant] = await Promise.all([
      readCounterTerminals(env, scope, now),
      readTerminalConfiguration(env, scope),
      openMemberMerchant(env, readerOf(context)),
    ]);
    if (configuration.kind === "unavailable") return { kind: "unavailable" };
    const ready = configuration.kind === "ready" ? configuration : null;
    const catalog =
      ready !== null && merchant.ok
        ? await merchant.value.client.readMerchantCatalog(ready.merchantId)
        : null;
    if (catalog?.ok === false) return { kind: "unavailable" };
    const names = new Map(
      catalog?.value.resources.locations.map(({ id, name }) => [
        String(id),
        name,
      ]),
    );
    const placeOf = (locationId: string) => names.get(locationId) ?? null;
    const withTerminal = new Set(
      terminals.counters.map(({ pantryLocationId }) => pantryLocationId),
    );
    return {
      kind: "found",
      view: {
        commerceSystem: ready !== null,
        environment: ready?.environment ?? null,
        terminals: {
          counters: terminals.counters.map((counter) => ({
            locationId: counter.pantryLocationId,
            place: placeOf(counter.pantryLocationId),
            kind: counter.assignment.targetKind,
            deviceId: counter.assignment.deviceId,
            takesCards:
              counter.blockedReason === null &&
              counter.paymentsLinked &&
              counter.credentialHealth === "active" &&
              counter.assignment.capabilityCurrent,
            blockedReason: counter.blockedReason,
            connection: counter.credentialHealth,
            paymentsLinked: counter.paymentsLinked,
            settingsCurrent: counter.assignment.capabilityCurrent,
          })),
          more: false,
        },
        unreadable: terminals.unreadableAssignments,
        counterPlaces: {
          places: (ready?.pantryLocations ?? []).map((location) => ({
            locationId: location.pantryLocationId,
            place: placeOf(location.pantryLocationId),
            currency: location.currency,
            terminal: withTerminal.has(location.pantryLocationId),
          })),
          more: false,
        },
        square: {
          accounts: (ready?.squareAccounts ?? []).map((account) => ({
            name: account.displayName,
            locations: account.locations.map(({ displayName }) => displayName),
          })),
          more: false,
        },
      },
    };
  },
});

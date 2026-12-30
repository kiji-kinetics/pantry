import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  CAFE_MENU_ID,
  CAFE_STOREFRONT_ID,
  planCafeMenu,
  publishedCafeMenu,
  type CafeMenuDefinition,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { priceChangeText } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { executeCafeMenuPublication } from "@kiji-kinetics/area-cafe-contract/server/menu-publication-executor";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { MENU_HOUR_DAYS } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { cardText } from "@kiji-kinetics/operations/card-text";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { MENU_LANGUAGES } from "@kiji-kinetics/std/language";
import { Type, type Static } from "typebox";

/**
 * The publication of the café menu (Plan 40B), as an operation (FND-12). The
 * shared menu draft at one revision becomes the menu that buyers order from.
 * An operator asks for it, on the Menu Designer page or through the agent, and
 * an owner or an admin decides it. The press of an owner or an admin on the
 * page is that decision.
 */

const RECORD_ID = "^[A-Za-z0-9_:.-]{1,200}$";
// The end of a day is 24:00.
const CLOCK = "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$";

const money = Type.Object(
  {
    amountMinor: Type.Integer({ minimum: 0 }),
    currency: Type.String({ pattern: "^[A-Z]{3}$" }),
  },
  { additionalProperties: false },
);

const hoursInput = Type.Union([
  // The menu keeps the serving hours that it has.
  Type.Object({ kind: Type.Literal("keep") }, { additionalProperties: false }),
  Type.Object(
    { kind: Type.Literal("always") },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Literal("schedule"),
      timeZone: Type.String({ pattern: "^[A-Za-z0-9_+/-]{1,64}$" }),
      slots: Type.Array(
        Type.Object(
          {
            days: Type.Array(oneOf(MENU_HOUR_DAYS), {
              minItems: 1,
              maxItems: 7,
            }),
            startsAt: Type.String({ pattern: CLOCK }),
            endsAt: Type.String({ pattern: CLOCK }),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 21 },
      ),
    },
    { additionalProperties: false },
  ),
]);

const publishInput = Type.Object(
  {
    documentRevision: Type.Integer({ minimum: 1 }),
    hours: hoursInput,
  },
  { additionalProperties: false },
);

const publishOutcome = Type.Object(
  {
    menuId: Type.String({ pattern: RECORD_ID }),
    /** The revision of the menu that buyers see now. */
    revision: Type.Integer({ minimum: 1 }),
    entries: Type.Integer({ minimum: 0 }),
    documentRevision: Type.Integer({ minimum: 1 }),
    /** How many texts a buyer reads in the source language, by language. */
    sourceTexts: Type.Array(
      Type.Object(
        {
          language: oneOf(MENU_LANGUAGES),
          count: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
    ),
    /** Each changed or new option price. The draft has the names. */
    priceChanges: Type.Array(
      Type.Object(
        {
          groupId: Type.String({ pattern: RECORD_ID }),
          optionId: Type.String({ pattern: RECORD_ID }),
          before: Type.Union([money, Type.Null()]),
          after: money,
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

type PublishInput = Static<typeof publishInput>;
type PublishOutcome = Static<typeof publishOutcome>;
type Validity = CafeMenuDefinition["validity"];

type PublishRefusal =
  | "menu_draft_changed"
  | "menu_draft_empty"
  | "menu_items_not_sellable"
  | "cafe_storefront_missing"
  | "menu_option_stock_invalid"
  | "menu_hours_invalid"
  | "menu_publication_conflict"
  | "menu_options_refused"
  | "menu_publication_refused";

const LABELS = {
  items: { en: "Items on the menu", ja: "メニューの商品数" },
  added: { en: "New on the menu", ja: "メニューに追加" },
  removed: { en: "Off the menu", ja: "メニューから削除" },
  prices: { en: "Option prices", ja: "オプションの価格" },
  hours: { en: "Serving hours", ja: "提供時間" },
} as const satisfies Readonly<Record<string, Words>>;

const ALL_DAY: Words = { en: "All day", ja: "終日" };

export const cafeMenuPublish = defineOperation({
  id: "cafe_menu.publish",
  title: { en: "Publish the café menu", ja: "カフェメニューを公開" },
  description:
    "Put the shared menu draft live: the order page, the Register and each screen then show it. " +
    "Give documentRevision from your latest menu_draft_read or menu_draft_edit result; a draft that changed after that read is refused, so read it again. hours: kind keep, unless the person names new serving hours. " +
    "Each item is checked against the stock of the shop now, and a refusal names each item that the café cannot sell. " +
    "An owner or an admin decides the publication on its card, which names what goes on and off the menu. A person with a lower role can ask and cannot answer the card. Never say that the menu is live before the card is allowed.",
  input: publishInput,
  outcome: publishOutcome,
  refusals: {
    menu_draft_changed: {
      status: 409,
      words: {
        en: "The menu draft changed after it was read. Nothing was published.",
        ja: "読み込み後にメニューの下書きが変更されました。公開していません。",
      },
      agent:
        "Call menu_draft_read, tell the person what is new, and ask for the publication again with the new documentRevision.",
    },
    menu_draft_empty: {
      status: 422,
      words: {
        en: "The menu has no items. Nothing was published.",
        ja: "メニューに商品がありません。公開していません。",
      },
      agent: "Add an item to the draft first.",
    },
    menu_items_not_sellable: {
      status: 422,
      words: {
        en: "The café cannot sell some items of the draft now: each one needs a listed price and a stock plan. Nothing was published.",
        ja: "下書きの一部の商品は現在販売できません。販売価格と在庫の設定が必要です。公開していません。",
      },
      agent:
        "The detail names the items. Tell the person, or remove them from the draft.",
    },
    cafe_storefront_missing: {
      status: 409,
      words: {
        en: "This shop has no café to publish a menu to.",
        ja: "このショップにはメニューを公開するカフェがありません。",
      },
    },
    menu_option_stock_invalid: {
      status: 409,
      words: {
        en: "The stock change of some options names a stock item that is gone or that uses another unit. Nothing was published.",
        ja: "一部のオプションの在庫設定が、存在しない在庫品目または別の単位を指定しています。公開していません。",
      },
      agent:
        "The detail names the options. Read the stock items with menu_draft_read (stockItems true) and correct each one.",
    },
    menu_hours_invalid: {
      status: 409,
      words: {
        en: "The shop refused these serving hours. Nothing was published.",
        ja: "この提供時間は登録できません。公開していません。",
      },
    },
    menu_publication_conflict: {
      status: 409,
      words: {
        en: "The shop changed while the menu was published. Nothing was published. Try again.",
        ja: "公開の途中でショップの内容が変更されました。公開していません。もう一度お試しください。",
      },
      agent: "Call the tool one more time.",
    },
    menu_options_refused: {
      status: 409,
      words: {
        en: "The shop refused an option group of the draft. Nothing was published.",
        ja: "下書きのオプショングループが登録できません。公開していません。",
      },
    },
    menu_publication_refused: {
      status: 409,
      words: {
        en: "The shop refused this menu. Nothing was published.",
        ja: "このメニューは公開できません。公開していません。",
      },
    },
  },
  subject: (_, outcome) => ({
    type: "cafe_menu",
    id: outcome?.menuId ?? CAFE_MENU_ID,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    // Buyers order from the menu, so an owner or an admin decides it.
    decideRole: "admin",
    readRole: "viewer",
  },
  // A revision and hours: the text of the menu is in the draft already.
  content: {
    scope: "cafe:menu",
    reaches: "organisation",
    readers: "asker",
  },
  level: 3,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "menu_publication_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<PublishRefusal>> => {
    const planned = await planPublication(context, input);
    if (planned === null) throw new Error("Commerce gave no café menu plan");
    if (planned.kind === "refused") return planned;
    const { plan, draft, before, validity } = planned;
    const names = new Map(
      draft.items.map((item) => [item.id, item.displayName] as const),
    );
    const added = plan.addedEntryIds.map((id) => names.get(id) ?? id);
    const facts: OperationFact[] = [
      {
        label: LABELS.items,
        before: before === undefined ? "0" : String(before.entries.length),
        after: String(plan.menu.entries.length),
      },
    ];
    // A name is text of a person, so it is in the value of its line.
    if (added.length > 0)
      facts.push({
        label: LABELS.added,
        before: null,
        after: cardText(added.join(", ")),
        written: true,
      });
    if (plan.removedNames.length > 0)
      facts.push({
        label: LABELS.removed,
        before: null,
        after: cardText(plan.removedNames.join(", ")),
        written: true,
      });
    if (plan.priceChanges.length > 0)
      facts.push({
        label: LABELS.prices,
        before: null,
        after: cardText(plan.priceChanges.map(priceChangeText).join("; ")),
        written: true,
      });
    if (input.hours.kind !== "keep")
      facts.push({
        label: LABELS.hours,
        before: hoursText(before?.validity ?? { kind: "always" }),
        after: hoursText(validity),
      });
    return { kind: "card", facts };
  },
  say: {
    en: ({ revision, entries }) =>
      `The café menu is live with ${String(entries)} ${entries === 1 ? "item" : "items"} (revision ${String(revision)}).`,
    ja: ({ revision, entries }) =>
      `カフェメニューを公開しました（${String(entries)}品、リビジョン${String(revision)}）。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<PublishOutcome, PublishRefusal>> => {
    const planned = await planPublication(context, input);
    if (planned === null) return { kind: "unavailable" };
    if (planned.kind === "refused") return planned;
    const { merchant, stock, plan, validity, organisation } = planned;
    const { expectedMenuRevision } = plan;
    // The same call on the same menu replays in Commerce.
    const idempotencyKey = `menu_publication_${(
      await sha256Hex(
        `${context.key}:${String(input.documentRevision)}:${String(expectedMenuRevision ?? 0)}`,
      )
    ).slice(0, 32)}`;
    // Plan 108: the changed option groups first, then the menu that pins them.
    const result = await executeCafeMenuPublication(merchant.client, {
      merchantId: merchant.merchantId,
      stock,
      idempotencyKey,
      groupWrites: plan.groupWrites,
      menu: { ...plan.menu, validity },
      expectedMenuRevision,
    });
    switch (result.kind) {
      case "unavailable":
        // A write got no answer: the gate records "not known".
        throw new Error("Commerce did not confirm the menu publication");
      // Plan 108 phase 3: a stock effect that names a gone item or another unit.
      case "option_stock_invalid":
        return refused("menu_option_stock_invalid", {
          options: result.options,
        });
      case "rejected":
        return refused(
          "field" in result.error && result.error.field === "menu.validity"
            ? "menu_hours_invalid"
            : result.error.code === "stale_merchant_revision" ||
                result.error.code === "stale_resource_revision"
              ? "menu_publication_conflict"
              : result.step === "group"
                ? "menu_options_refused"
                : "menu_publication_refused",
          { reason: result.error.code },
        );
      case "published":
        break;
    }
    // The screens of the shop show the new menu now; the event of Commerce
    // follows. A lost signal costs the screens a later read.
    await organisation
      .signalMenuScreens({ organisationId: context.scope.organisationId })
      .catch(() => null);
    return {
      kind: "done",
      outcome: {
        menuId: CAFE_MENU_ID,
        revision: (expectedMenuRevision ?? 0) + 1,
        entries: plan.menu.entries.length,
        documentRevision: input.documentRevision,
        sourceTexts: MENU_LANGUAGES.flatMap((language) => {
          const count = plan.sourceTextCounts[language];
          return count === undefined ? [] : [{ language, count }];
        }),
        priceChanges: plan.priceChanges.map(
          ({ groupId, optionId, before, after }) => ({
            groupId,
            optionId,
            before,
            after,
          }),
        ),
      },
    };
  },
});

type StepContext = OperationCardContext<Env>;

/**
 * The menu that the draft makes at this revision, checked against the stock of
 * the shop now. Null: Commerce or the draft gave no answer, and nothing
 * changed.
 */
async function planPublication(context: StepContext, input: PublishInput) {
  const { env, scope, now } = context;
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: scope.organisationId,
    now,
  });
  const [stored, storefront, snapshot] = await Promise.all([
    organisation.readMenuDraft({ organisationId: scope.organisationId }),
    merchant.client.readStorefront(merchant.merchantId, CAFE_STOREFRONT_ID),
    merchant.client.readStockSnapshot(merchant.merchantId),
  ]);
  if (!stored.ok || !snapshot.ok) return null;
  // Another editor may have changed the menu since the person looked at it.
  if (stored.value.revision !== input.documentRevision)
    return refusedPlan("menu_draft_changed", {
      documentRevision: stored.value.revision,
    });
  if (!storefront.ok || storefront.value.fulfillment.kind !== "pickup")
    return refusedPlan("cafe_storefront_missing");
  const { draft } = stored.value;
  const stock = snapshot.value;
  const plan = planCafeMenu(draft, stock, {
    salesChannelId: storefront.value.salesChannelId,
    locationId: storefront.value.fulfillment.locationId,
  });
  if (plan.kind === "empty") return refusedPlan("menu_draft_empty");
  if (plan.kind === "not_sellable")
    return refusedPlan("menu_items_not_sellable", { items: plan.items });
  const { hours } = input;
  const validity: Validity =
    hours.kind === "keep"
      ? plan.menu.validity
      : hours.kind === "always"
        ? { kind: "always" }
        : {
            kind: "schedule",
            timeZone: hours.timeZone,
            slots: hours.slots.map((slot) => ({
              days: [...slot.days],
              startsAt: slot.startsAt,
              endsAt: slot.endsAt,
            })),
          };
  return {
    kind: "ready",
    merchant,
    organisation,
    stock,
    draft,
    plan,
    validity,
    before: publishedCafeMenu(stock),
  } as const;
}

function refusedPlan(
  code: PublishRefusal,
  detail?: Parameters<typeof refused>[1],
): OperationRefused<PublishRefusal> {
  return refused(code, detail);
}

/** The serving hours of a menu in one line, on the clock of the shop. */
function hoursText(validity: Validity): Words | string {
  if (validity.kind !== "schedule") return ALL_DAY;
  return validity.slots
    .map((slot) => `${slot.days.join(" ")} ${slot.startsAt}–${slot.endsAt}`)
    .join("; ");
}

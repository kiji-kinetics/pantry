import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  JEV_FEATURE_WORDS,
  JEV_MODE_WORDS,
  parseJevFeaturesView,
  type JevFeature,
  type JevFeatureCommand,
  type JevFeaturesView,
  type JevRelatedCasesMode,
} from "@kiji-kinetics/control-api/portal/jev-features";
import type { Env } from "@kiji-kinetics/kernel/env";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { assertNever } from "@kiji-kinetics/std";
import { Type } from "typebox";

const FEATURE = oneOf([
  "mail_classification",
  "related_cases",
  "screen_relevance",
] as const satisfies readonly JevFeature[]);
const MODE = oneOf(["shadow", "metadata_only"] as const);
const SEEN_MODE = oneOf([
  "shadow",
  "metadata_only",
  "party_context",
] as const satisfies readonly JevRelatedCasesMode[]);
const LIMIT = Type.Integer({ minimum: 0 });
const MOST_MAILBOXES = 20;

const LABELS = {
  feature: { en: "Jev feature", ja: "Jevの機能" },
  state: { en: "Switch", ja: "スイッチ" },
  mode: { en: "Mode", ja: "モード" },
  sends: { en: "TypeSafe gets", ja: "TypeSafeに送るデータ" },
  paidUse: { en: "Paid use of Jev", ja: "Jevの有料利用" },
  limit: { en: "Most for each month", ja: "月の上限額" },
} as const satisfies Readonly<Record<string, Words>>;

const ON: Words = { en: "on", ja: "オン" };
const OFF: Words = { en: "off", ja: "オフ" };
const NOTHING_NEW: Words = {
  en: "nothing new",
  ja: "新しいデータは送りません",
};

const onOff = (on: boolean): Words => (on ? ON : OFF);

const JEV_STEP = {
  content: {
    scope: "organisation:jev",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
  readBack: "jev_features_read",
} as const;

type StepContext = OperationCardContext<Env>;

async function jevActor({ env, scope, now }: StepContext) {
  return requireActiveOrganisationActor({
    env,
    organisationId: scope.organisationId,
    now,
  });
}

async function readJev(context: StepContext): Promise<JevFeaturesView> {
  const actor = await jevActor(context);
  const read = await actor.readJevFeatures({
    organisationId: context.scope.organisationId,
  });
  if (!read.ok)
    throw new Error(`The Jev settings are closed: ${read.error.code}`);
  return parseJevFeaturesView(read.value);
}

const FEATURE_REFUSALS = {
  jev_feature_invalid: {
    status: 422,
    words: {
      en: "Only Related Cases has a mode, and only while it is on. Nothing changed.",
      ja: "モードがあるのは、オンにした「関連するケース」だけです。変更していません。",
    },
    agent: "Send mode null for the other features, and to turn a feature off.",
  },
  jev_key_unavailable: {
    status: 409,
    words: {
      en: "Set a TypeSafe key that works on the Integrations page first. Nothing changed.",
      ja: "先に「連携」ページで、使えるTypeSafeのキーを設定してください。変更していません。",
    },
    agent: "Tell the person. No tool takes a key.",
  },
  jev_feature_source_unavailable: {
    status: 409,
    words: {
      en: "Connect a Gmail mailbox on the Integrations page first. Nothing changed.",
      ja: "先に「連携」ページでGmailのメールボックスを接続してください。変更していません。",
    },
    agent: "Tell the person. No tool connects a mailbox.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type FeatureRefusal = keyof typeof FEATURE_REFUSALS;

type FeatureState = Readonly<{
  enabled: boolean;
  mode: JevRelatedCasesMode | null;
}>;

type FeatureInput = Readonly<{
  feature: JevFeature;
  enabled: boolean;
  mode: "shadow" | "metadata_only" | null;
}>;

type FeatureSet = Readonly<{
  feature: JevFeature;
  enabled: boolean;
  changed: boolean;
  before: FeatureState;
}>;

function featureState(
  view: JevFeaturesView,
  feature: JevFeature,
): FeatureState {
  switch (feature) {
    case "mail_classification":
      return { enabled: view.mailClassification.enabled, mode: null };
    case "related_cases":
      return {
        enabled: view.relatedCases.enabled,
        mode: view.relatedCases.mode,
      };
    case "screen_relevance":
      return { enabled: view.screenRelevance.enabled, mode: null };
    default:
      return assertNever(feature);
  }
}

function coversEachMailbox(
  { mailClassification: { mailboxes }, relatedCases }: JevFeaturesView,
  feature: JevFeature,
): boolean {
  if (feature === "mail_classification")
    return mailboxes.every(({ covered }) => covered);
  return (
    feature !== "related_cases" ||
    relatedCases.sourceCount >= Math.min(mailboxes.length, MOST_MAILBOXES)
  );
}

function isSet(
  view: JevFeaturesView,
  { feature, enabled, mode }: FeatureInput,
): boolean {
  const state = featureState(view, feature);
  return (
    state.enabled === enabled &&
    (!enabled ||
      ((mode === null || mode === state.mode) &&
        coversEachMailbox(view, feature)))
  );
}

function featureCommand({
  feature,
  enabled,
  mode,
}: FeatureInput): JevFeatureCommand {
  return feature === "related_cases" && mode !== null
    ? { feature, enabled, mode }
    : { feature, enabled };
}

const modeWords = (mode: JevRelatedCasesMode | null): Words | null =>
  mode === null ? null : JEV_MODE_WORDS[mode];

function featureFacts(
  before: FeatureState,
  { feature, enabled, mode }: FeatureInput,
): readonly OperationFact[] {
  const { title, sends } = JEV_FEATURE_WORDS[feature];
  return [
    { label: LABELS.feature, before: null, after: title },
    {
      label: LABELS.state,
      before: onOff(before.enabled),
      after: onOff(enabled),
    },
    ...(mode === null
      ? []
      : [
          {
            label: LABELS.mode,
            before: modeWords(before.mode),
            after: modeWords(mode),
          },
        ]),
    {
      label: LABELS.sends,
      before: null,
      after: enabled ? sends : NOTHING_NEW,
    },
  ];
}

export const jevFeatureSet = defineOperation({
  id: "jev_feature.set",
  title: { en: "Change a Jev switch", ja: "Jevのスイッチを変更" },
  description:
    "Turn one Jev feature on or off, as Settings › Jev does. feature is mail_classification (sorts each new email against the mail rules), related_cases (suggests open Cases for new email) or screen_relevance (finds the part of the screen that a chat question is about). " +
    "mode is only for related_cases while it is on: metadata_only shows suggestions, shadow only measures; null keeps the mode. A feature that is on sends new data to TypeSafe: the card names it. Turn on again adds a mailbox that was connected later. jev_features_read gives the switches of today. Only when the person asks.",
  words: {
    en: "turn on Jev, turn off mail sorting, stop the mail classification, related cases suggestions, screen relevance switch, measure only",
    ja: "Jevをオンにする、メールの分類を止める、関連するケースの提案、画面の関連箇所、測定のみ",
  },
  ...JEV_STEP,
  input: Type.Object(
    { feature: FEATURE, enabled: Type.Boolean(), mode: orNull(MODE) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      feature: FEATURE,
      enabled: Type.Boolean(),
      changed: Type.Boolean(),
      before: Type.Object(
        { enabled: Type.Boolean(), mode: orNull(SEEN_MODE) },
        { additionalProperties: false },
      ),
    },
    { additionalProperties: false },
  ),
  check: ({ feature, enabled, mode }) =>
    mode !== null && (feature !== "related_cases" || !enabled)
      ? "jev_feature_invalid"
      : null,
  refusals: FEATURE_REFUSALS,
  subject: ({ feature }) => ({ type: "jev_feature", id: feature }),
  authority: {
    capability: CAPABILITY_KEYS.jevFeaturesManage,
    role: "admin",
    readRole: "viewer",
  },
  level: 2,
  undo: {
    kind: "operation",
    id: "jev_feature.set",
    input: ({ feature, mode }, { enabled, before }) =>
      before.mode === "party_context" ||
      (before.enabled === enabled && mode === null)
        ? null
        : {
            feature,
            enabled: before.enabled,
            mode: before.enabled ? before.mode : null,
          },
  },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<FeatureRefusal, FeatureSet>> => {
    const view = await readJev(context);
    const { feature, enabled } = input;
    const before = featureState(view, feature);
    const facts = featureFacts(before, input);
    if (isSet(view, input))
      return {
        kind: "unchanged",
        facts,
        outcome: { feature, enabled, changed: false, before },
      };
    if (enabled && !view.keyAvailable) return refused("jev_key_unavailable");
    if (
      enabled &&
      feature !== "screen_relevance" &&
      view.mailClassification.mailboxes.length === 0
    )
      return refused("jev_feature_source_unavailable");
    return { kind: "card", facts };
  },
  say: {
    en: ({ feature, enabled, changed }) =>
      `${JEV_FEATURE_WORDS[feature].title.en} ${changed ? "is" : "was already"} ${onOff(enabled).en}.`,
    ja: ({ feature, enabled, changed }) =>
      changed
        ? `「${JEV_FEATURE_WORDS[feature].title.ja}」を${onOff(enabled).ja}にしました。`
        : `「${JEV_FEATURE_WORDS[feature].title.ja}」はすでに${onOff(enabled).ja}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<FeatureSet, FeatureRefusal>> => {
    const view = await readJev(context);
    const { feature, enabled } = input;
    const before = featureState(view, feature);
    if (isSet(view, input))
      return {
        kind: "done",
        outcome: { feature, enabled, changed: false, before },
      };
    const actor = await jevActor(context);
    const changed = await actor.manageJevFeature({
      organisationId: context.scope.organisationId,
      actorId: context.actor.member.userId,
      body: featureCommand(input),
    });
    return changed.ok
      ? {
          kind: "done",
          outcome: { feature, enabled, changed: true, before },
        }
      : notChanged(FEATURE_REFUSALS, changed.error.code);
  },
});

function notChanged<Refusal extends string>(
  refusals: Readonly<Record<Refusal, OperationRefusal>>,
  code: string,
): OperationRefused<Refusal> | Readonly<{ kind: "unavailable" }> {
  const isKnown = (value: string): value is Refusal =>
    Object.hasOwn(refusals, value);
  return isKnown(code) ? refused(code) : { kind: "unavailable" };
}

const PAID_USE_REFUSALS = {
  jev_paid_use_invalid: {
    status: 422,
    words: {
      en: "The plan does not allow that spending limit. Nothing changed.",
      ja: "その上限額はプランで設定できません。変更していません。",
    },
    agent:
      "jev_features_read gives the highest limit of the plan. Ask the person for a limit up to it.",
  },
  jev_paid_use_closed: {
    status: 409,
    words: {
      en: "Paid Jev use is not open yet. It opens when Kiji Pantry billing starts. Nothing changed.",
      ja: "Jevの有料利用はまだ始まっていません。Kiji Pantryの請求が始まると利用できます。変更していません。",
    },
  },
  jev_payment_setup_required: {
    status: 409,
    words: {
      en: "Set up payment in Settings › Billing first. Nothing changed.",
      ja: "先に「設定 › 請求」で支払いを設定してください。変更していません。",
    },
    agent: "Tell the owner. No tool takes a card.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type PaidUseRefusal = keyof typeof PAID_USE_REFUSALS;

type PaidUseState = Readonly<{ enabled: boolean; spendingLimitMinor: number }>;

type PaidUseSet = PaidUseState &
  Readonly<{ changed: boolean; before: PaidUseState }>;

type PaidUsePlan = Readonly<{
  before: PaidUseState;
  after: PaidUseState;
  changed: boolean;
  stop: PaidUseRefusal | null;
}>;

async function paidUsePlan(
  context: StepContext,
  input: Readonly<{ enabled: boolean; spendingLimitMinor: number | null }>,
): Promise<PaidUsePlan> {
  const { paidUse } = await readJev(context);
  const { enabled, spendingLimitMinor } = paidUse;
  const after = {
    enabled: input.enabled,
    spendingLimitMinor: input.spendingLimitMinor ?? spendingLimitMinor,
  };
  return {
    before: { enabled, spendingLimitMinor },
    after,
    changed:
      after.enabled !== enabled ||
      after.spendingLimitMinor !== spendingLimitMinor,
    stop:
      after.spendingLimitMinor > paidUse.highestSpendingLimitMinor
        ? "jev_paid_use_invalid"
        : after.enabled && !enabled
          ? paidUseIsClosed(paidUse)
          : null,
  };
}

function paidUseIsClosed({
  priced,
  paymentReady,
}: JevFeaturesView["paidUse"]): PaidUseRefusal | null {
  if (!priced) return "jev_paid_use_closed";
  return paymentReady ? null : "jev_payment_setup_required";
}

const limitText = ({ spendingLimitMinor }: PaidUseState) =>
  moneyText(spendingLimitMinor, "USD");

export const jevPaidUseSet = defineOperation({
  id: "jev_paid_use.set",
  title: {
    en: "Change the paid use of Jev",
    ja: "Jevの有料利用を変更",
  },
  description:
    "Turn the paid use of Jev on or off, with the most that the shop pays for it in one month, as Settings › Jev does. With paid use on, Jev continues above the free use of the month and Kiji Pantry bills that use. spendingLimitMinor is in US cents; null keeps the limit of today. At the limit, Jev stops until the next month. " +
    "jev_features_read gives the use of the month and the highest limit. Only the owner decides it. Never suggest an amount: ask for it.",
  words: {
    en: "pay for Jev, Jev free use is used up, raise the Jev limit, spending limit of Jev, stop paid Jev",
    ja: "Jevにお金を払う、Jevの無料分を使い切った、Jevの上限額を上げる、Jevの有料利用を止める",
  },
  ...JEV_STEP,
  input: Type.Object(
    {
      enabled: Type.Boolean(),
      spendingLimitMinor: orNull(
        Type.Integer({ minimum: 1, maximum: 100_000 }),
      ),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      enabled: Type.Boolean(),
      spendingLimitMinor: LIMIT,
      changed: Type.Boolean(),
      before: Type.Object(
        { enabled: Type.Boolean(), spendingLimitMinor: LIMIT },
        { additionalProperties: false },
      ),
    },
    { additionalProperties: false },
  ),
  refusals: PAID_USE_REFUSALS,
  subject: () => ({ type: "jev_paid_use", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.jevFeaturesManage,
    role: "owner",
    readRole: "viewer",
  },
  level: 3,
  undo: {
    kind: "operation",
    id: "jev_paid_use.set",
    input: (_input, { before }) =>
      before.spendingLimitMinor === 0 ? null : before,
  },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<PaidUseRefusal, PaidUseSet>> => {
    const { before, after, changed, stop } = await paidUsePlan(context, input);
    const facts: readonly OperationFact[] = [
      {
        label: LABELS.paidUse,
        before: onOff(before.enabled),
        after: onOff(after.enabled),
      },
      {
        label: LABELS.limit,
        before: limitText(before),
        after: limitText(after),
      },
    ];
    if (!changed)
      return {
        kind: "unchanged",
        facts,
        outcome: { ...after, changed, before },
      };
    return stop === null ? { kind: "card", facts } : refused(stop);
  },
  say: {
    en: (outcome) =>
      `Paid use of Jev ${outcome.changed ? "is" : "was already"} ${onOff(outcome.enabled).en}. The limit is ${limitText(outcome)} a month.`,
    ja: (outcome) =>
      `Jevの有料利用は${outcome.changed ? "" : "すでに"}${onOff(outcome.enabled).ja}です。上限は月${limitText(outcome)}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<PaidUseSet, PaidUseRefusal>> => {
    const { before, after, changed, stop } = await paidUsePlan(context, input);
    if (changed) {
      if (stop !== null) return refused(stop);
      const actor = await jevActor(context);
      const answer = await actor.manageJevPaidUse({
        organisationId: context.scope.organisationId,
        actorId: context.actor.member.userId,
        body: after,
      });
      if (!answer.ok) return notChanged(PAID_USE_REFUSALS, answer.error.code);
    }
    return { kind: "done", outcome: { ...after, changed, before } };
  },
});

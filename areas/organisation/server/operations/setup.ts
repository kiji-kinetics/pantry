import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  activationModelRouteError,
  resolveOrganisationModelRoute,
} from "@kiji-kinetics/agent/models/route";
import { commerceSystemReadiness } from "@kiji-kinetics/area-commerce-contract/server/system-readiness";
import { listSlackOrganisationRouting } from "@kiji-kinetics/authority/slack/installation-store";
import { readProviderResourceNames } from "@kiji-kinetics/connections/data/provider-resource";
import { versionedOperationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import { signalChat } from "@kiji-kinetics/conversation/chat/signals";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseChannelId, parseWorkspaceId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  OVERTAKEN,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRun,
  type Attempt,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { assertNever } from "@kiji-kinetics/std";
import { readOrganisationState } from "@kiji-kinetics/tenancy/data/organisation-lifecycle";
import { lifecycleFenceOf } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-moves";
import { Type } from "typebox";
import {
  ensureCurrentReadiness,
  readSetupChoice,
  selectSetupTemplates,
} from "../data/onboarding";
import {
  LABELS,
  nameFact,
  ORGANISATION_STEP,
  SHOP_STATE,
  STATE_WORDS,
} from "./organisation-step";

type CardContext = OperationCardContext<Env>;
type StepContext = OperationContext<Env>;

const SETUP_STEP = {
  ...ORGANISATION_STEP,
  authority: { ...ORGANISATION_STEP.authority, capability: null },
  humanOnly: "before_live",
} as const;

const ACTIVATION_REFUSALS = {
  shop_state: SHOP_STATE,
  activation_readiness_stale: {
    status: 409,
    words: {
      en: "The setup is not complete yet. Look at the setup steps on the Integrations page. Nothing changed.",
      ja: "設定がまだ完了していません。連携のページで設定の手順を確認してください。変更していません。",
    },
  },
  organisation_model_required: {
    status: 409,
    words: {
      en: "The shop has no AI model that works now. Choose one on the Integrations page. Nothing changed.",
      ja: "今使えるAIモデルがありません。連携のページでモデルを選んでください。変更していません。",
    },
  },
  activation_attempt_in_progress: {
    status: 409,
    words: {
      en: "The start runs already. Wait a minute, then look again.",
      ja: "すでに開始処理中です。1分ほど待ってから確認してください。",
    },
  },
  activation_failed: {
    status: 409,
    words: {
      en: "The start stopped before the end. Your settings are safe. Try again.",
      ja: "開始処理が途中で止まりました。設定は保存されています。もう一度お試しください。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ActivationRefusal = keyof typeof ACTIVATION_REFUSALS;

const ACTIVATED = Type.Object(
  { state: oneOf(["active"] as const), changed: Type.Boolean() },
  { additionalProperties: false },
);
type Activated = Readonly<{ state: "active"; changed: boolean }>;
const ACTIVE_ALREADY: Activated = { state: "active", changed: false };

async function readStart(context: CardContext) {
  const { env, scope, now } = context;
  const { organisationId } = scope;
  const shop = await readOrganisationState(scope);
  if (shop === null) throw new Error("The Organisation has no state");
  const { name, lifecycle } = shop;
  if (lifecycle === "active") return { kind: "active", name } as const;
  if (lifecycle !== "configuring" && lifecycle !== "activating")
    return refused("shop_state");
  const model = await resolveOrganisationModelRoute({
    env,
    organisationId,
    now,
  });
  if (!model.ok)
    return refused("organisation_model_required", {
      reason: activationModelRouteError(model.error.code),
    });
  const readiness = await ensureCurrentReadiness({
    db: scope.database,
    organisationId,
    fence: lifecycleFenceOf(scope),
    now,
    runtimeAdmission: "available",
    commerceSystemReadiness: await commerceSystemReadiness(
      env,
      organisationId,
      now,
    ),
  });
  return readiness?.kind === "ready"
    ? ({ kind: "ready", name, lifecycle, readiness } as const)
    : refused("activation_readiness_stale", {
        blockers: readiness?.blockers.map(({ code }) => code) ?? [],
      });
}

export const organisationActivate = defineOperation({
  ...SETUP_STEP,
  refusals: ACTIVATION_REFUSALS,
  id: "organisation.activate",
  title: { en: "Start the organisation", ja: "組織の利用を開始" },
  description:
    "Finish the setup of the shop and start it: the connected apps, the rules for the agents and the alerts then work. Each setup step must be complete first. A person does this on the Integrations page, before the shop is live.",
  level: 3,
  input: Type.Object({}, { additionalProperties: false }),
  outcome: ACTIVATED,
  undo: { kind: "final" },
  card: async (
    context: CardContext,
  ): Promise<OperationCard<ActivationRefusal, Activated>> => {
    const start = await readStart(context);
    switch (start.kind) {
      case "refused":
        return start;
      case "active":
        return {
          kind: "unchanged",
          facts: [nameFact(start.name)],
          outcome: ACTIVE_ALREADY,
        };
      case "ready":
        return {
          kind: "card",
          facts: [
            nameFact(start.name),
            {
              label: LABELS.state,
              before: STATE_WORDS[start.lifecycle],
              after: STATE_WORDS.active,
            },
          ],
        };
      default:
        return assertNever(start);
    }
  },
  say: {
    en: ({ changed }) =>
      changed ? "The shop is active now." : "The shop was active already.",
    ja: ({ changed }) =>
      changed ? "利用を開始しました。" : "すでに有効です。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<OperationRun<Activated, ActivationRefusal>> => {
    const { env, scope, now } = context;
    const { organisationId } = scope;
    const start = await readStart(context);
    if (start.kind === "refused") return start;
    if (start.kind === "active")
      return { kind: "done", outcome: ACTIVE_ALREADY };
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId,
      now,
    });
    const activated = await organisation.activateOnboarding({
      organisationId,
      readinessVersion: start.readiness.readinessVersion,
      readinessHash: start.readiness.readinessHash,
      mutation: await versionedOperationMutation(
        context,
        "organisation.activation.start",
        input,
      ),
      now,
    });
    if (activated.ok) {
      signalChat(scope, { kind: "organisation" });
      return { kind: "done", outcome: { state: "active", changed: true } };
    }
    const { error } = activated;
    switch (error.code) {
      case "activation_readiness_stale":
        return refused(error.code, { reason: error.detail });
      case "activation_attempt_in_progress":
        return refused(error.code);
      case "activation_state_invalid":
        return refused("shop_state");
      case "organisation_placement_conflict":
        return { kind: "unavailable" };
      case "activation_attempt_corrupt":
        throw new Error(error.code);
      case "activation_interrupted":
      case "activation_policy_failed":
      case "activation_cues_failed":
      case "activation_publish_failed":
        return refused("activation_failed", {
          reason: error.code,
          supportReference: error.supportReference,
        });
      default:
        return assertNever(error);
    }
  },
});

const SLACK_ID = Type.String({ pattern: "^[A-Z][A-Z0-9_]{1,63}$" });

const SETUP_REFUSALS = {
  shop_state: SHOP_STATE,
  setup_finished: {
    status: 409,
    words: {
      en: "The setup has a Slack channel already. Add more channels on the Integrations page, under Slack. Nothing changed.",
      ja: "設定にはすでに Slack のチャンネルがあります。チャンネルの追加は、連携ページの Slack で行ってください。変更していません。",
    },
  },
  communication_connection_missing: {
    status: 409,
    words: {
      en: "This Slack workspace is not connected. Connect Slack on the Integrations page. Nothing changed.",
      ja: "この Slack ワークスペースは接続されていません。連携のページで Slack を接続してください。変更していません。",
    },
  },
  provider_resource_not_accessible: {
    status: 409,
    words: {
      en: "Pantry cannot use this Slack channel. Invite the app to the channel and add the channel on the Integrations page. Nothing changed.",
      ja: "この Slack チャンネルは使えません。チャンネルにアプリを招待し、連携のページで追加してください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type SetupRefusal = keyof typeof SETUP_REFUSALS;
type SetupInput = Readonly<{ workspaceId: string; channelId: string }>;

const SETUP_SAVED = Type.Object(
  { changed: Type.Boolean() },
  { additionalProperties: false },
);
type SetupSaved = Readonly<{ changed: boolean }>;

async function readChannel(
  { env, scope }: Pick<CardContext, "env" | "scope">,
  { workspaceId, channelId }: SetupInput,
) {
  const workspace = (
    await listSlackOrganisationRouting(env.DB, scope.organisationId)
  ).find(
    (each) => each.workspaceId === workspaceId && each.lifecycle === "active",
  );
  if (workspace === undefined)
    return refused("communication_connection_missing");
  if (!workspace.channelDefaults.some((each) => each.channelId === channelId))
    return refused("provider_resource_not_accessible");
  const names = await readProviderResourceNames({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: workspace.integrationAccountId,
    providerResourceIds: [channelId],
  });
  return { kind: "found", name: names.get(channelId) ?? channelId } as const;
}

async function readSetup(context: CardContext, input: SetupInput) {
  const { lifecycle, capabilityProfile, selection } = await readSetupChoice(
    context.scope,
  );
  if (lifecycle !== "configuring" && lifecycle !== "active")
    return refused("shop_state");
  const channel = await readChannel(context, input);
  if (channel.kind === "refused") return channel;
  const saved = selection?.cueTarget ?? null;
  const same =
    saved !== null &&
    saved.workspaceId === input.workspaceId &&
    saved.channelId === input.channelId;
  if (!same && saved !== null && lifecycle === "active")
    return refused("setup_finished");
  return {
    kind: "found",
    channel: channel.name,
    lifecycle,
    same,
    capabilityProfile,
    cuePresetId: selection?.cuePresetId ?? "commerce_operator",
  } as const;
}

export const organisationSetupSave = defineOperation({
  ...SETUP_STEP,
  refusals: SETUP_REFUSALS,
  id: "organisation_setup.save",
  title: { en: "Save the setup", ja: "初期設定を保存" },
  description:
    "Choose the Slack channel of the shop, the last choice of its setup. Kiji Pantry writes there, and then the shop can start. A person does this on the Integrations page, before the shop is live.",
  level: 2,
  input: Type.Object(
    { workspaceId: SLACK_ID, channelId: SLACK_ID },
    { additionalProperties: false },
  ),
  outcome: SETUP_SAVED,
  undo: { kind: "final" },
  card: async (
    context: CardContext,
    input,
  ): Promise<OperationCard<SetupRefusal, SetupSaved>> => {
    const setup = await readSetup(context, input);
    if (setup.kind === "refused") return setup;
    const channel = {
      label: { en: "Slack channel", ja: "Slack チャンネル" },
      before: null,
      after: setup.channel,
      written: true,
    } as const;
    return setup.same
      ? { kind: "unchanged", facts: [channel], outcome: { changed: false } }
      : {
          kind: "card",
          facts: [
            channel,
            {
              label: LABELS.state,
              before: STATE_WORDS[setup.lifecycle],
              after: STATE_WORDS.configuring,
            },
          ],
        };
  },
  say: {
    en: ({ changed }) =>
      changed ? "The setup is saved." : "The setup has this channel already.",
    ja: ({ changed }) =>
      changed
        ? "初期設定を保存しました。"
        : "すでにこのチャンネルが設定されています。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<Attempt<SetupSaved, SetupRefusal>> => {
    const { scope, actor, now } = context;
    const setup = await readSetup(context, input);
    if (setup.kind === "refused") return setup;
    if (setup.same) return { kind: "done", outcome: { changed: false } };
    const workspaceId = parseWorkspaceId(input.workspaceId);
    const channelId = parseChannelId(input.channelId);
    if (!workspaceId.ok || !channelId.ok)
      return refused("provider_resource_not_accessible");
    const saved = await selectSetupTemplates({
      scope,
      selectedByUserId: actor.member.userId,
      selection: {
        policyTemplateId: "commerce_operator",
        capabilityProfile: setup.capabilityProfile,
        cuePresetId: setup.cuePresetId,
        cueTarget: {
          workspaceId: workspaceId.value,
          channelId: channelId.value,
        },
      },
      mutation: await versionedOperationMutation(context, "setup.save", input),
      now,
    });
    if (saved.ok) return { kind: "done", outcome: { changed: true } };
    switch (saved.error.code) {
      case "communication_connection_missing":
      case "provider_resource_not_accessible":
        return refused(saved.error.code);
      case "organisation_lifecycle_conflict":
        return refused("shop_state");
      case "organisation_not_found":
      case "organisation_placement_conflict":
      case "commerce_system_missing":
        return { kind: "unavailable" };
      case "configuration_version_conflict":
        return OVERTAKEN;
      default:
        return assertNever(saved.error);
    }
  },
});

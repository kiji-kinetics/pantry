import {
  listOrganisationWorkspaces,
  readOrganisationDefaultWorkspacePortalAddress,
} from "@kiji-kinetics/agent/data/organisation-workspace";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readActiveOrganisationMembership } from "@kiji-kinetics/tenancy/data/control-plane";
import { readOrganisationLogoDigest } from "@kiji-kinetics/tenancy/data/organisation-logo-row";
import { readWorkspaceAiBudget } from "@kiji-kinetics/tenancy/data/workspace-ai-budget";
import { Type } from "typebox";
import {
  buildOnboardingProjection,
  type OnboardingProjection,
} from "../data/onboarding-projection";

const STEPS = 10;
const BLOCKERS = 20;
const WORKSPACES = 20;

export const organisationRead = defineRead({
  id: "organisation.read",
  title: { en: "The organisation", ja: "組織" },
  description:
    "Read the shop as Pantry knows it: name, handle (the word in its web addresses), plan, environment, and how far the setup is. setup.steps are the steps of the setup page, and nextStep is the one to do now. blockers name what stops the start, as the last check stored it; checkedAt says when that was. state active means that the setup is finished. slackChannel is the channel that the setup chose: slack_routing_read gives its name. logo says if a logo is set, for the organisation and for each of its workspaces. It holds no address, no opening hours and no time zone: other tools give these.",
  words: {
    en: "name of our organisation, do we have a logo, our workspaces, organisation handle, which plan are we on, is the setup finished, what is left to set up, why can we not start, next setup step, test or production",
    ja: "組織の名前、ロゴはありますか、ワークスペースの一覧、ハンドル、どのプランですか、初期設定は終わりましたか、残りの設定、まだ設定が必要な項目、始められない理由、次にすること、本番環境ですか",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "organisation", id: null }),
  view: Type.Object({
    name: writtenText("member", 200),
    handle: orNull(writtenText("member", 100)),
    plan: CODE_WORD,
    environment: oneOf(["development", "production"]),
    state: oneOf(["configuring", "activating", "active", "archived"]),
    createdAt: ISO_TIME,
    profile: oneOf(["read_and_propose", "approved_provider_writes"]),
    logo: Type.Boolean(),
    workspaces: Type.Object(
      boundedList(
        "list",
        Type.Object({
          workspaceId: RECORD_ID,
          name: writtenText("member", 120),
          logo: Type.Boolean(),
        }),
        WORKSPACES,
      ),
    ),
    setup: Type.Object({
      ready: Type.Boolean(),
      checkedAt: orNull(ISO_TIME),
      nextStep: writtenText("pantry", 200),
      slackChannel: orNull(
        Type.Object({ workspaceId: RECORD_ID, channelId: RECORD_ID }),
      ),
      steps: Type.Array(
        Type.Object({
          step: CODE_WORD,
          state: oneOf([
            "unavailable",
            "available",
            "in_progress",
            "action_required",
            "complete",
          ]),
          reason: orNull(CODE_WORD),
          doneAt: orNull(ISO_TIME),
        }),
        { maxItems: STEPS },
      ),
      ...boundedList(
        "blockers",
        Type.Object({
          code: CODE_WORD,
          accountId: orNull(CODE_WORD),
        }),
        BLOCKERS,
      ),
    }),
  }),
  run: async ({ scope, member, now }: ReadContext<unknown>) => {
    const organisation = {
      db: scope.database,
      organisationId: scope.organisationId,
    };
    const membership = await readActiveOrganisationMembership(
      scope.database,
      scope.organisationId,
      member.userId,
    );
    if (membership === null) return { kind: "missing" };
    const [projection, address, logo, workspaces] = await Promise.all([
      buildOnboardingProjection({ ...organisation, membership, now }),
      readOrganisationDefaultWorkspacePortalAddress(organisation),
      readOrganisationLogoDigest(scope.database, scope.organisationId),
      listOrganisationWorkspaces(scope.database, scope.organisationId),
    ]);
    if (projection === null) return { kind: "missing" };
    const { organisation: shop, readiness, steps, next_action } = projection;
    const chosen = projection.operating_profile;
    const blockers = readiness.kind === "blocked" ? readiness.blockers : [];
    return {
      kind: "found",
      view: {
        name: shop.name,
        handle: address.ok ? address.value.organisationHandle : null,
        plan: shop.plan,
        environment: shop.lifecycle.environment,
        state: shop.lifecycle.kind,
        createdAt: isoTime(shop.created_at),
        profile: shop.capability_profile,
        logo: typeof logo === "string",
        workspaces: {
          list: workspaces
            .slice(0, WORKSPACES)
            .map(({ id, ...workspace }) => ({ workspaceId: id, ...workspace })),
          more: workspaces.length > WORKSPACES,
        },
        setup: {
          ready: readiness.kind === "ready",
          checkedAt:
            readiness.readiness_version === 0
              ? null
              : isoTime(readiness.assessed_at),
          nextStep: next_action.label,
          slackChannel:
            "cue_target" in chosen && chosen.cue_target.kind === "slack"
              ? {
                  workspaceId: chosen.cue_target.workspace_id,
                  channelId: chosen.cue_target.channel_id,
                }
              : null,
          steps: steps.map(stepView),
          blockers: blockers.map((blocker) => ({
            code: blocker.code,
            accountId:
              "integration_account_id" in blocker
                ? blocker.integration_account_id
                : null,
          })),
          more: blockers.length > BLOCKERS,
        },
      },
    };
  },
});

function stepView(step: OnboardingProjection["steps"][number]) {
  return {
    step: step.step,
    state: step.kind,
    reason: "reason_code" in step ? step.reason_code : null,
    doneAt: step.kind === "complete" ? isoTime(step.completed_at) : null,
  };
}

export const aiBudgetRead = defineRead({
  id: "ai_budget.read",
  title: { en: "AI limits of a run", ja: "AIの上限" },
  description:
    "Read the limits that the shop set for one run of an agent: the tokens, the seconds and the tool calls after which the run stops. They are limits of each run, not of a day or a month, so nothing is used up between runs. active false means that a new limit is saved and does not apply yet; before gives the limits that apply until then. For the use and the cost of the month call billing_account_read. An owner or an admin changes the limits on the Access page.",
  words: {
    en: "AI budget, token limit, why did the agent stop early, how long may the agent work, tool call limit, limit of a run, AI spending limit",
    ja: "AIの予算、トークンの上限、エージェントが途中で止まる理由、エージェントは何分まで働けますか、ツールの回数の上限、作業時間、1回の実行の上限",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "ai_budget", id: null }),
  view: Type.Object({
    tokens: Type.Integer(),
    seconds: Type.Number(),
    toolCalls: Type.Integer(),
    active: Type.Boolean(),
    before: orNull(
      Type.Object({
        tokens: Type.Integer(),
        seconds: Type.Number(),
        toolCalls: Type.Integer(),
      }),
    ),
  }),
  run: async ({ scope }: ReadContext<unknown>) => {
    const budget = await readWorkspaceAiBudget(
      scope.database,
      scope.organisationId,
    );
    if (!budget.ok) return { kind: "unavailable" };
    const active = budget.value.activation === "active";
    return {
      kind: "found",
      view: {
        ...limitsView(budget.value.limits),
        active,
        before: active ? null : limitsView(budget.value.previousLimits),
      },
    };
  },
});

function limitsView(
  limits: Readonly<{
    maxTokens: number;
    maxWallMs: number;
    maxToolCalls: number;
  }>,
) {
  return {
    tokens: limits.maxTokens,
    seconds: limits.maxWallMs / 1_000,
    toolCalls: limits.maxToolCalls,
  };
}

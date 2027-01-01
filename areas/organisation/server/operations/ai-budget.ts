import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { publishOrganisationPolicy } from "@kiji-kinetics/authority/publish-policy";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import {
  changeWorkspaceAiBudget,
  readWorkspaceAiBudget,
  settleWorkspaceAiBudget,
  WORKSPACE_AI_BUDGET_MAXIMUM,
  type WorkspaceAiBudgetLimits,
} from "@kiji-kinetics/tenancy/data/workspace-ai-budget";
import { Type, type Static } from "typebox";

const LIMITS = Type.Object(
  {
    tokens: Type.Integer({
      minimum: 1,
      maximum: WORKSPACE_AI_BUDGET_MAXIMUM.maxTokens,
    }),
    seconds: Type.Integer({
      minimum: 1,
      maximum: WORKSPACE_AI_BUDGET_MAXIMUM.maxWallMs / 1_000,
    }),
    toolCalls: Type.Integer({
      minimum: 1,
      maximum: WORKSPACE_AI_BUDGET_MAXIMUM.maxToolCalls,
    }),
  },
  { additionalProperties: false },
);

export type AiBudgetLimits = Static<typeof LIMITS>;

const FIELDS: readonly Readonly<{
  key: keyof AiBudgetLimits;
  label: Words;
}>[] = [
  {
    key: "tokens",
    label: { en: "Tokens of one run", ja: "1回の実行のトークン" },
  },
  {
    key: "seconds",
    label: { en: "Seconds of one run", ja: "1回の実行の秒数" },
  },
  {
    key: "toolCalls",
    label: { en: "Tool calls of one run", ja: "1回の実行のツール回数" },
  },
];

type Changed = Readonly<{ now: AiBudgetLimits; before: AiBudgetLimits }>;

export function aiBudgetLimits({
  maxTokens,
  maxWallMs,
  maxToolCalls,
}: WorkspaceAiBudgetLimits): AiBudgetLimits {
  return {
    tokens: maxTokens,
    seconds: maxWallMs / 1_000,
    toolCalls: maxToolCalls,
  };
}

function sameLimits(first: AiBudgetLimits, second: AiBudgetLimits): boolean {
  return FIELDS.every(({ key }) => first[key] === second[key]);
}

async function readBudget({ scope }: Pick<OperationCardContext<Env>, "scope">) {
  const budget = await readWorkspaceAiBudget(
    scope.database,
    scope.organisationId,
  );
  if (!budget.ok) throw new Error(budget.error);
  const active = budget.value.activation === "active";
  return {
    budget: budget.value,
    limits: aiBudgetLimits(budget.value.limits),
    applied: aiBudgetLimits(
      active ? budget.value.limits : budget.value.previousLimits,
    ),
    active,
  };
}

export const aiBudgetSet = defineOperation({
  id: "ai_budget.set",
  title: { en: "Set the AI limits of a run", ja: "AIの上限を設定" },
  description:
    "Set the limits of one run of an agent: the tokens, the seconds and the tool calls after which the run stops. Call ai_budget_read first and give all three values, also the ones that stay. They are limits of each run, not of a day or a month, and they apply to each agent of the shop.",
  words: {
    en: "raise the AI limit, let the agent work longer, more tokens, more tool calls, the agent stops too early, lower the AI limit",
    ja: "AIの上限を上げる、エージェントをもっと長く働かせる、トークンを増やす、ツールの回数を増やす、途中で止まらないようにする、AIの上限を下げる",
  },
  refusals: {},
  authority: {
    capability: CAPABILITY_KEYS.organisationAccessManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:access",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 3,
  repeat: "value",
  readBack: "ai_budget_read",
  input: LIMITS,
  outcome: Type.Object(
    { now: LIMITS, before: LIMITS },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "ai_budget", id: null }),
  undo: {
    kind: "operation",
    id: "ai_budget.set",
    input: (_, { now, before }) => (sameLimits(now, before) ? null : before),
  },
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<never, Changed>> => {
    const { limits, applied, active } = await readBudget(context);
    const facts = FIELDS.map(({ key, label }) => ({
      label,
      before: applied[key] === input[key] ? null : String(applied[key]),
      after: String(input[key]),
    }));
    return active && sameLimits(limits, input)
      ? { kind: "unchanged", facts, outcome: { now: input, before: limits } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ now }) =>
      `The AI limits of a run: ${String(now.tokens)} tokens, ${String(now.seconds)} seconds, ${String(now.toolCalls)} tool calls.`,
    ja: ({ now }) =>
      `AIの上限：1回の実行につき${String(now.tokens)}トークン、${String(now.seconds)}秒、ツール${String(now.toolCalls)}回。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, never>> => {
    const { env, scope, now } = context;
    const { budget, limits, applied, active } = await readBudget(context);
    const done = {
      kind: "done",
      outcome: { now: input, before: applied },
    } as const;
    if (active && sameLimits(limits, input)) return done;
    const mutation = await operationMutation(context, "ai_budget.set", input);
    const changed = sameLimits(limits, input)
      ? ({ ok: true, value: budget } as const)
      : await changeWorkspaceAiBudget({
          scope,
          limits: {
            maxTokens: input.tokens,
            maxWallMs: input.seconds * 1_000,
            maxToolCalls: input.toolCalls,
          },
          expectedRevision: budget.revision,
          mutationReceiptId: mutation.identity.receiptId,
          now,
        });
    if (
      !changed.ok ||
      (await publishOrganisationPolicy(env, scope, now)) === null
    )
      return { kind: "unavailable" };
    const settled = await settleWorkspaceAiBudget({
      scope,
      budget: changed.value,
      mutation,
    });
    return settled.ok ? done : { kind: "unavailable" };
  },
});

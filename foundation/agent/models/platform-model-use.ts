import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { AiWork } from "@kiji-kinetics/control-api/portal/ai-use";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { definePort } from "@kiji-kinetics/kernel/port";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type ModelUseSource = Readonly<{
  turnId: string;
  caseId: string;
  authority: RequestAuthority;
  work: AiWork;
}>;

export type ModelCallTokens = Readonly<{
  newInput: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
}>;

export type PlatformModelUse = Readonly<{
  runId: string;
  turnId: string;
  caseId: string;
  personId: string | null;
  work: AiWork;
  model: string;
  calls: number;
  tokens: ModelCallTokens;
}>;

export type PlatformUseMeter = Readonly<{
  record(tokens: ModelCallTokens): void;
  settled(): Promise<void>;
}>;

export const PLATFORM_MODEL_BALANCE_USED_UP = "platform_model_balance_used_up";

export function stoppedByPlatformBalance(failureCode: string): boolean {
  return failureCode.endsWith(`:${PLATFORM_MODEL_BALANCE_USED_UP}`);
}

export const platformModelUse = definePort<
  Readonly<{
    admit(
      input: Readonly<{ env: Env; scope: OrganisationExecutionScope }>,
    ): Promise<boolean>;
    store(
      input: Readonly<{
        env: Env;
        scope: OrganisationExecutionScope;
        use: PlatformModelUse;
      }>,
    ): Promise<void>;
  }>
>("platform_model_use");

export function workOfAuthority(authority: RequestAuthority): AiWork {
  switch (authority.kind) {
    case "control":
      return "chat";
    case "direct_conversation":
    case "shared_conversation":
      return "slack";
    case "workflow":
      return "automation";
    case "agent_mailbox":
      return "email";
    case "whatsapp_support":
      return "whatsapp";
    default:
      return assertNever(authority);
  }
}

export function createPlatformUseMeter(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    model: string;
    source: ModelUseSource;
  }>,
): PlatformUseMeter {
  const { source } = input;
  const run = {
    runId: crypto.randomUUID(),
    turnId: source.turnId,
    caseId: source.caseId,
    personId:
      "requesterPersonId" in source.authority
        ? String(source.authority.requesterPersonId)
        : null,
    work: source.work,
    model: input.model,
  };
  let calls = 0;
  let storedCalls = 0;
  let tokens: ModelCallTokens = {
    newInput: 0,
    cachedInput: 0,
    cacheWrite: 0,
    output: 0,
  };
  let tail = Promise.resolve();
  const store = async (): Promise<void> => {
    if (storedCalls === calls) return;
    const use = { ...run, calls, tokens };
    try {
      await platformModelUse
        .use()
        .store({ env: input.env, scope: input.scope, use });
      storedCalls = use.calls;
    } catch (error) {
      traceWarn("session.platform_model_use_not_stored", {
        requestId: newRequestId(),
        organisation_id: input.scope.organisationId,
        turn_id: run.turnId,
        calls: use.calls,
        reason: errorMessage(error),
      });
    }
  };
  return {
    record(call) {
      calls += 1;
      tokens = {
        newInput: tokens.newInput + call.newInput,
        cachedInput: tokens.cachedInput + call.cachedInput,
        cacheWrite: tokens.cacheWrite + call.cacheWrite,
        output: tokens.output + call.output,
      };
      tail = tail.then(store);
    },
    settled: () => tail.then(store),
  };
}

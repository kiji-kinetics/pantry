import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { AiWork } from "@kiji-kinetics/control-api/portal/ai-use";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { definePort } from "@kiji-kinetics/kernel/port";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * The use of Kiji AI, the models that Kiji pays for (BIL-01). The lease of the
 * platform key carries the meter, so an agent run that gets the key also
 * counts its use. A run on the Organisation's own account has no meter.
 */

/** Whose run it is, and for what. */
export type ModelUseSource = Readonly<{
  turnId: string;
  caseId: string;
  authority: RequestAuthority;
  work: AiWork;
}>;

/** The tokens of one model call. The three kinds of input do not overlap. */
export type ModelCallTokens = Readonly<{
  newInput: number;
  cachedInput: number;
  cacheWrite: number;
  /** The answer with its reasoning. */
  output: number;
}>;

/** The use of one run of a turn so far. A turn that starts again has two runs. */
export type PlatformModelUse = Readonly<{
  runId: string;
  turnId: string;
  caseId: string;
  /** The member who asked, or null for work that no person started. */
  personId: string | null;
  work: AiWork;
  model: string;
  calls: number;
  tokens: ModelCallTokens;
}>;

export type PlatformUseMeter = Readonly<{
  /** Counts one model call. It never delays the model stream. */
  record(tokens: ModelCallTokens): void;
  /** Waits until the count of the run is stored. It never throws. */
  settled(): Promise<void>;
}>;

/** The run may not start: the Organisation has nothing left for Kiji AI. */
export const PLATFORM_MODEL_BALANCE_USED_UP = "platform_model_balance_used_up";

/** True for the failure of a turn or of its stream that the balance stopped. */
export function stoppedByPlatformBalance(failureCode: string): boolean {
  return failureCode.endsWith(`:${PLATFORM_MODEL_BALANCE_USED_UP}`);
}

/** Billing admits a run and stores its use. The Worker registers it. */
export const platformModelUse = definePort<
  Readonly<{
    /** False when nothing is left. A run that started is never stopped. */
    admit(
      input: Readonly<{ env: Env; scope: OrganisationExecutionScope }>,
    ): Promise<boolean>;
    /**
     * Stores the use of a run so far. A repeat of the same count, or an older
     * count, changes nothing.
     */
    store(
      input: Readonly<{
        env: Env;
        scope: OrganisationExecutionScope;
        use: PlatformModelUse;
      }>,
    ): Promise<void>;
  }>
>("platform_model_use");

/** The work of a run that its authority alone names. */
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

/**
 * The meter of one run. Each count holds the whole use of the run, so a count
 * that was lost is in the next one, and the end of the run sends the last one
 * again when it was lost.
 */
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

import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { SessionExecutionAdmission } from "../actors/session-execution-admission";

export interface SessionToolContext {
  readonly env: Env;
  readonly storage: DurableObjectStorage;
  readonly execution: SessionExecutionAdmission;
  readonly lease: HarnessTurnLease;
  readonly assignment: CaseAssignment;
}

export function withToolContext<Context extends SessionToolContext>(
  context: Context,
) {
  return <Args extends readonly unknown[], Result>(
      handler: (context: Context, ...args: Args) => Result,
    ) =>
    (...args: Args): Result =>
      handler(context, ...args);
}

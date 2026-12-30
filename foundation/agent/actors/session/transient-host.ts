import type { Env } from "@kiji-kinetics/kernel/env";
import type { AgentSessionPersistence } from "../agent-session-schema";
import type { PiToolRules } from "../pi-tool-replay";

export interface SessionTransientHost {
  readonly env: Env;
  readonly ctx: DurableObjectState;
  readonly persistence: AgentSessionPersistence;
  readonly liveGoalRuns: Set<string>;
  readonly toolRules: (name: string) => PiToolRules;
}

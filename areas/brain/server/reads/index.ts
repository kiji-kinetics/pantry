import {
  agentWorkRead,
  agentWorkStepRead,
  agentWorkStepsRead,
} from "./agent-work";

/** The reads of Brain (FND-12), in the order of the tool list. */
export const BRAIN_READS = [
  agentWorkRead,
  agentWorkStepsRead,
  agentWorkStepRead,
] as const;

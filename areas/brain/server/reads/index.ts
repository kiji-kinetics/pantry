import {
  agentWorkRead,
  agentWorkStepRead,
  agentWorkStepsRead,
} from "./agent-work";
import { agentTestRead, agentTestsRead } from "./evals";
import { memoriesRead, memoryRead } from "./memories";

/** The reads of Brain (FND-12), in the order of the tool list. */
export const BRAIN_READS = [
  agentWorkRead,
  agentWorkStepsRead,
  agentWorkStepRead,
  memoriesRead,
  memoryRead,
  agentTestsRead,
  agentTestRead,
] as const;

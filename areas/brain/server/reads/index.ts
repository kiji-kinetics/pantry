import {
  agentWorkRead,
  agentWorkStepRead,
  agentWorkStepsRead,
} from "./agent-work";
import { agentTestRead, agentTestsRead } from "./evals";
import { memoriesRead, memoryRead } from "./memories";

export const BRAIN_READS = [
  agentWorkRead,
  agentWorkStepsRead,
  agentWorkStepRead,
  memoriesRead,
  memoryRead,
  agentTestsRead,
  agentTestRead,
] as const;

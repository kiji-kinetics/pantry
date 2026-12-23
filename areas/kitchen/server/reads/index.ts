import { physicsJobsRead, physicsRecordingRead } from "./physics";
import { recipeProposalRead, recipeStepsRead } from "./recipe-steps";
import {
  kitchenScenarioCostsRead,
  kitchenScenarioRead,
  kitchenScenariosRead,
} from "./scenarios";

/** The reads of the Kitchen (FND-12), in the order of the tool list. */
export const KITCHEN_READS = [
  recipeStepsRead,
  recipeProposalRead,
  kitchenScenariosRead,
  kitchenScenarioRead,
  kitchenScenarioCostsRead,
  physicsJobsRead,
  physicsRecordingRead,
] as const;

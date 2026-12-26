import { bakePlanRead } from "./bake-plan";
import { costsRead } from "./costs";
import { physicsJobsRead, physicsRecordingRead } from "./physics";
import { productionRequestsRead } from "./production-requests";
import { recipeProposalRead, recipeStepsRead } from "./recipe-steps";
import { recipeRead } from "./recipes";
import {
  kitchenScenarioCostsRead,
  kitchenScenarioRead,
  kitchenScenariosRead,
} from "./scenarios";
import { shopDayRead } from "./shop-day";

/** The reads of the Kitchen (FND-12), in the order of the tool list. */
export const KITCHEN_READS = [
  recipeStepsRead,
  recipeProposalRead,
  kitchenScenariosRead,
  kitchenScenarioRead,
  kitchenScenarioCostsRead,
  physicsJobsRead,
  physicsRecordingRead,
  recipeRead,
  costsRead,
  bakePlanRead,
  shopDayRead,
  productionRequestsRead,
] as const;

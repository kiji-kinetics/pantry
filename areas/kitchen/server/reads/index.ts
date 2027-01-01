import { bakePlanRead } from "./bake-plan";
import { costsRead } from "./costs";
import { kitchenScreensRead } from "./kitchen-screens";
import { physicsJobsRead, physicsRecordingRead } from "./physics";
import {
  productionPlanRead,
  productionRequestsRead,
} from "./production-requests";
import { recipeProposalRead, recipeStepsRead } from "./recipe-steps";
import { recipeRead } from "./recipes";
import {
  kitchenScenarioCostsRead,
  kitchenScenarioRead,
  kitchenScenariosRead,
} from "./scenarios";
import { shopDayRead } from "./shop-day";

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
  productionPlanRead,
  productionRequestsRead,
  kitchenScreensRead,
] as const;

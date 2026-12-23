import { menuBoardPublish } from "@kiji-kinetics/area-cafe/server/operations/menu-boards";
import { rosterShiftsSet } from "@kiji-kinetics/area-cafe/server/operations/roster";
import { shopHoursChange } from "@kiji-kinetics/area-cafe/server/operations/shop-hours";
import {
  discountCreate,
  discountTurnOff,
} from "@kiji-kinetics/area-commerce/server/operations/discounts";
import { recipeSave } from "@kiji-kinetics/area-kitchen/server/operations/recipes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Operation } from "@kiji-kinetics/operations/operation";
import { createOperationRegistry } from "@kiji-kinetics/operations/registry";

/**
 * The one list of the operations of Pantry (FND-12). A new operation goes at
 * the end of its area. The control route, the agent tools and the decisions
 * read this list.
 */
export const OPERATIONS = [
  discountCreate,
  discountTurnOff,
  recipeSave,
  rosterShiftsSet,
  shopHoursChange,
  menuBoardPublish,
] as const satisfies readonly Operation<Env>[];

export const OPERATION_REGISTRY = createOperationRegistry<Env>(OPERATIONS);

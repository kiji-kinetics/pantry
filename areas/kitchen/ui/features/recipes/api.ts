import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import type { ControlMutationIntent } from "@kiji-kinetics/control/portal/control-client";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPES_MESSAGES } from "./recipes-messages";
export type RecipeMutation = (
  path: string,
  body: unknown,
  intent: ControlMutationIntent,
) => Promise<unknown>;
export function recipesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/recipes`;
}
export function quantityText(quantity: Quantity): string {
  return String(quantity.amount / 10 ** quantity.scale);
}
export function recipeError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : RECIPES_MESSAGES[portalLanguage()].unavailable;
}

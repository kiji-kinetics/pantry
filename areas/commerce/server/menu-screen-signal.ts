import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/**
 * Tells the screens of the shop to read the menu again, after a change of a
 * menu or of a price. A lost signal costs the screens a later read, never the
 * change.
 */
export async function signalCafeMenuScreens(
  env: Env,
  organisationId: OrganisationId,
): Promise<void> {
  try {
    const organisation =
      await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
        env,
        organisationId,
        now: Date.now(),
      });
    await organisation.signalMenuScreens({ organisationId });
  } catch {
    return;
  }
}

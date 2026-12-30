import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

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

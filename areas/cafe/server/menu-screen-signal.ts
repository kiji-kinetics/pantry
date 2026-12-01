import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { OrderQueueChange } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/**
 * Tells the shop's screens to read their feed again after a committed
 * change, and the open order queue pages what changed. A lost signal costs the screens their next timed read, so a
 * failure to reach the Organisation Actor or to signal is ignored.
 */
export async function signalShopScreens(
  env: Env,
  organisationId: OrganisationId,
  orderQueue: OrderQueueChange,
): Promise<void> {
  const organisation =
    await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
      env,
      organisationId,
      now: Date.now(),
    }).catch(ignoreFailure);
  await organisation
    ?.signalMenuScreens({ organisationId, orderQueue })
    .catch(ignoreFailure);
}

function ignoreFailure(): null {
  return null;
}

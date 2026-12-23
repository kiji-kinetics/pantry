import { booksNeedsMe } from "@kiji-kinetics/area-books/server/reads/needs-me";
import { orderTimesRead } from "@kiji-kinetics/area-cafe/server/reads/order-times";
import { commerceNeedsMe } from "@kiji-kinetics/area-commerce/server/reads/needs-me";
import { devicesNeedsMe } from "@kiji-kinetics/area-devices/server/reads/needs-me";
import { inboxNeedsMe } from "@kiji-kinetics/area-inbox/server/reads/needs-me";
import { integrationsNeedsMe } from "@kiji-kinetics/area-integrations/server/reads/needs-me";
import { kitchenNeedsMe } from "@kiji-kinetics/area-kitchen/server/reads/needs-me";
import { cardsNeedMe } from "@kiji-kinetics/area-organisation/server/reads/needs-me";
import type { Env } from "@kiji-kinetics/kernel/env";
import { defineNeedsMeRead } from "@kiji-kinetics/operations/needs-me";
import { pendingDecisionParts } from "@kiji-kinetics/operations/needs-me-decisions";
import { createReadRegistry } from "@kiji-kinetics/operations/read-registry";
import { pendingDecisionSources } from "./control/pending-decision-parts";

/**
 * The reads of this Worker (FND-12, level 0). A page and an agent run them
 * through the one read gate. The agent tool of a read comes from its
 * definition: add the tool of a new read to `agent-tools/registry.ts`.
 */
export const needsMeRead = defineNeedsMeRead<Env>([
  ...pendingDecisionParts(pendingDecisionSources),
  ...cardsNeedMe,
  ...devicesNeedsMe,
  ...integrationsNeedsMe,
  ...commerceNeedsMe,
  ...kitchenNeedsMe,
  ...inboxNeedsMe,
  ...booksNeedsMe,
]);

export { orderTimesRead };

export const READ_REGISTRY = createReadRegistry<Env>([
  needsMeRead,
  orderTimesRead,
]);

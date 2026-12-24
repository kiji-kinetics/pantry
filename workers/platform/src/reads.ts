import { BILLING_READS } from "@kiji-kinetics/area-billing/server/reads/index";
import { BOOKS_READS } from "@kiji-kinetics/area-books/server/reads/index";
import { booksNeedsMe } from "@kiji-kinetics/area-books/server/reads/needs-me";
import { BRAIN_READS } from "@kiji-kinetics/area-brain/server/reads/index";
import { CAFE_READS } from "@kiji-kinetics/area-cafe/server/reads/index";
import { COMMERCE_READS } from "@kiji-kinetics/area-commerce/server/reads/index";
import { commerceNeedsMe } from "@kiji-kinetics/area-commerce/server/reads/needs-me";
import { DEVICES_READS } from "@kiji-kinetics/area-devices/server/reads/index";
import { devicesNeedsMe } from "@kiji-kinetics/area-devices/server/reads/needs-me";
import { INBOX_READS } from "@kiji-kinetics/area-inbox/server/reads/index";
import { inboxNeedsMe } from "@kiji-kinetics/area-inbox/server/reads/needs-me";
import { INTEGRATIONS_READS } from "@kiji-kinetics/area-integrations/server/reads/index";
import { integrationsNeedsMe } from "@kiji-kinetics/area-integrations/server/reads/needs-me";
import { KITCHEN_READS } from "@kiji-kinetics/area-kitchen/server/reads/index";
import { kitchenNeedsMe } from "@kiji-kinetics/area-kitchen/server/reads/needs-me";
import { ORGANISATION_READS } from "@kiji-kinetics/area-organisation/server/reads/index";
import { cardsNeedMe } from "@kiji-kinetics/area-organisation/server/reads/needs-me";
import type { Env } from "@kiji-kinetics/kernel/env";
import { eventWatchesRead } from "@kiji-kinetics/operations/event-watch-read";
import { defineNeedsMeRead } from "@kiji-kinetics/operations/needs-me";
import { pendingDecisionParts } from "@kiji-kinetics/operations/needs-me-decisions";
import { createReadRegistry } from "@kiji-kinetics/operations/read-registry";
import { defineOutsideAppsRead } from "@kiji-kinetics/surface-outside-apps/server/reads/outside-apps";
import { PORTAL_READS } from "@kiji-kinetics/surface-portal/server/reads/index";
import { pendingDecisionSources } from "./control/pending-decision-parts";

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

/** The reads of the areas and the Portal. Each one lists its own. */
const CONTENT_READS = [
  needsMeRead,
  eventWatchesRead,
  ...COMMERCE_READS,
  ...CAFE_READS,
  ...KITCHEN_READS,
  ...DEVICES_READS,
  ...BOOKS_READS,
  ...INBOX_READS,
  ...INTEGRATIONS_READS,
  ...ORGANISATION_READS,
  ...BILLING_READS,
  ...BRAIN_READS,
  ...PORTAL_READS,
] as const;

/** Settings › Connected apps. It names the reads that an outside app used. */
export const outsideAppsRead = defineOutsideAppsRead(CONTENT_READS);

/**
 * The reads of this Worker (FND-12, level 0). A page and an agent run them
 * through the one read gate, and the tool of a read comes from its
 * definition. A new read goes at the end of its area.
 */
export const READS = [...CONTENT_READS, outsideAppsRead] as const;

export const READ_REGISTRY = createReadRegistry<Env>(READS);

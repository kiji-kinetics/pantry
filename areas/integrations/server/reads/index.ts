import { accountResourcesRead } from "./account-resources";
import { aiModelsRead } from "./models";
import { slackRoutingRead } from "./slack";
import { vaultEventsRead, vaultItemsRead } from "./vault";

/** The reads of Integrations (FND-12), in the order of the tool list. */
export const INTEGRATIONS_READS = [
  aiModelsRead,
  slackRoutingRead,
  accountResourcesRead,
  vaultItemsRead,
  vaultEventsRead,
] as const;

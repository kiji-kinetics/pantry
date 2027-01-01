import { accountResourcesRead } from "./account-resources";
import { integrationAccountsRead } from "./integration-accounts";
import { aiModelsRead } from "./models";
import { slackDirectMessagesRead, slackRoutingRead } from "./slack";
import { vaultEventsRead, vaultItemsRead } from "./vault";

export const INTEGRATIONS_READS = [
  aiModelsRead,
  integrationAccountsRead,
  slackRoutingRead,
  slackDirectMessagesRead,
  accountResourcesRead,
  vaultItemsRead,
  vaultEventsRead,
] as const;

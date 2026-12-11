import { isRead, ok, type DemoArea } from "./answers";

/*
 * The Slack workspace of the demo shop: its channels and the two where the
 * agents post. A new channel or a new thinking level is not kept, as for
 * each change of the demo's settings.
 */

const ACCOUNT_ID = "account_demo_slack";
/** The `provider_account_id` of the demo's Slack account (`workspace.ts`). */
const WORKSPACE_ID = "demo_slack";

const CHANNELS: readonly Readonly<{
  id: string;
  name: string;
  reachable: boolean;
}>[] = [
  { id: "C_DEMO_SHOP_FLOOR", name: "#shop-floor", reachable: true },
  { id: "C_DEMO_ORDERS", name: "#orders", reachable: true },
  { id: "C_DEMO_KITCHEN", name: "#kitchen", reachable: true },
  { id: "C_DEMO_DELIVERIES", name: "#deliveries", reachable: true },
  { id: "C_DEMO_ARCHIVE", name: "#old-archive", reachable: false },
];

/** The channels where the agents post and answer. */
const IN_USE = ["C_DEMO_SHOP_FLOOR", "C_DEMO_ORDERS"];

export const slackArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case `/accounts/${ACCOUNT_ID}/resources`:
      return ok({
        kind: "success",
        page: {
          resources: CHANNELS.map((channel) => ({
            canonical_resource_id: channel.id,
            display_label: channel.name,
            access_state: channel.reachable ? "accessible" : "inaccessible",
          })),
          next_cursor: "end",
        },
      });
    case "/slack-routing":
      return ok({
        connections: [
          {
            installationId: "installation_demo_slack",
            connectionId: "connection_demo_slack",
            integrationAccountId: ACCOUNT_ID,
            workspaceId: WORKSPACE_ID,
            lifecycle: "active",
            channelDefaults: IN_USE.map((channelId) => ({
              channelId,
              revision: 1,
              boundAt: Date.UTC(2026, 3, 1),
            })),
            sharedWorkspace: false,
          },
        ],
      });
    case "/inference/slack-reasoning-effort":
      return ok({ effort: null });
    default:
      return null;
  }
};

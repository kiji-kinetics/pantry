import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ChannelId,
  SlackAppId,
  WorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import { resolveConfiguredSlackInstallationIdentity } from "@kiji-kinetics/connections/slack/installation-identity";
import type { SlackUserId } from "./events";
import { resolveOrClaimSlackThreadRoute } from "./organisation-routing";

export type SlackClick = Readonly<{
  appId: SlackAppId;
  workspaceId: WorkspaceId;
  channelId: ChannelId;
  threadTs: string;
  starter: SlackUserId;
  responseUrl: string;
}>;

export async function resolveClickThread(env: Env, click: SlackClick) {
  const installation = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
    appId: env.SLACK_APP_ID,
  });
  if (!installation.ok || installation.value.appId !== click.appId) return null;
  const route = await resolveOrClaimSlackThreadRoute(env.DB, {
    kind: "reply",
    environment: installation.value.environment,
    appId: installation.value.appId,
    workspaceId: click.workspaceId,
    channelId: click.channelId,
    rootMessageTs: click.threadTs,
  });
  return route.kind === "resolved" ? route.value : null;
}

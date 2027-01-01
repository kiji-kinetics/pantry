import { resolveCommerceMerchant } from "@kiji-kinetics/area-commerce-contract/server/square-link";
import { resolveActiveSlackOrganisationCredential } from "@kiji-kinetics/authority/credential-vault/index";
import {
  resolveActiveProviderAccountContext,
  type ActiveIntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import {
  providerResourcesAreCurrent,
  refreshProviderResourceSnapshot,
  type DiscoveredProviderResource,
} from "@kiji-kinetics/connections/data/provider-resource";
import { resolveConfiguredSlackInstallationIdentity } from "@kiji-kinetics/connections/slack/installation-identity";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseWorkspaceId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { discoverSlackChannels } from "./provider-adapters/slack";
import { discoverSquareTerminalResources } from "./provider-adapters/square";

export type AccountResourcesProblem =
  | "integration_account_not_found"
  | "integration_account_inactive"
  | "provider_account_ineligible"
  | "provider_credential_unavailable"
  | "provider_unavailable";

type Discovery = Readonly<{
  provider: "slack" | "square";
  resources: readonly DiscoveredProviderResource[];
}>;

type DiscoveryResult = Result<
  Discovery,
  Readonly<{ code: AccountResourcesProblem }>
>;

type ResourcesStep = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  integrationAccountId: IntegrationAccountId;
}>;

type SnapshotMutation = Parameters<
  typeof refreshProviderResourceSnapshot
>[0]["mutation"];

function problem(
  code: AccountResourcesProblem,
): Extract<DiscoveryResult, { ok: false }> {
  return { ok: false, error: { code } };
}

async function discoverSlack(
  { env, scope, integrationAccountId }: ResourcesStep,
  account: ActiveIntegrationAccount,
  fetcher: typeof fetch,
): Promise<DiscoveryResult> {
  const workspaceId = parseWorkspaceId(account.providerAccountId);
  const installationIdentity = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
    appId: env.SLACK_APP_ID,
  });
  if (
    account.accountKind !== "workspace" ||
    !workspaceId.ok ||
    !installationIdentity.ok
  )
    return problem("provider_account_ineligible");
  const credential = await resolveActiveSlackOrganisationCredential({
    env,
    keys: env,
    installationIdentity: installationIdentity.value,
    organisationId: scope.organisationId,
    integrationAccountId,
    workspaceId: workspaceId.value,
  });
  if (!credential.ok || credential.value.kind !== "bearer")
    return problem("provider_credential_unavailable");
  const discovered = await discoverSlackChannels({
    fetcher,
    accessToken: credential.value.value,
    providerAccountId: workspaceId.value,
  });
  return discovered.ok
    ? { ok: true, value: { provider: "slack", resources: discovered.value } }
    : problem("provider_unavailable");
}

async function discoverSquare(
  { env, scope }: ResourcesStep,
  account: ActiveIntegrationAccount,
  now: number,
): Promise<DiscoveryResult> {
  const square = await resolveCommerceMerchant(
    env,
    scope,
    scope.organisationId,
  );
  if (square === null) return problem("provider_credential_unavailable");
  const discovered = await discoverSquareTerminalResources({
    square,
    providerAccountId: account.providerAccountId,
    observedAt: new Date(now).toISOString(),
  });
  return discovered.ok
    ? { ok: true, value: { provider: "square", resources: discovered.value } }
    : problem("provider_unavailable");
}

export async function refreshAccountResources(
  input: ResourcesStep &
    Readonly<{
      fetcher: typeof fetch;
      mutation: () => Promise<SnapshotMutation>;
      now: number;
    }>,
): Promise<
  Result<
    Readonly<{ found: number; changed: boolean }>,
    Readonly<{ code: AccountResourcesProblem }>
  >
> {
  const { scope, integrationAccountId, now } = input;
  const target = {
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
  };
  const context = await resolveActiveProviderAccountContext(target);
  if (!context.ok)
    return problem(
      context.error.code === "integration_account_not_found"
        ? "integration_account_not_found"
        : "integration_account_inactive",
    );
  const { account } = context.value;
  const discovered =
    account.provider === "slack"
      ? await discoverSlack(input, account, input.fetcher)
      : account.provider === "square"
        ? await discoverSquare(input, account, now)
        : problem("provider_account_ineligible");
  if (!discovered.ok) return discovered;
  const { provider, resources } = discovered.value;
  if (await providerResourcesAreCurrent({ ...target, resources }))
    return { ok: true, value: { found: resources.length, changed: false } };
  const refreshed = await refreshProviderResourceSnapshot({
    ...target,
    provider,
    environment: account.environment,
    resources,
    mutation: await input.mutation(),
    now,
  });
  return refreshed.ok
    ? { ok: true, value: { found: resources.length, changed: true } }
    : problem("provider_unavailable");
}

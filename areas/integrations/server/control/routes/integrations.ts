import {
  organisationPath,
  organisationPathPair,
} from "@kiji-kinetics/control/worker/path-match";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OnboardingProvider } from "@kiji-kinetics/area-integrations-contract/server/provider-lifecycle";
import { assertNever } from "@kiji-kinetics/std";
import { handleAccounts } from "./integrations/accounts";
import {
  handleCredentialInventory,
  handleRevokeAccountCredential,
} from "./integrations/credentials";
import { handleProviderCallback } from "./integrations/provider-callback";
import {
  handleCancelProviderAttempt,
  handleExistingAccountProviderStart,
  handleProviderAttempt,
  handleProviderStart,
} from "./integrations/provider-start";
import {
  handleAccountDrivePickerConfig,
  handleAccountResources,
} from "./integrations/resources";
import {
  handleDisconnectSlackInstallation,
  handleSlackRouting,
} from "./integrations/slack";

export type IntegrationControlRoute =
  | Readonly<{ kind: "accounts"; organisationIdRaw: string }>
  | Readonly<{ kind: "slackRouting"; organisationIdRaw: string }>
  | Readonly<{
      kind: "disconnectSlackInstallation";
      organisationIdRaw: string;
      installationIdRaw: string;
    }>
  | Readonly<{ kind: "credentialInventory"; organisationIdRaw: string }>
  | Readonly<{
      kind: "revokeAccountCredential";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "reconnectAccount";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "rotateAccount";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "accountResources";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "accountDrivePickerConfig";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "providerStart";
      organisationIdRaw: string;
      provider: OnboardingProvider;
    }>
  | Readonly<{
      kind: "providerAttempt";
      organisationIdRaw: string;
      attemptIdRaw: string;
    }>
  | Readonly<{
      kind: "cancelProviderAttempt";
      organisationIdRaw: string;
      attemptIdRaw: string;
    }>
  | Readonly<{ kind: "providerCallback"; provider: OnboardingProvider }>;

export function matchIntegrationControlRoute(
  pathname: string,
): IntegrationControlRoute | null {
  const callback =
    /^\/v1\/control\/providers\/(slack|square|gmail|whatsapp|google_drive)\/callback$/u.exec(
      pathname,
    );
  if (callback?.[1] !== undefined)
    return { kind: "providerCallback", provider: provider(callback[1]) };
  const start =
    /^\/v1\/control\/organisations\/([^/]+)\/providers\/(slack|square|gmail|whatsapp|google_drive)\/start$/u.exec(
      pathname,
    );
  if (start?.[1] !== undefined && start[2] !== undefined) {
    return {
      kind: "providerStart",
      organisationIdRaw: decodeURIComponent(start[1]),
      provider: provider(start[2]),
    };
  }
  const cancelAttempt = organisationPathPair(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/provider-attempts\/([^/]+)\/cancel$/u,
  );
  if (cancelAttempt !== null)
    return {
      kind: "cancelProviderAttempt",
      organisationIdRaw: cancelAttempt.organisationIdRaw,
      attemptIdRaw: cancelAttempt.valueRaw,
    };
  const attempt = organisationPathPair(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/provider-attempts\/([^/]+)$/u,
  );
  if (attempt !== null)
    return {
      kind: "providerAttempt",
      organisationIdRaw: attempt.organisationIdRaw,
      attemptIdRaw: attempt.valueRaw,
    };
  const credentialInventory = organisationPath(pathname, "credentials");
  if (credentialInventory !== null)
    return {
      kind: "credentialInventory",
      organisationIdRaw: credentialInventory,
    };
  const disconnectSlackInstallation = organisationPathPair(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/slack-routing\/installations\/([^/]+)\/disconnect$/u,
  );
  if (disconnectSlackInstallation !== null) {
    return {
      kind: "disconnectSlackInstallation",
      organisationIdRaw: disconnectSlackInstallation.organisationIdRaw,
      installationIdRaw: disconnectSlackInstallation.valueRaw,
    };
  }
  const slackRouting = organisationPath(pathname, "slack-routing");
  if (slackRouting !== null) {
    return { kind: "slackRouting", organisationIdRaw: slackRouting };
  }
  const accountRoutes: readonly Readonly<{
    suffix: string;
    kind: AccountRouteKind;
  }>[] = [
    { suffix: "revoke-credential", kind: "revokeAccountCredential" },
    { suffix: "reconnect", kind: "reconnectAccount" },
    { suffix: "rotate", kind: "rotateAccount" },
    { suffix: "resources", kind: "accountResources" },
    { suffix: "google-drive-picker-config", kind: "accountDrivePickerConfig" },
  ];
  for (const route of accountRoutes) {
    const result = account(pathname, route.suffix);
    if (result !== null) return { kind: route.kind, ...result };
  }
  const accounts = organisationPath(pathname, "accounts");
  return accounts === null
    ? null
    : { kind: "accounts", organisationIdRaw: accounts };
}

type AccountRouteKind =
  | "revokeAccountCredential"
  | "reconnectAccount"
  | "rotateAccount"
  | "accountResources"
  | "accountDrivePickerConfig";

export function account(
  pathname: string,
  suffix: string,
): Readonly<{
  organisationIdRaw: string;
  integrationAccountIdRaw: string;
}> | null {
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const value = organisationPathPair(
    pathname,
    new RegExp(
      `^/v1/control/organisations/([^/]+)/accounts/([^/]+)/${escaped}$`,
      "u",
    ),
  );
  return value === null
    ? null
    : {
        organisationIdRaw: value.organisationIdRaw,
        integrationAccountIdRaw: value.valueRaw,
      };
}

function provider(value: string): OnboardingProvider {
  switch (value) {
    case "slack":
    case "square":
    case "gmail":
    case "google_drive":
    case "whatsapp":
      return value;
    default:
      throw new Error("Integration control route provider is invalid");
  }
}

export function handleIntegrationControlRoute(
  request: Request,
  env: Env,
  route: IntegrationControlRoute,
  url: URL,
): Promise<Response> {
  switch (route.kind) {
    case "accounts":
      return handleAccounts(request, env, route.organisationIdRaw);
    case "slackRouting":
      return handleSlackRouting(request, env, route.organisationIdRaw);
    case "disconnectSlackInstallation":
      return handleDisconnectSlackInstallation(
        request,
        env,
        route.organisationIdRaw,
        route.installationIdRaw,
      );
    case "credentialInventory":
      return handleCredentialInventory(request, env, route.organisationIdRaw);
    case "revokeAccountCredential":
      return handleRevokeAccountCredential(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "reconnectAccount":
      return handleExistingAccountProviderStart(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
        "reconnect",
      );
    case "rotateAccount":
      return handleExistingAccountProviderStart(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
        "rotate",
      );
    case "accountResources":
      return handleAccountResources(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "accountDrivePickerConfig":
      return handleAccountDrivePickerConfig(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "providerStart":
      return handleProviderStart(
        request,
        env,
        route.organisationIdRaw,
        route.provider,
      );
    case "providerAttempt":
      return handleProviderAttempt(
        request,
        env,
        route.organisationIdRaw,
        route.attemptIdRaw,
      );
    case "cancelProviderAttempt":
      return handleCancelProviderAttempt(
        request,
        env,
        route.organisationIdRaw,
        route.attemptIdRaw,
      );
    case "providerCallback":
      return handleProviderCallback(request, env, url, route.provider);
    default:
      return assertNever(route);
  }
}

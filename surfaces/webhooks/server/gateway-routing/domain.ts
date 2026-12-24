import type { OutsideAppsRoute } from "@kiji-kinetics/surface-outside-apps/server/route";
import type { GatewaySlackRoute } from "@kiji-kinetics/surface-slack/server/gateway-routing/slack";

type GatewayStaticRoute =
  | Readonly<{ kind: "health" }>
  | Readonly<{ kind: "control" }>
  | Readonly<{ kind: "menuScreen" }>
  | Readonly<{ kind: "voiceMac" }>
  | Readonly<{ kind: "deviceGateway" }>
  | Readonly<{ kind: "notFound" }>;

export type GatewayAdminRoute =
  | Readonly<{ kind: "createOrganisationInstall" }>
  | Readonly<{ kind: "issueIdentityLink" }>
  | Readonly<{ kind: "administerPersonRoles" }>
  | Readonly<{ kind: "administerCodeModePlatformCutover" }>
  | Readonly<{ kind: "administerActorRegistry" }>
  | Readonly<{ kind: "machineCensus" }>
  | Readonly<{ kind: "inspectRetainedVaultRootClosure" }>
  | Readonly<{ kind: "administerActorRelocation" }>
  | Readonly<{ kind: "administerActorRestore" }>
  | Readonly<{ kind: "cueStatus" }>
  | Readonly<{ kind: "listIntegrationAccounts" }>;

export type GatewayWebhookRoute =
  /** The webhook of Pantry's own Stripe account (Plan 95 step 6). */
  | Readonly<{ kind: "stripeBillingWebhook" }>
  /** External industrial scraper push for Japan indicator prices (Plan 140). */
  | Readonly<{ kind: "marketIndicatorObservations" }>
  | Readonly<{ kind: "emailGoogleWebhook" }>
  | Readonly<{ kind: "whatsappWebhook" }>
  | Readonly<{ kind: "commerceWebhook"; organisationIdRaw: string }>;

export type GatewayIdentityRoute =
  | Readonly<{ kind: "identityLinkChallenge"; tokenRaw: string }>
  | Readonly<{ kind: "completeIdentityLink"; tokenRaw: string }>
  | Readonly<{
      kind: "resolveInstall";
      surfaceKindRaw: string;
      workspaceIdRaw: string;
    }>
  | Readonly<{ kind: "organisationPing"; organisationIdRaw: string }>
  | Readonly<{
      kind: "onboardingActivationAcceptance";
      organisationIdRaw: string;
    }>;

export type GatewayAcceptanceRoute = Readonly<{
  kind: "cafeCommerceAcceptance";
  organisationIdRaw: string;
}>;

export type GatewayRoute =
  | GatewayStaticRoute
  | GatewaySlackRoute
  | OutsideAppsRoute
  | GatewayAdminRoute
  | GatewayWebhookRoute
  | GatewayIdentityRoute
  | GatewayAcceptanceRoute;

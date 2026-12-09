import { describe, expect, it, vi } from "vitest";

import { gmailCleanupAdapter } from "@kiji-kinetics/area-integrations/server/provider-adapters/gmail";
import { slackCleanupAdapter } from "@kiji-kinetics/area-integrations/server/provider-adapters/slack";
import { whatsappCleanupAdapter } from "@kiji-kinetics/area-integrations/server/provider-adapters/whatsapp";
import type { ProviderCleanupCredentials } from "@kiji-kinetics/area-integrations-contract/server/provider-adapter";
import { requireIntegrationAccountId, requireOrganisationId } from "./test-ids";

const ORGANISATION_ID = requireOrganisationId("organisation_cleanup_adapters");
const ACCOUNT_ID = requireIntegrationAccountId("account_cleanup_adapters");
const BEARER_CREDENTIALS: ProviderCleanupCredentials = {
  bearer: { kind: "bearer", value: "provider-bearer" },
  expiringBearer: null,
  oauthTokens: null,
  squareDelegation: null,
};
const OAUTH_CREDENTIALS: ProviderCleanupCredentials = {
  bearer: null,
  expiringBearer: null,
  oauthTokens: {
    kind: "oauth_tokens",
    accessToken: "provider-access",
    refreshToken: "provider-refresh",
    expiry: { kind: "provider_managed" },
  },
  squareDelegation: null,
};
const EXPIRING_BEARER_CREDENTIALS: ProviderCleanupCredentials = {
  bearer: null,
  expiringBearer: {
    kind: "expiring_bearer",
    value: "customer-business-token",
    expiresAt: 1_800_000_000_000,
  },
  oauthTokens: null,
  squareDelegation: null,
};

describe("compiled provider cleanup adapters", providerCleanupAdapterSuite);

function providerCleanupAdapterSuite(): void {
  it("uninstalls the exact Slack application grant", removesSlackInstallation);
  it("revokes the Google refresh token", removesGmailGrant);
  it(
    "removes Meta app subscription only for the last WhatsApp account",
    removesWhatsAppAccess,
  );
}

async function removesSlackInstallation(): Promise<void> {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ ok: true }));
  const result = await slackCleanupAdapter.remove({
    cleanup: {
      cleanupId: "cleanup-slack",
      organisationId: ORGANISATION_ID,
      integrationAccountId: ACCOUNT_ID,
      provider: "slack",
      environment: "development",
      providerAccountId: "T123",
      providerConnectionId: "connection-slack",
      credentialHandles: ["vault:slack"],
    },
    env: {
      SLACK_CLIENT_ID: "slack-client",
      SLACK_CLIENT_SECRET: "slack-secret",
    },
    credentials: BEARER_CREDENTIALS,
    fetcher,
  });
  expect(result).toEqual({ kind: "removed" });
  expect(fetcher).toHaveBeenCalledWith(
    "https://slack.com/api/apps.uninstall",
    expect.objectContaining({
      method: "POST",
      body: new URLSearchParams({
        client_id: "slack-client",
        client_secret: "slack-secret",
        token: "provider-bearer",
      }),
    }),
  );
}

async function removesGmailGrant(): Promise<void> {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 200 }));
  const result = await gmailCleanupAdapter.remove({
    cleanup: {
      cleanupId: "cleanup-gmail",
      organisationId: ORGANISATION_ID,
      integrationAccountId: ACCOUNT_ID,
      provider: "gmail",
      environment: "development",
      providerAccountId: "owner@example.com",
      providerConnectionId: "connection-gmail",
      credentialHandles: ["vault:gmail"],
    },
    env: {},
    credentials: OAUTH_CREDENTIALS,
    fetcher,
  });
  expect(result).toEqual({ kind: "removed" });
  expect(fetcher).toHaveBeenCalledWith(
    "https://oauth2.googleapis.com/revoke",
    expect.objectContaining({
      method: "POST",
      body: new URLSearchParams({ token: "provider-refresh" }),
    }),
  );
}

async function removesWhatsAppAccess(): Promise<void> {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ success: true }));
  const result = await whatsappCleanupAdapter.remove({
    cleanup: {
      cleanupId: "cleanup-whatsapp",
      organisationId: ORGANISATION_ID,
      integrationAccountId: ACCOUNT_ID,
      provider: "whatsapp",
      environment: "development",
      providerAccountId: "phone-number-1",
      providerConnectionId: "connection-whatsapp",
      credentialHandles: [],
      wabaId: "123456789",
      removeApplicationSubscription: true,
    },
    env: {
      WHATSAPP_APP_ID: "app-id",
      WHATSAPP_APP_SECRET: "app-secret",
    },
    credentials: EXPIRING_BEARER_CREDENTIALS,
    fetcher,
  });
  expect(result).toEqual({ kind: "removed" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[0]).toContain("123456789/subscribed_apps");
}

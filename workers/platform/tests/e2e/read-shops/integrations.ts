import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { startOrganisationCodexAuthorization } from "@kiji-kinetics/agent/models/codex-connection";
import { createActiveConnectedIntegration } from "@kiji-kinetics/connections/data/integration-account";
import { persistProviderResourceSnapshot } from "@kiji-kinetics/connections/data/provider-resource";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { requireVaultHandle } from "../../test-ids";
import {
  FakeChatGpt,
  fixtureUser,
  signInToChatGpt,
} from "../chatgpt-subscription-support";
import { sendAs } from "../gmail-mailbox-support";
import type { Member, MemoryFixture } from "../memory-support";
import { operate } from "../operation-support";
import { fixtureDatabase } from "../organisation-database";
import {
  CHANNEL_ID,
  installSlackActorFixture,
  ORGANISATION_ID,
  WORKSPACE_ID,
} from "../slack-journey-support";
import { item } from "../vault-support";

export const LOGIN = {
  username: "buyer@nini.example",
  first: "first-supplier-pass-7Q",
  second: "second-supplier-pass-9Z",
  site: "https://supplier.example.jp",
} as const;

const HOUR = 3_600_000;

export async function openSlackWorkspace(
  slack: Awaited<ReturnType<typeof installSlackActorFixture>>,
  owner: Member,
): Promise<void> {
  const accountId = parseIntegrationAccountId(
    slack.selectedIntegrationAccountId,
  );
  if (!accountId.ok) throw new Error("No Slack account");
  await persistProviderResourceSnapshot({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    integrationAccountId: accountId.value,
    provider: "slack",
    environment: "development",
    resources: Array.from({ length: 60 }, (_, index) => {
      const id =
        index === 0 ? CHANNEL_ID : `C0READS${String(index).padStart(3, "0")}`;
      return {
        canonicalResourceId: id,
        providerResourceId: id,
        providerAccountId: WORKSPACE_ID,
        displayLabel:
          index === 0 ? "#bakery" : `#team-${String(index).padStart(3, "0")}`,
        accessState: index === 7 ? "inaccessible" : "accessible",
        providerRevision: "channel-e2e-1",
        resourceKind: "public_channel",
      } as const;
    }),
    now: Date.now(),
  });
  const effort = await operate(owner, owner, "slack_effort.set", {
    effort: "low",
  });
  expect(effort.status).toBe(200);
}

export async function connectSquare(
  owner: Member,
  name: string,
): Promise<string> {
  const now = Date.now();
  const subject = `square:${name}`;
  const { account } = await createActiveConnectedIntegration(
    fixtureDatabase(),
    {
      organisationId: owner.organisationId,
      provider: "square",
      providerSubjectId: subject,
      environment: "development",
      authMode: "api_key",
      authority: {
        kind: "connection_credential",
        credentialRef: requireVaultHandle(
          "vault:square:integration-operations",
        ),
      },
      grantedScopes: ["read_only"],
      createdByUserId: owner.userId,
      providerAccountId: subject,
      accountKind: "account",
      displayName: name,
      capabilities: [],
      audiencePolicy: { kind: "operator" },
      retentionPolicy: { kind: "organisation_default" },
      now,
    },
  );
  return account.integrationAccountId;
}

export async function connectChatGpt() {
  const chatgpt = new FakeChatGpt();
  chatgpt.install();
  await signInToChatGpt(chatgpt, {
    organisationId: ORGANISATION_ID,
    userId: fixtureUser(),
    reconnect: false,
  });
  const signIn = (at: number) =>
    startOrganisationCodexAuthorization({
      env,
      organisationId: ORGANISATION_ID,
      userId: fixtureUser(),
      now: at,
      reconnect: false,
      signIn: "codex_device",
    });
  expect(await signIn(Date.now() - 24 * HOUR)).toMatchObject({ ok: true });
  return { signIn };
}

export async function fillVault({
  organisationId,
  author: owner,
  reviewer: admin,
}: MemoryFixture) {
  const items = `/v1/control/organisations/${organisationId}/vault/items`;
  const saved = await sendAs(owner, items, {
    kind: "website_login",
    label: "Flour supplier",
    origins: [LOGIN.site],
    username: LOGIN.username,
    password: LOGIN.first,
  });
  const login = item(saved.body);
  const changed = await sendAs(admin, `${items}/${login.itemId}/commands`, {
    kind: "replace_sign_in",
    expectedRevision: 1,
    username: LOGIN.username,
    password: LOGIN.second,
  });
  expect(changed.status).toBe(200);
  const old = item(
    (
      await sendAs(owner, items, {
        kind: "website_login",
        label: "Old packaging shop",
        origins: ["https://packaging.example.jp"],
        username: "old@nini.example",
        password: "old-packaging-pass-1A",
      })
    ).body,
  );
  const removed = await sendAs(owner, `${items}/${old.itemId}/commands`, {
    kind: "remove",
    expectedRevision: 1,
  });
  expect(removed.status).toBe(200);
  return { login, old };
}

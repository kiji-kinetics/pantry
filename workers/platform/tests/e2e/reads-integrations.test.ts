import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { readOrganisationCodexConnection } from "@kiji-kinetics/agent/models/codex-connection";
import { isRecord } from "@kiji-kinetics/std";

import { commerceClient } from "./commerce-support";
import { chatFixture, postJson } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";
import {
  CHANNEL_ID,
  installSlackActorFixture,
  ORGANISATION_ID,
} from "./slack-journey-support";
import {
  connectChatGpt,
  fillVault,
  LOGIN,
  openSlackWorkspace,
} from "./read-shops/integrations";

it(
  "answers which accounts are connected, where the agent answers in Slack and who changed a saved login, and gives no secret",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const slack = await installSlackActorFixture();
    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, reviewer: admin, viewer, outsider } = fixture;
    const base = `/v1/control/organisations/${ORGANISATION_ID}`;
    await openSlackWorkspace(slack, owner);
    const { signIn } = await connectChatGpt();
    const { login, old } = await fillVault(fixture);

    const before = await tableState();
    const agent = new ReadAgent();
    agent.listen();

    const models = await agent.ask(fixture, admin, {
      question: "Is our ChatGPT account still connected?",
      tool: "ai_models_read",
    });
    expect(models.offeredFirst).not.toContain("ai_models_read");
    expect(models.found.slice(0, 3)).toContain("ai_models_read");
    expect(models.answer).toMatchObject({
      inUse: "pantry_platform",
      chatGpt: { state: "connected", signInOpen: false, reason: null },
      claude: { state: "disconnected" },
    });

    const routing = await agent.ask(fixture, admin, {
      question: "エージェントはどのSlackチャンネルで答えますか？",
      tool: "slack_routing_read",
    });
    expect(routing.found.slice(0, 3)).toContain("slack_routing_read");
    const slackPage = await postJson(viewer, `${base}/slack-routing`, null);
    const [connection] = rowsOf(slackPage.body, "connections");
    if (!isRecord(connection)) throw new Error("No Slack on the page");
    expect(routing.answer).toMatchObject({
      effort: "low",
      workspaces: [
        {
          workspaceId: connection.workspaceId,
          accountId: connection.integrationAccountId,
          state: connection.lifecycle,
          shared: false,
          channels: [
            {
              channelId: CHANNEL_ID,
              name: "#bakery",
              addedBy: "E2E Slack Actor",
            },
          ],
          more: false,
        },
      ],
      more: false,
    });

    const connected = await agent.ask(fixture, admin, {
      question: "どのサービスとつながっていますか？",
      tool: "integration_accounts_read",
    });
    expect(connected.found.slice(0, 3)).toContain("integration_accounts_read");
    expect(rowsOf(connected.answer, "accounts")).toContainEqual(
      expect.objectContaining({
        accountId: slack.selectedIntegrationAccountId,
        provider: "slack",
        state: "active",
      }),
    );
    const direct = await agent.ask(fixture, owner, {
      question: "Which shop answers when I write to the agent in Slack?",
      tool: "slack_direct_messages_read",
    });
    expect(direct.found.slice(0, 3)).toContain("slack_direct_messages_read");
    expect(rowsOf(direct.answer, "workspaces")).toEqual([
      {
        workspaceId: connection.workspaceId,
        name: "E2E Slack actor",
        goTo: "not_linked",
      },
    ]);

    const seen = await agent.ask(fixture, admin, {
      question: "アプリから見えるSlackチャンネルの一覧を見せてください。",
      tool: "account_resources_read",
      input: { accountId: slack.selectedIntegrationAccountId, search: null },
    });
    expect(seen.found.slice(0, 3)).toContain("account_resources_read");
    expect(seen.answer).toMatchObject({
      account: { provider: "slack", state: "active" },
      more: true,
    });
    expect(rowsOf(seen.answer, "resources")).toHaveLength(50);
    const one = await agent.ask(fixture, admin, {
      question: "Can the app use the Slack channel team-007?",
      tool: "account_resources_read",
      input: {
        accountId: slack.selectedIntegrationAccountId,
        search: "team-007",
      },
    });
    expect(one.answer).toMatchObject({
      resources: [
        { resourceId: "C0READS007", name: "#team-007", access: "inaccessible" },
      ],
      more: false,
    });

    const vault = await agent.ask(fixture, admin, {
      question: "小麦粉の仕入先のサイトのログインは保存してありますか？",
      tool: "vault_items_read",
    });
    expect(vault.found.slice(0, 3)).toContain("vault_items_read");
    const [kept] = rowsOf(vault.answer, "items");
    if (!isRecord(kept)) throw new Error("No item");
    expect(Object.keys(kept).sort()).toEqual([
      "changedAt",
      "createdAt",
      "itemId",
      "kind",
      "name",
      "passwordChangedAt",
      "store",
    ]);
    expect(vault.answer).toMatchObject({
      store: { kind: "pantry", reachable: true },
      items: [
        { itemId: login.itemId, name: "Flour supplier", kind: "website_login" },
      ],
      more: false,
    });
    const events = await agent.ask(fixture, admin, {
      question: "Who changed the password of the flour supplier?",
      tool: "vault_events_read",
      input: { itemId: login.itemId },
    });
    expect(events.found.slice(0, 3)).toContain("vault_events_read");
    expect(events.answer).toMatchObject({
      events: [
        { kind: "sign_in_replaced", person: "memory-reviewer" },
        { kind: "item_added", person: "E2E Slack Owner" },
      ],
      more: false,
    });
    const history = await agent.ask(fixture, admin, {
      question: "Vaultからログインを消した人は誰ですか？",
      tool: "vault_events_read",
      input: { itemId: null },
    });
    expect(history.found.slice(0, 3)).toContain("vault_events_read");
    expect(rowsOf(history.answer, "events")[0]).toMatchObject({
      kind: "item_removed",
      itemId: old.itemId,
      name: "Old packaging shop",
      person: "E2E Slack Owner",
    });

    expect(await tableState()).toEqual(before);

    await readOrganisationCodexConnection({
      env,
      organisationId: ORGANISATION_ID,
      now: Date.now(),
      reconcile: false,
    });
    const started = await signIn(Date.now());
    if (!started.ok || started.value.kind !== "authorizing")
      throw new Error("No open sign-in");
    const open = await readOnPage(viewer, "ai_models.read", {});
    expect(open.body).toMatchObject({
      view: { chatGpt: { state: "connected", signInOpen: true } },
    });
    const answers = JSON.stringify([
      models,
      routing,
      seen,
      one,
      vault,
      events,
      history,
      open,
    ]);
    for (const secret of [
      ...signInValues(started.value.attempt),
      LOGIN.username,
      LOGIN.first,
      LOGIN.second,
      LOGIN.site,
      "xoxb-",
      "vault:",
    ])
      expect(answers).not.toContain(secret);

    const missing = await Promise.all([
      readOnPage(viewer, "vault_events.read", { itemId: "vault_item_unknown" }),
      readOnPage(viewer, "account_resources.read", {
        accountId: "integration_unknown",
        search: null,
      }),
    ]);
    expect(missing.map(({ status }) => status)).toEqual([404, 404]);
    const closed = await Promise.all([
      readOnPage(outsider, "vault_items.read", {}),
      readOnPage(outsider, "vault_events.read", { itemId: login.itemId }),
      readOnPage(outsider, "ai_models.read", {}),
      readOnPage(outsider, "slack_routing.read", {}),
      readOnPage(outsider, "integration_accounts.read", {}),
      readOnPage(outsider, "slack_direct_messages.read", {}),
      readOnPage(outsider, "account_resources.read", {
        accountId: slack.selectedIntegrationAccountId,
        search: null,
      }),
    ]);
    expect(closed.map(({ status }) => status)).toEqual(closed.map(() => 404));
    expect(JSON.stringify(closed)).not.toContain("supplier");

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-integrations.json",
      {
        method: "PUT",
        body: JSON.stringify({
          models: models.answer,
          slack: routing.answer,
          accounts: connected.answer,
          directMessages: direct.answer,
          channel: one.answer,
          vault: vault.answer,
          events: events.answer,
          history: history.answer,
          missing: missing.map(({ status }) => status),
          outsideTheShop: closed.map(({ status }) => status),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

function signInValues(attempt: object): readonly string[] {
  const values = Object.entries(attempt)
    .filter(([name]) => /code|url|uri/iu.test(name))
    .map(([, value]: [string, unknown]) => value)
    .filter((value) => typeof value === "string");
  expect(values.length).toBeGreaterThan(0);
  return values;
}

async function tableState() {
  const [cursors, signIns] = await Promise.all([
    fixtureDatabase()
      .prepare("SELECT COUNT(*) AS count FROM provider_resource_cursor")
      .first(),
    fixtureDatabase()
      .prepare(
        "SELECT attempt_id, lifecycle, updated_at FROM organisation_codex_authorization_attempt ORDER BY attempt_id",
      )
      .all(),
  ]);
  return { cursors, signIns: signIns.results };
}

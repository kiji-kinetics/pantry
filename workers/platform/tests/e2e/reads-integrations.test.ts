// What an agent reads of the connections and the Vault of a shop (FND-12).
// The shop has Slack with many channels, a ChatGPT account and a sign-in that
// a person left open, and a supplier login whose password an administrator
// changed. A member asks the agent, half of the time in Japanese. Each answer
// is the answer of the page, without the values that stay on the page, and
// the reads leave each table as it was.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  readOrganisationCodexConnection,
  startOrganisationCodexAuthorization,
} from "@kiji-kinetics/agent/models/codex-connection";
import { persistProviderResourceSnapshot } from "@kiji-kinetics/connections/data/provider-resource";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";

import { mutationHeaders } from "./access-route-support";
import {
  FakeChatGpt,
  fixtureUser,
  signInToChatGpt,
} from "./chatgpt-subscription-support";
import { commerceClient } from "./commerce-support";
import { sendAs } from "./gmail-mailbox-support";
import { chatFixture, postJson } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";
import {
  CHANNEL_ID,
  installSlackActorFixture,
  ORGANISATION_ID,
  WORKSPACE_ID,
} from "./slack-journey-support";
import { item } from "./vault-support";

const LOGIN = {
  username: "buyer@nini.example",
  first: "first-supplier-pass-7Q",
  second: "second-supplier-pass-9Z",
  site: "https://supplier.example.jp",
} as const;
const HOUR = 3_600_000;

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
    const accountId = parseIntegrationAccountId(
      slack.selectedIntegrationAccountId,
    );
    if (!accountId.ok) throw new Error("No Slack account");
    // More channels than one page of the account shows.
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
    const effort = await exports.default.fetch(
      `https://localhost${base}/inference/slack-reasoning-effort`,
      {
        method: "PUT",
        headers: mutationHeaders(owner.session),
        body: JSON.stringify({ effort: "low" }),
      },
    );
    expect(effort.status).toBe(200);

    // The owner connected ChatGPT. Another sign-in was started and forgotten.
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

    // The Vault: the owner saves a login, the admin changes its password.
    const items = `${base}/vault/items`;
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

    const before = await tableState();
    const agent = new ReadAgent();
    agent.listen();

    // 1. The model account. The open sign-in is too old, so it does not count.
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

    // 2. Slack: the channel of the shop, as the page routes it.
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

    // 3. The channels that the app sees. The answer says that more exist.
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

    // 4. The Vault: the name, the kind and the state, and who changed it.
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

    // 5. No read made a page cursor, and none closed the old sign-in.
    expect(await tableState()).toEqual(before);

    // 6. The page closes the old sign-in, and a person starts a new one. The
    //    agent says that a sign-in is open, and not how to finish it.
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

    // 7. An unknown id is missing, and a person outside the shop reads nothing.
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
      readOnPage(outsider, "account_resources.read", {
        accountId: slack.selectedIntegrationAccountId,
        search: null,
      }),
    ]);
    expect(closed.map(({ status }) => status)).toEqual([
      404, 404, 404, 404, 404,
    ]);
    expect(JSON.stringify(closed)).not.toContain("supplier");

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-integrations.json",
      {
        method: "PUT",
        body: JSON.stringify({
          models: models.answer,
          slack: routing.answer,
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

/** Each text of an open sign-in that lets a person finish it. */
function signInValues(attempt: object): readonly string[] {
  const values = Object.entries(attempt)
    .filter(([name]) => /code|url|uri/iu.test(name))
    .map(([, value]: [string, unknown]) => value)
    .filter((value) => typeof value === "string");
  expect(values.length).toBeGreaterThan(0);
  return values;
}

/** What the pages of these reads can write: page cursors and old sign-ins. */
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

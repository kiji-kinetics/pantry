import { exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { commerceClient } from "./commerce-support";
import { chatFixture, joinMember, type Member } from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  agentKnowsTheEnd,
  allowWaitingOperation,
  answerOnlyCard,
  operate,
  undoOperation,
  waitingOperations,
} from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { readOnPage, rowsOf } from "./read-journey-support";
import {
  connectChatGpt,
  connectSquare,
  openSlackWorkspace,
} from "./read-shops/integrations";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";
import {
  CHANNEL_ID,
  installSlackActorFixture,
  ORGANISATION_ID,
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
  threadAnswers,
  WORKSPACE_ID,
} from "./slack-journey-support";
import { toolValue } from "./tool-answer-support";

const NIGHT_CHANNEL = "C0NIGHT001";
const ACCOUNT_CHANGE = ["integration.account.change"];
const SLACK_CHANGE = ["integration.slack.change"];
const shop = { organisationId: ORGANISATION_ID };

it(
  "an owner stops Slack by its name in a chat, the agent then hears nothing there, and each other step on the integrations keeps its person and its end",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const installed = await installSlackActorFixture();
    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, reviewer: admin, viewer, outsider } = fixture;
    const operator = await joinMember(
      ORGANISATION_ID,
      "night-baker",
      "operator",
    );
    await openSlackWorkspace(installed, owner);
    const station = await connectSquare(owner, "Station shop");
    const market = await connectSquare(owner, "Market stall");
    const slack = slackSimulator();
    network.use(
      slack.handler,
      http.get("https://slack.com/api/conversations.list", () =>
        HttpResponse.json({
          ok: true,
          channels: [
            channel(CHANNEL_ID, "bakery"),
            channel(NIGHT_CHANNEL, "night"),
          ],
          response_metadata: { next_cursor: "" },
        }),
      ),
    );
    expect(await mention("Ev_BEFORE_STOP", "1787502100.000001")).toBe(
      "case_accepted",
    );
    await expect
      .poll(() => threadAnswers(slack.messages, "1787502100.000001"), {
        timeout: 30_000,
      })
      .toHaveLength(1);

    const reading = installScriptedModel({
      LISTACCOUNTS: {
        tool: "integration_accounts_read",
        args: {},
        ask: ["portal.pages.read"],
      },
    });
    await scriptedChat(fixture, owner, "LISTACCOUNTS");
    const listed = accountsIn(
      toolValue(lastScriptedOutput(reading, "LISTACCOUNTS")),
    );
    const slackAccount = listed.find(({ provider }) => provider === "slack");
    if (slackAccount === undefined) throw new Error("The agent found no Slack");
    expect(listed.map(({ name, state }) => [name, state])).toEqual(
      expect.arrayContaining([
        [slackAccount.name, "active"],
        ["Station shop", "active"],
        ["Market stall", "active"],
      ]),
    );

    const scripts: ScriptedTools = {
      NEWCHANNELS: {
        tool: "integration_account_resources_refresh",
        args: { accountId: slackAccount.accountId },
        ask: ACCOUNT_CHANGE,
      },
      ANSWERNIGHT: {
        tool: "slack_channel_bind",
        args: { workspaceId: WORKSPACE_ID, channelId: NIGHT_CHANNEL },
        ask: SLACK_CHANGE,
      },
      THINKMORE: {
        tool: "slack_effort_set",
        args: { effort: "high" },
        ask: SLACK_CHANGE,
      },
      USEMARKET: {
        tool: "integration_account_default_set",
        args: { accountId: market },
        ask: ACCOUNT_CHANGE,
      },
      REMOVESTATION: {
        tool: "integration_account_remove",
        args: { accountId: station },
        ask: ACCOUNT_CHANGE,
      },
      STOPSLACK: {
        tool: "integration_account_disable",
        args: { accountId: slackAccount.accountId },
        ask: ACCOUNT_CHANGE,
      },
      ASKCHATGPT: {
        tool: "ai_model_select",
        args: { account: "codex_subscription" },
        ask: ["integration.ai_model.select"],
      },
    };
    const journey = installScriptedModel(scripts);

    const night = { workspaceId: WORKSPACE_ID, channelId: NIGHT_CHANNEL };
    expect(
      await operate(shop, admin, "slack_channel.bind", night),
    ).toMatchObject({ status: 404, body: { error: "slack_channel_unknown" } });
    const refreshing = await scriptedChat(fixture, admin, "NEWCHANNELS");
    expect(await allowWaitingOperation(shop, admin, refreshing)).toMatchObject({
      body: { outcome: { changed: true, found: 2 } },
    });
    expect(
      (
        await operate(shop, admin, "integration_account.resources_refresh", {
          accountId: slackAccount.accountId,
        })
      ).body,
    ).toMatchObject({ outcome: { changed: false, found: 2 } });

    const binding = await scriptedChat(fixture, admin, "ANSWERNIGHT");
    const bound = await answerOnlyCard(shop, admin, "allow");
    expect(JSON.stringify(bound.card)).toContain("#night");
    expect(bound.body).toMatchObject({ outcome: { changed: true } });
    await agentKnowsTheEnd(admin, binding);
    expect(
      (await operate(shop, owner, "slack_channel.bind", night)).body,
    ).toMatchObject({ outcome: { changed: false } });
    expect(await slackChannels(viewer)).toEqual(["#bakery", "#night"]);

    const effort = async () =>
      pageView(await readOnPage(viewer, "slack_routing.read", {})).effort;
    await scriptedChat(fixture, admin, "THINKMORE");
    expect(await waitingOperations(shop, owner)).toEqual([]);
    const louder = await answerOnlyCard(shop, admin, "allow");
    expect(louder.body).toMatchObject({
      outcome: { effort: "high", changed: true, before: "low" },
    });
    expect(await effort()).toBe("high");
    const quieter = await undoOperation(shop, admin, louder.card);
    expect(quieter.status, JSON.stringify(quieter.body)).toBe(200);
    expect(await effort()).toBe("low");

    const first = await operate(
      shop,
      admin,
      "integration_account.default_set",
      {
        accountId: station,
      },
    );
    expect(first.body).toMatchObject({
      outcome: { changed: true, before: null },
    });
    await scriptedChat(fixture, admin, "USEMARKET");
    const main = await answerOnlyCard(shop, admin, "allow");
    expect(JSON.stringify(main.card)).toContain("Station shop");
    expect(JSON.stringify(main.card)).toContain("Market stall");
    expect(await mainSquare(viewer)).toEqual(["Market stall"]);
    const back = await undoOperation(shop, admin, main.card);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await mainSquare(viewer)).toEqual(["Station shop"]);

    const removing = await scriptedChat(fixture, admin, "REMOVESTATION");
    const kept = await answerOnlyCard(shop, admin, "refuse");
    expect(JSON.stringify(kept.card)).toContain("Station shop");
    await agentKnowsTheEnd(admin, removing);
    expect(await states(viewer)).toMatchObject({ "Station shop": "active" });
    for (const person of [operator, viewer, outsider])
      for (const step of ["disable", "remove"])
        expect(
          (
            await operate(shop, person, `integration_account.${step}`, {
              accountId: station,
            })
          ).status,
        ).toBe(404);
    const remove = () =>
      operate(shop, owner, "integration_account.remove", {
        accountId: station,
      });
    expect((await remove()).body).toMatchObject({ outcome: { changed: true } });
    expect((await remove()).body).toMatchObject({
      outcome: { changed: false },
    });
    expect(Object.keys(await states(viewer))).not.toContain("Station shop");

    const stopping = await scriptedChat(fixture, owner, "STOPSLACK");
    expect(await states(viewer)).toMatchObject({
      [slackAccount.name]: "active",
    });
    const stop = await answerOnlyCard(shop, owner, "allow");
    const card = JSON.stringify(stop.card.facts);
    expect(card).toContain(slackAccount.name);
    expect(card).toContain(
      "The agent does not answer or post in this Slack workspace.",
    );
    expect(card).not.toContain(slackAccount.accountId);
    expect(stop.body).toMatchObject({ outcome: { changed: true } });
    await agentKnowsTheEnd(owner, stopping);
    expect(journey.followUps.at(-1)).toContain("A person allowed it");
    expect(await states(viewer)).toMatchObject({
      [slackAccount.name]: "disabled",
      "Market stall": "active",
    });
    const posts = slack.messages.length;
    const silent = await mention("Ev_AFTER_STOP", "1787502200.000001");
    expect(silent).not.toBe("case_accepted");
    const version = await configurationVersion();
    await scriptedChat(fixture, owner, "STOPSLACK");
    expect(toolValue(lastScriptedOutput(journey, "STOPSLACK"))).toMatchObject({
      kind: "operation_done",
      outcome: { changed: false },
    });
    expect(await waitingOperations(shop, owner)).toEqual([]);
    expect(
      (
        await operate(shop, admin, "integration_account.disable", {
          accountId: slackAccount.accountId,
        })
      ).body,
    ).toMatchObject({ outcome: { changed: false } });
    expect(await configurationVersion()).toBe(version);
    expect(slack.messages).toHaveLength(posts);
    const paused = await operate(shop, admin, "integration_account.disable", {
      accountId: market,
    });
    expect(paused.body).toMatchObject({ outcome: { changed: true } });

    expect(
      await operate(shop, admin, "ai_model.select", {
        account: "codex_subscription",
      }),
    ).toMatchObject({ status: 409 });
    await connectChatGpt();
    const asking = await scriptedChat(fixture, admin, "ASKCHATGPT");
    const model = await answerOnlyCard(shop, admin, "allow");
    expect(model.body).toMatchObject({
      outcome: {
        account: "codex_subscription",
        changed: true,
        before: "pantry_platform",
      },
    });
    await agentKnowsTheEnd(admin, asking);
    expect(await modelInUse(viewer)).toBe("codex_subscription");
    const kiji = await undoOperation(shop, admin, model.card);
    expect(kiji.status, JSON.stringify(kiji.body)).toBe(200);
    expect(await modelInUse(viewer)).toBe("pantry_platform");

    const byAgent = await activityCounts(shop, "agent");
    expect(byAgent).toEqual([
      { operation: "ai_model.select", status: "done", n: 1 },
      { operation: "integration_account.default_set", status: "done", n: 1 },
      { operation: "integration_account.disable", status: "done", n: 2 },
      { operation: "integration_account.remove", status: "failed", n: 1 },
      {
        operation: "integration_account.resources_refresh",
        status: "done",
        n: 1,
      },
      { operation: "slack_channel.bind", status: "done", n: 1 },
      { operation: "slack_effort.set", status: "done", n: 1 },
    ]);
    await writeArtifact("plan-200/integration-operations.json", {
      listed,
      stopCard: stop.card,
      slackAfterStop: silent,
      accountsAtTheEnd: await states(viewer),
      byAgent,
      byPage: await activityCounts(shop, "page"),
    });
  },
);

const channel = (id: string, name: string) => ({
  id,
  name,
  is_private: false,
  is_member: true,
  updated: 17,
});

async function mention(eventId: string, ts: string): Promise<unknown> {
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId,
        messageTs: ts,
        threadTs: ts,
        text: "<@U0PANTRY> How is the croissant dough?",
      }),
    ),
  );
  const body: unknown = await response.json();
  return isRecord(body) ? (body.durableMode ?? body) : null;
}

function accountsIn(view: unknown) {
  return rowsOf(view, "accounts").map((row) => {
    if (!isRecord(row)) throw new Error("No account");
    return {
      accountId: String(row.accountId),
      provider: String(row.provider),
      name: String(row.name),
      state: String(row.state),
      main: row.main === true,
    };
  });
}

function pageView(
  read: Awaited<ReturnType<typeof readOnPage>>,
): Record<string, unknown> {
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  if (!isRecord(read.body) || !isRecord(read.body.view))
    throw new Error("The page has no view");
  return read.body.view;
}

async function accountsOnPage(person: Member) {
  return accountsIn(
    pageView(await readOnPage(person, "integration_accounts.read", {})),
  );
}

async function states(person: Member): Promise<Record<string, string>> {
  return Object.fromEntries(
    (await accountsOnPage(person)).map(({ name, state }) => [name, state]),
  );
}

async function mainSquare(person: Member): Promise<readonly string[]> {
  return (await accountsOnPage(person))
    .filter(({ provider, main }) => provider === "square" && main)
    .map(({ name }) => name);
}

async function slackChannels(person: Member): Promise<readonly unknown[]> {
  const view = pageView(await readOnPage(person, "slack_routing.read", {}));
  const [workspace] = rowsOf(view, "workspaces");
  return rowsOf(workspace, "channels")
    .map((row) => (isRecord(row) ? row.name : null))
    .sort();
}

async function modelInUse(person: Member): Promise<unknown> {
  return pageView(await readOnPage(person, "ai_models.read", {})).inUse;
}

function configurationVersion(): Promise<unknown> {
  return fixtureDatabase()
    .prepare(
      "SELECT configuration_version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(ORGANISATION_ID)
    .first("configuration_version");
}

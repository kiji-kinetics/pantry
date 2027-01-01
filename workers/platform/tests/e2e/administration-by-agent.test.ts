import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  activityCounts,
  agentKnowsTheEnd,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { allowWithPasskey } from "./passkey-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { connectSquare } from "./read-shops/integrations";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";
import { toolValue } from "./tool-answer-support";

declare module "vitest" {
  interface TaskMeta {
    administrationByAgent?: Record<string, unknown>;
  }
}

const MEMBERS = ["organisation.member.manage"];
const INVITED = "haru.sato@example.com";

it(
  "the owner invites a person, sets a role and stops Square by chat, with one passkey tap for each step that gives access",
  administrationJourney,
  300_000,
);

async function administrationJourney(context: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, organisationId } = fixture;
  const baker = await joinMember(organisationId, "gate-baker", "viewer");
  const square = await connectSquare(owner, "Station shop");

  const reading = installScriptedModel({
    WHOISHERE: {
      tool: "members_read",
      args: {},
      ask: ["portal.pages.read"],
    },
  });
  await scriptedChat(fixture, owner, "WHOISHERE");
  const people = toolValue(lastScriptedOutput(reading, "WHOISHERE"));
  expect(JSON.stringify(people)).toContain(baker.personId);

  const scripts: ScriptedTools = {
    INVITEHARU: {
      tool: "member_invite",
      args: { email: INVITED, role: "operator" },
      ask: MEMBERS,
    },
    MAKEBAKER: {
      tool: "member_role_set",
      args: { personId: baker.personId, role: "operator" },
      ask: MEMBERS,
    },
    STOPSQUARE: {
      tool: "integration_account_disable",
      args: { accountId: square },
      ask: ["integration.account.change"],
    },
  };
  installScriptedModel(scripts);

  const invited = await byAgent(fixture, owner, "INVITEHARU");
  const roleSet = await byAgent(fixture, owner, "MAKEBAKER");
  const stopped = await byAgent(fixture, owner, "STOPSQUARE");
  expect(
    [invited, roleSet, stopped].map(({ level, taps }) => [level, taps]),
  ).toEqual([
    [4, 1],
    [4, 1],
    [3, 0],
  ]);

  const members = await viewOf(owner, "members.read");
  expect(JSON.stringify(members)).toContain(INVITED);
  expect(
    rowsOf(isRecord(members) ? members.members : null, "list")
      .filter(isRecord)
      .find(({ personId }) => personId === baker.personId),
  ).toMatchObject({ role: "operator" });
  const accounts = await viewOf(owner, "integration_accounts.read");
  expect(
    rowsOf(accounts, "accounts")
      .filter(isRecord)
      .find(({ accountId }) => accountId === square),
  ).toMatchObject({ state: "disabled" });
  expect(await waitingOperations(owner, owner)).toEqual([]);

  const again = await operate(owner, owner, "integration_account.disable", {
    accountId: square,
  });
  expect(again.body).toMatchObject({ outcome: { changed: false } });

  context.task.meta.administrationByAgent = {
    invited,
    roleSet,
    stopped,
    byAgent: await activityCounts(owner, "agent"),
  };
}

async function viewOf(person: Member, id: string): Promise<unknown> {
  const { status, body } = await readOnPage(person, id, {});
  expect(status, JSON.stringify(body)).toBe(200);
  return isRecord(body) ? body.view : null;
}

async function byAgent(
  fixture: MemoryFixture,
  owner: Member,
  word: string,
): Promise<Readonly<{ level: number; taps: number; answer: unknown }>> {
  const chat = await scriptedChat(fixture, owner, word);
  const [card, ...others] = await waitingOperations(owner, owner);
  expect(others).toEqual([]);
  if (card === undefined) throw new Error(`No card waits for ${word}`);
  const pressed = await decideOperation(owner, owner, card, "allow");
  if (card.level === 4) {
    expect(pressed).toMatchObject({
      status: 401,
      body: { error: "approval_step_up_required" },
    });
    expect(await waitingOperations(owner, owner)).toHaveLength(1);
  }
  const allowed =
    card.level === 4
      ? await allowWithPasskey(owner.organisationId, owner, card)
      : pressed;
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  await agentKnowsTheEnd(owner, chat);
  return {
    level: card.level,
    taps: card.level === 4 ? 1 : 0,
    answer: allowed.body,
  };
}

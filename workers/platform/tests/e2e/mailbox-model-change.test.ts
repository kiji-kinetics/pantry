import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  encodeMailboxSetupAgentChoice,
  mailboxModelConsentRequest,
} from "@kiji-kinetics/control-api";
import { parseMailAgentState } from "@kiji-kinetics/control-api/portal/mail-agent";
import { isRecord } from "@kiji-kinetics/std";
import { PI_PLATFORM_EMBEDDED_HARNESS_ADAPTERS } from "@kiji-kinetics/agent/actors/pi-embedded-adapter";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";
import { setUpMailbox } from "@kiji-kinetics/area-inbox/ui/features/mail-setup/turn-on";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import {
  cardButtons,
  installOperationsChannel,
  slackSimulator,
} from "./slack-journey-support";
import {
  acceptMailboxModel,
  arriveAndEvaluate,
  connectGmailMailbox,
  DraftingAgent,
  FakeGmailMailbox,
  finishReplyTurns,
  mailboxConnector,
  portalSetupTransport,
  readPlan,
  readReplyTurns,
  reviewOf,
  runDueMailWork,
  sendAs,
} from "./gmail-mailbox-support";

const ADDRESS = "model-change@example.test";
const CUSTOMER_TEXT = "Is my tart order ready for Friday?";
const DRAFT = "Thank you. Your tart order is ready on Friday.";
const REMOVED_MODEL = "moonshotai/kimi-k3";

it(
  "holds new mail after the mailbox's model left the list, says so in the Inbox and once in Slack, and drafts it on the new default after the owner accepts",
  { timeout: 240_000 },
  mailboxModelChangeJourney,
);

async function mailboxModelChangeJourney({
  task,
  onTestFinished,
}: TestContext): Promise<void> {
  env.PANTRY_PLATFORM_PI_MODEL = REMOVED_MODEL;
  const adapters: Record<string, unknown> =
    PI_PLATFORM_EMBEDDED_HARNESS_ADAPTERS;
  const removedAdapter = adapters[REMOVED_MODEL];
  onTestFinished(() => {
    delete env.PANTRY_PLATFORM_PI_MODEL;
    adapters[REMOVED_MODEL] = removedAdapter;
  });
  const {
    organisationId,
    author: owner,
    viewer,
  } = await installMemoryFixture();
  await installOperationsChannel(organisationId, owner.userId);
  const slack = slackSimulator();
  const gmail = new FakeGmailMailbox({
    address: ADDRESS,
    sender: "Customer <customer@example.test>",
    subject: "A tart order",
    text: CUSTOMER_TEXT,
  });
  gmail.serve();
  const model = new DraftingAgent(DRAFT);
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      model.answer.bind(model),
    ),
  );
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "modelchange",
    address: ADDRESS,
  });
  const mailboxPath = `/v1/control/organisations/${organisationId}/agent-mailboxes/${account}`;
  const plan = () =>
    readPlan(
      owner,
      `${mailboxPath}/setup?agent=${encodeURIComponent(encodeMailboxSetupAgentChoice({ kind: "automatic" }))}`,
    );
  await acceptMailboxModel(organisationId, owner);
  await setUpMailbox(
    portalSetupTransport(owner),
    { organisationId, integrationAccountId: account },
    { kind: "automatic" },
    true,
    null,
    "en",
  );
  const connector = await mailboxConnector(organisationId, account);
  await runDueMailWork(connector);
  const arrive = (thread: string) =>
    arriveAndEvaluate(gmail, owner, organisationId, mailboxPath, connector, [
      thread,
    ]);
  const agentOf = async (person: Member) =>
    parseMailAgentState(await portalSetupTransport(person).read(mailboxPath));
  const cards = () =>
    slack.messages.filter((message) => message.text?.includes(ADDRESS));

  expect(await arrive("before_release")).toMatchObject({
    kind: "evaluated",
    admitted: 1,
  });
  await finishReplyTurns(connector);
  expect(gmail.drafts.size).toBe(1);
  expect(new Set(model.models)).toEqual(new Set([REMOVED_MODEL]));
  expect(await agentOf(owner)).toEqual({ kind: "on", address: ADDRESS });
  const callsBefore = model.models.length;

  delete adapters[REMOVED_MODEL];
  delete env.PANTRY_PLATFORM_PI_MODEL;
  const changed = await plan();
  expect(changed.plan?.model).toMatchObject({
    kind: "consent_needed",
    review: { model: PLATFORM_DEFAULT_PI_MODEL, name: "Gemini 4 Hydrogen" },
  });
  const held = {
    kind: "held",
    address: ADDRESS,
    reason: { kind: "model_terms", model: "Gemini 4 Hydrogen" },
  };
  expect(await agentOf(viewer)).toEqual(held);
  expect(cards()).toHaveLength(0);

  expect(await arrive("after_release")).toMatchObject({
    kind: "evaluated",
    admitted: 1,
  });
  await runDueMailWork(connector);
  expect(gmail.drafts.size).toBe(1);
  expect(model.models).toHaveLength(callsBefore);
  expect(await runInDurableObject(connector, readReplyTurns)).toHaveLength(1);

  await runDueMailWork(connector);
  expect(model.models).toHaveLength(callsBefore);
  expect(await runInDurableObject(connector, readReplyTurns)).toHaveLength(1);
  expect(cards()).toHaveLength(1);
  const card = cards()[0];
  expect(card?.text).toContain("Gemini 4 Hydrogen");
  expect(card?.text).toContain("an owner or admin must accept");
  expect(card?.text).not.toContain(CUSTOMER_TEXT);
  expect(card?.text).not.toContain("A tart order");
  expect(cardButtons(card)).toEqual(["mail_model_open"]);
  const waitingCard = { text: card?.text, url: buttonUrl(card) };
  expect(buttonUrl(card)).toMatch(
    new RegExp(`/inbox\\?settings=${encodeURIComponent(account)}$`, "u"),
  );

  const review = reviewOf(changed.plan);
  expect(
    await sendAs(
      viewer,
      `${mailboxPath}/model-consent`,
      mailboxModelConsentRequest(review),
    ),
  ).toMatchObject({ status: 404 });
  const accepted = await sendAs(
    owner,
    `${mailboxPath}/model-consent`,
    mailboxModelConsentRequest(review),
  );
  expect(accepted, JSON.stringify(accepted)).toMatchObject({ status: 200 });
  await expect
    .poll(
      async () => {
        await runAlarmHandler(connector);
        const waiting = await runInDurableObject(connector, readReplyTurns);
        return { drafts: gmail.drafts.size, waiting: waiting.length };
      },
      { timeout: 30_000, interval: 200 },
    )
    .toEqual({ drafts: 2, waiting: 0 });
  expect(cards()).toHaveLength(1);
  expect(card?.text).toBe(
    `Mail to ${ADDRESS} gets agent replies again. The data terms of Gemini 4 Hydrogen are accepted.`,
  );
  expect(cardButtons(card)).toEqual([]);
  expect(new Set(model.models.slice(callsBefore))).toEqual(
    new Set([PLATFORM_DEFAULT_PI_MODEL]),
  );
  expect(await agentOf(owner)).toEqual({ kind: "on", address: ADDRESS });
  expect(gmail.unexpected).toEqual([]);

  Object.assign(task.meta, {
    mailboxModelChange: {
      removedModel: REMOVED_MODEL,
      setupAfterRelease: changed.plan?.model,
      inboxWhileWaiting: held,
      slackCard: waitingCard,
      slackCardAfterAcceptance: card?.text,
      draftsWhileWaiting: 1,
      ownerAcceptance: accepted.status,
      draftsAfterAcceptance: gmail.drafts.size,
      requestedModels: model.models,
    },
  });
}

function buttonUrl(card: Record<string, string> | undefined): string | null {
  const blocks: unknown = JSON.parse(card?.blocks ?? "[]");
  if (!Array.isArray(blocks)) return null;
  for (const block of blocks) {
    if (!isRecord(block) || !Array.isArray(block.elements)) continue;
    for (const element of block.elements)
      if (isRecord(element) && typeof element.url === "string")
        return element.url;
  }
  return null;
}

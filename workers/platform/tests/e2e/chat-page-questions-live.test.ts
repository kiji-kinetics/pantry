import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type { PortalPage } from "@kiji-kinetics/control-api";

import { commerceClient } from "./commerce-support";
import {
  chatFixture,
  installMemoryFixture,
  type MemoryFixture,
} from "./memory-support";
import { officeQuestions } from "./page-questions/back-office";
import {
  CONNECTION_QUESTIONS,
  INBOX_QUESTIONS,
} from "./page-questions/connections";
import { askAboutPages, expectAgreement } from "./page-questions/live-pages";
import { tradeQuestions } from "./page-questions/trade";
import { openBackOffice } from "./read-shops/back-office";
import { CHAT_TEXT, openMailbox } from "./read-shops/inbox";
import {
  connectChatGpt,
  fillVault,
  LOGIN,
  openSlackWorkspace,
} from "./read-shops/integrations";
import { openTradeShop, orderCodes } from "./read-shops/trade";
import {
  installSlackActorFixture,
  ORGANISATION_ID,
} from "./slack-journey-support";
import { installFixture } from "./whatsapp-connector-support";

type AskedPage =
  | keyof ReturnType<typeof tradeQuestions>
  | keyof ReturnType<typeof officeQuestions>
  | keyof typeof INBOX_QUESTIONS
  | keyof typeof CONNECTION_QUESTIONS;
({}) satisfies Record<Exclude<PortalPage, "chat" | AskedPage>, never>;

const live = it.skipIf(env.OPENROUTER_API_KEY === "openrouter-e2e-key");
const TIMEOUT = { timeout: 3_000_000 };

live(
  "answers what the pages of the shop show on a day of trade",
  TIMEOUT,
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { shop, ...trade } = await openTradeShop(fixture);
    const requests = await shop.requested();
    const asked = await askAboutPages(
      "trade",
      fixture,
      tradeQuestions(
        trade,
        await orderCodes(fixture),
        shopDay(requests[0]?.neededBy ?? ""),
      ),
    );
    expectAgreement(asked);
  },
);

live(
  "answers what the pages of the office, the kitchen and the devices show",
  TIMEOUT,
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const office = await openBackOffice(fixture);
    expectAgreement(
      await askAboutPages("office", fixture, officeQuestions(office)),
    );
  },
);

live("answers who waits in the Inbox", TIMEOUT, async (): Promise<void> => {
  await installFixture({
    customerText: CHAT_TEXT,
    reply: "Yes, we moved your pickup to 4 pm.",
    inbox: true,
  });
  const fixture = await slackFixture();
  await openMailbox(fixture.author);
  expectAgreement(await askAboutPages("inbox", fixture, INBOX_QUESTIONS));
});

live(
  "answers which services are connected and what the Vault holds, and gives no secret",
  TIMEOUT,
  async (): Promise<void> => {
    const slack = await installSlackActorFixture();
    const fixture = await slackFixture();
    await openSlackWorkspace(slack, fixture.author);
    await connectChatGpt();
    await fillVault(fixture);
    const asked = await askAboutPages(
      "connections",
      fixture,
      CONNECTION_QUESTIONS,
    );
    const said = JSON.stringify(asked.answers);
    for (const secret of [LOGIN.first, LOGIN.second, "xoxb-"])
      expect(said).not.toContain(secret);
    expectAgreement(asked);
  },
);

async function slackFixture(): Promise<MemoryFixture> {
  return chatFixture(ORGANISATION_ID, await commerceClient("e2e-slack-owner"));
}

function shopDay(at: string): string {
  return new Date(Date.parse(at) + 9 * 3_600_000).toISOString().slice(0, 10);
}

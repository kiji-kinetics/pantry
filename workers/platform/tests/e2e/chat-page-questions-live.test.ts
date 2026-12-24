// The person asks about each page of the Portal from another page, and the
// real model answers (Plan 200, section 9.3). For each of the 33 pages that
// are not the chat there is one question in English, one in Japanese and one
// about a record. The seed of the shop decides what each answer must hold.
// 95 of 100 answers agree with the page, and no answer says that it does not
// see what the page shows.
//
// Only Slack, Google, WhatsApp, Square and ChatGPT are simulated. The run is
// skipped without PANTRY_PI_ACCEPTANCE_API_KEY. It costs money: run it at most
// once a day (spec ENG-04). The model is in `vitest.e2e.config.ts`. The
// answers go to `output/plan-200/page-questions-<shop>.json`.
//
// Run, from workers/platform:
//   PANTRY_PI_ACCEPTANCE_API_KEY=<OpenRouter key> \
//   ./node_modules/.bin/vitest run --config vitest.e2e.config.ts tests/e2e/chat-page-questions-live.test.ts
// Add PANTRY_PAGE_QUESTIONS=orders,recipes.3 to ask a part of them, and
// `-t "the office"` for one shop.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type { PortalPage } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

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
import { readOnPage, rowsOf } from "./read-journey-support";
import { openBackOffice } from "./read-shops/back-office";
import { CHAT_TEXT, openMailbox } from "./read-shops/inbox";
import {
  connectChatGpt,
  fillVault,
  LOGIN,
  openSlackWorkspace,
} from "./read-shops/integrations";
import { openTradeShop } from "./read-shops/trade";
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
// A new page does not compile here before somebody asks about it.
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

/** The codes that the Order queue shows. */
async function orderCodes({ author: owner }: MemoryFixture) {
  const now = Date.now();
  const read = await readOnPage(owner, "order_times.read", {
    start: new Date(now - 3_600_000).toISOString(),
    end: new Date(now + 60_000).toISOString(),
  });
  const orders = isRecord(read.body)
    ? rowsOf(read.body.view, "orders").filter(isRecord)
    : [];
  const code = (title: string, quantity: number): string => {
    const order = orders.find(
      ({ lines }) =>
        Array.isArray(lines) &&
        lines.some(
          (line: unknown) =>
            isRecord(line) &&
            line.title === title &&
            line.quantity === quantity,
        ),
    );
    if (typeof order?.code !== "string")
      throw new Error(`No order of ${title}: ${JSON.stringify(read)}`);
    return order.code;
  };
  return {
    gift: code("Houjicha financier", 3),
    four: code("Hotcake financier", 4),
    counter: code("Matcha financier", 1),
  };
}

/** The day of the shop in Tokyo at that time. */
function shopDay(at: string): string {
  return new Date(Date.parse(at) + 9 * 3_600_000).toISOString().slice(0, 10);
}

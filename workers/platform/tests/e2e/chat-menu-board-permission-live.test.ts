// Plan 40B: the permission tool tells a real model that the board tools need
// commerce.menu_draft.read. The owner has no grant for it. In a Portal chat
// with no page on screen, the owner asks about a saved board. The real model
// (Pantry's OpenRouter route) finds no board tool, asks
// for the access with the Allow prompt, and after Allow reads the board and
// answers with its content. Only Slack-free control routes and the model
// network are real; the run is skipped without PANTRY_PI_ACCEPTANCE_API_KEY.
//
// Run:
//   PANTRY_PI_ACCEPTANCE_API_KEY=<OpenRouter key> \
//   ./node_modules/.bin/vitest run --config vitest.e2e.config.ts tests/e2e/chat-menu-board-permission-live.test.ts
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it, type TestContext } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { answers, ask, pausedRequest, resumeChat } from "./chat-permission-support";
import { askLiveModel, OPENROUTER_CHAT, type LiveModelCall } from "./live-model-support";
import { createConversation, installMemoryFixture, postJson, workKind } from "./memory-support";
import { network } from "./network";
import { allowAsPortal } from "./permission-request-support";
import { connectCommerceFixture } from "./commerce-support";
import { providerClient } from "./pi-sdk-effect-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardPermissionLive?: Record<string, unknown>;
  }
}

const BOARD = "Window specials";
const MERCHANT_ID = "merchant_board_permission_live";

it.skipIf(env.OPENROUTER_API_KEY === "openrouter-e2e-key")(
  "lets a real model ask for the menu draft read before it reads a board that is not on screen",
  { timeout: 600_000 },
  async ({ task }: TestContext): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, paths } = fixture;
    // The owner's café shop, as in production.
    await connectCommerceFixture(author.organisationId, author.userId, MERCHANT_ID);
    const demo = await providerClient().provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: author.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    if (!demo.ok) throw new Error(JSON.stringify(demo.error));
    const calls: LiveModelCall[] = [];
    network.use(
      http.post(OPENROUTER_CHAT, async ({ request }) => {
        const { response, call } = await askLiveModel(request);
        if (call !== null) calls.push(call);
        return response;
      }),
    );

    // The owner makes a board from the two-column template: a heading with
    // its name, the menu sections and the order QR code.
    const created = await postJson(
      author,
      `${paths.organisation}/operations/menu_board.create`,
      { input: { title: BOARD, layout: "two_columns", start: "template" } },
    );
    expect(created.status, JSON.stringify(created.body)).toBe(200);

    // The owner asks in a chat with no page on screen.
    const conversationId = newConversationId();
    await createConversation(author, conversationId, fixture.route);
    await ask(
      author,
      paths.chat,
      conversationId,
      fixture.route.model,
      `What does the saved "${BOARD}" menu board show? Read the saved board. Change nothing.`,
      "board",
    );
    // The owner allows each request, as the Portal's prompt does, and the
    // chat goes on. The first request must name the menu draft read.
    const requests: Readonly<{ id: string; items: readonly string[]; action: unknown }>[] = [];
    let kind = "";
    while (requests.length < 4) {
      await expect
        .poll(async () => (kind = (await workKind(author, conversationId)) ?? ""), { timeout: 240_000, interval: 1_000 })
        .toMatch(/^(awaiting_permission|ready)$/u);
      if (kind === "ready") break;
      const pause = await pausedRequest(author, paths.chat, conversationId, requests.at(-1)?.id ?? null);
      requests.push({
        id: pause.id,
        action: pause.permission.action ?? null,
        items: Array.isArray(pause.permission.items)
          ? pause.permission.items.flatMap((item: unknown) =>
              isRecord(item) && typeof item.itemId === "string" ? [item.itemId] : [])
          : [JSON.stringify(pause.permission)],
      });
      const allowed = await allowAsPortal(author.organisationId, author.session, pause.id);
      expect(allowed.status, await allowed.clone().text()).toBe(200);
      const resumed = await resumeChat(author, paths.chat, conversationId, pause.id);
      expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    }
    expect(kind, JSON.stringify(requests)).toBe("ready");
    expect(requests[0]?.items ?? [], JSON.stringify(requests)).toContain("commerce.menu_draft.read");
    const said = await answers(author, conversationId);
    const answer = said.at(-1) ?? "";
    const boardReads = calls.filter((call) => call.called.includes("menu_board_read")).length;
    expect(boardReads, JSON.stringify(calls)).toBeGreaterThan(0);
    expect(answer).toContain(BOARD);

    task.meta.menuBoardPermissionLive = {
      substituted: [],
      real: ["Pantry Worker and the Portal chat routes", "OpenRouter"],
      models: [...new Set(calls.map((call) => call.model))],
      requests: requests.map((request) => ({ action: request.action, items: request.items })),
      toolsCalled: calls.flatMap((call) => call.called),
      boardReadOfferedBeforeAllow: calls.some((call, index) =>
        index <= calls.findIndex((later) => later.called.includes("request_permission")) &&
        call.tools.includes("menu_board_read")),
      answerNamesBoard: answer.includes(BOARD),
      answers: said.length,
    };
  },
);

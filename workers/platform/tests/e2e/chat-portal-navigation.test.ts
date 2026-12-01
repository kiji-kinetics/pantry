// The agent opens a Portal page beside the chat, as the person's click on
// the navigation does. The command goes to the frame of the chat's browser,
// whatever page the message carried, and the receipt gives the agent the page
// that the person now sees. A receipt that names another page settles
// nothing, and a record on a page that opens no record sends no command.
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  newConversationId,
  type ConversationId,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { createBakerySurfaceReceipt } from "@kiji-kinetics/bakery-model/bakery-surface";
import { isRecord } from "@kiji-kinetics/std";

import {
  createConversation,
  installMemoryFixture,
  post,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";
import {
  finished,
  lastToolCallName,
  pageCommandCount,
  pendingPageCommand,
} from "./chat-journey-support";

declare module "vitest" {
  interface TaskMeta {
    chatPortalNavigation?: Record<string, unknown>;
  }
}

const BROWSER = "browser-navigation";
const TOOL = "portal_open_page";

/** The default observation of a page, as the Portal sends it. */
function pageObservation(
  surface: string,
  title: string,
  area: SurfaceObservationV2["area"],
): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface,
    area,
    instance: {
      browserInstanceId: BROWSER,
      surfaceSessionId: `${surface}-session`,
      epoch: 0,
    },
    title,
    path: `/portal/nuki/shop/${surface}`,
    record: null,
    capturedAt: Date.now(),
    view: [],
    state: null,
    commands: [],
    sources: [],
  };
}

type Model = {
  requests: number;
  /** The arguments of the navigation call of each message, in order. */
  calls: Record<string, unknown>[];
  toolResults: string[];
};

/**
 * The owner asks from Today, with no page attached, to switch to Products.
 * The agent's navigation reaches the owner's browser with no page instance.
 * The browser first answers with the wrong page, which the Session refuses,
 * then with Products, which the agent reads. Then the agent asks for a record
 * on Costs & margins, which opens no record: the tool refuses before any
 * command reaches the browser.
 */
it(
  "opens a Portal page in the person's browser from any page, and answers with the page it opened",
  { timeout: 240_000 },
  async ({ task }: TestContext): Promise<void> => {
    const { author, route, paths } = await installMemoryFixture();
    const model: Model = {
      requests: 0,
      calls: [{ page: "products" }, { page: "costs", recordId: "prod_1" }],
      toolResults: [],
    };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        navigate.bind(null, model),
      ),
    );
    const conversationId = newConversationId();
    await createConversation(author, conversationId, route);

    const sent = await send(author, paths.chat, conversationId, route.model, {
      label: "products",
      text: "Switch pages to products",
    });
    expect(sent.status, await sent.clone().text()).toBe(200);
    const effect = await pendingPageCommand(
      author,
      paths.chat,
      conversationId,
      BROWSER,
    );
    if (effect.command.kind !== "page_command")
      throw new Error("Expected a page command");
    expect(effect.command).toMatchObject({
      surface: "portal",
      command: { name: "open_page", page: "products" },
      binding: { browserInstanceId: BROWSER, conversationId },
    });
    expect(effect.command).not.toHaveProperty("target");

    // A browser that answers with another page settles nothing.
    const wrongPage = await post(
      author,
      `${paths.chat}/surface-effects/${effect.effectId}/receipt`,
      {
        receipt: await createBakerySurfaceReceipt(effect, {
          kind: "page_completed",
          observation: pageObservation("orders", "Orders", "commerce"),
        }),
      },
    );
    expect(wrongPage.status, await wrongPage.clone().text()).toBe(409);

    const opened = await post(
      author,
      `${paths.chat}/surface-effects/${effect.effectId}/receipt`,
      {
        receipt: await createBakerySurfaceReceipt(effect, {
          kind: "page_completed",
          observation: pageObservation("products", "Products", "commerce"),
        }),
      },
    );
    expect(opened.status, await opened.clone().text()).toBe(200);
    await finished(author, conversationId);
    const openedResult = model.toolResults.at(-1) ?? "";
    expect(openedResult).toContain("page_completed");
    expect(openedResult).toContain("Products");
    const read = await post(
      author,
      `${paths.chat}?conversation=${conversationId}`,
      null,
    );
    const timeline = JSON.stringify(await read.json());
    expect(timeline).toContain("Open page");
    expect(timeline).toContain("Products");

    // Costs & margins opens no record: no command reaches the browser.
    const record = await send(author, paths.chat, conversationId, route.model, {
      label: "costs-record",
      text: "Open product prod_1 on Costs & margins.",
    });
    expect(record.status, await record.clone().text()).toBe(200);
    await finished(author, conversationId);
    const refusal = model.toolResults.at(-1) ?? "";
    expect(refusal).toContain("recordId works only on");
    expect(await pageCommandCount(author)).toBe(1);

    task.meta.chatPortalNavigation = {
      pageCommand: effect.command,
      wrongPageReceiptStatus: wrongPage.status,
      openedToolResult: openedResult,
      refusedToolResult: refusal,
      modelRequests: model.requests,
    };
  },
);

/**
 * The scripted model: it finds the navigation tool, calls it with the next
 * planned arguments for each message, and answers when the result arrives.
 */
async function navigate(
  model: Model,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body) || !Array.isArray(body.messages))
    throw new Error("Invalid model request");
  model.requests += 1;
  const last: unknown = body.messages.at(-1);
  if (
    isRecord(last) &&
    last.role === "tool" &&
    lastToolCallName(body.messages) === TOOL
  ) {
    model.toolResults.push(JSON.stringify(last.content));
    return openRouterText("Done.", `navigation_reply_${model.requests}`);
  }
  const offered = Array.isArray(body.tools)
    ? body.tools.some(
        (tool: unknown) =>
          isRecord(tool) &&
          isRecord(tool.function) &&
          tool.function.name === TOOL,
      )
    : false;
  if (!offered)
    return openRouterToolCall(
      "tool_search",
      { query: TOOL, limit: 1 },
      `navigation_discover_${model.requests}`,
    );
  const call = model.calls.shift();
  if (call === undefined) throw new Error("No navigation planned");
  return openRouterToolCall(TOOL, call, `navigation_open_${model.requests}`);
}

function send(
  author: Member,
  chatPath: string,
  conversationId: ConversationId,
  model: string,
  message: Readonly<{ label: string; text: string }>,
): Promise<Response> {
  return post(author, chatPath, {
    kind: "message",
    conversationId,
    requestId: `request_${conversationId}_${message.label}`,
    model,
    text: message.text,
    browserContext: {
      kind: "available",
      binding: { browserInstanceId: BROWSER, conversationId },
    },
  });
}

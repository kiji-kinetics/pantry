// The Portal chat agent knows which page the person has on the screen when
// they send a message, and nothing of what it shows. When the request needs a
// change that the person did not save, the agent asks their browser for the
// page (Plan 200, "Read any screen"). It gets the page only when each reader of
// the chat may open it (Plan 87 J3).
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  newConversationId,
  newProjectId,
  type ConversationId,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { createBakerySurfaceReceipt } from "@kiji-kinetics/bakery-model/bakery-surface";
import { isRecord } from "@kiji-kinetics/std";

import { answers, lastCalledTool } from "./chat-permission-support";
import {
  createConversation,
  installMemoryFixture,
  post,
  storedConversation,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { foundTools } from "./model-request-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";
import {
  finished,
  latestUserInput,
  pageCommandCount,
  pendingPageCommand,
} from "./chat-journey-support";

declare module "vitest" {
  interface TaskMeta {
    chatPageView?: Record<string, unknown>;
  }
}

const BROWSER = "browser-j3";
const TOOL = "portal_screen_read";

/** The mark of Costs & margins with a change that the owner has not saved. */
const COSTS_MARK: SurfaceObservationV2 = {
  kind: "surface-observation",
  schemaVersion: 2,
  surface: "costs",
  area: "kitchen",
  instance: {
    browserInstanceId: BROWSER,
    surfaceSessionId: "costs-session",
    epoch: 0,
  },
  title: "Costs & margins",
  path: "/portal/nuki/shop/costs",
  record: null,
  place: { tab: "margins", filter: null, selected: [], unsaved: true },
  capturedAt: 1_793_000_000_000,
  view: [],
  state: null,
  commands: ["read_screen"],
  sources: [],
};

/** What the page shows: the spoil rate is an edit that is not saved. */
const COSTS_VIEW: SurfaceObservationV2["view"] = [
  {
    title: "Page state",
    facts: [
      { label: "Open tab", value: "1. Product Margins" },
      {
        label: "Unsaved changes",
        value: "Yes: the values below include edits that are not saved",
      },
    ],
    table: null,
  },
  {
    title: "Scenario inputs",
    facts: [{ label: "Shelf waste (spoil)", value: "11%" }],
    table: null,
  },
];

/** Orders with one order open: a page that only a private chat may carry. */
const ORDER_MARK: SurfaceObservationV2 = {
  ...COSTS_MARK,
  surface: "orders",
  area: "commerce",
  title: "Orders",
  path: "/portal/nuki/shop/orders/order_1042",
  record: { kind: "customer_order", id: "order_1042", label: "#1042" },
  place: { tab: "list", filter: null, selected: [], unsaved: false },
};

type Model = {
  requests: string[];
  found: (readonly string[])[];
  /** What the read of the screen gave the agent, for each message. */
  results: string[];
};

/**
 * Plan 87 J3 with the page on demand. A private chat and a chat shared with a
 * Project carry the mark of Costs & margins, which every member may open. The
 * agent finds the tool with the person's words, and the browser answers with
 * the page and its unsaved spoil rate. From Orders, the shared chat carries no
 * page, so the tool refuses and no command reaches the browser. The chat keeps
 * the page where it started. An observation that breaks the contract refuses
 * the message, also one whose text passes a limit only when it is counted in
 * characters.
 */
it(
  "gives the chat agent the page on screen on demand, only when the chat's readers may open it",
  { timeout: 240_000 },
  async ({ task }: TestContext): Promise<void> => {
    const { author, reviewer, route, paths } = await installMemoryFixture();
    const model: Model = { requests: [], found: [], results: [] };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        readScreen.bind(null, model),
      ),
    );
    const conversationId = newConversationId();
    await createConversation(author, conversationId, route);
    const showPage = async (chat: ConversationId): Promise<void> => {
      const effect = await pendingPageCommand(
        author,
        paths.chat,
        chat,
        BROWSER,
      );
      expect(effect.command).toMatchObject({
        surface: "screen",
        command: { name: "read_screen" },
        target: { surfaceSessionId: "costs-session", epoch: 0 },
        binding: { browserInstanceId: BROWSER, conversationId: chat },
      });
      const answered = async (surfaceSessionId: string): Promise<number> =>
        (
          await post(
            author,
            `${paths.chat}/surface-effects/${effect.effectId}/receipt`,
            {
              receipt: await createBakerySurfaceReceipt(effect, {
                kind: "page_completed",
                observation: {
                  ...COSTS_MARK,
                  instance: {
                    browserInstanceId: BROWSER,
                    surfaceSessionId,
                    epoch: 0,
                  },
                  capturedAt: Date.now(),
                  view: COSTS_VIEW,
                },
              }),
            },
          )
        ).status;
      // A page that the person opened later answers nothing.
      expect(await answered("costs-opened-again")).toBe(409);
      expect(await answered("costs-session")).toBe(200);
    };

    // An older browser still sends what the page shows. The server keeps the
    // mark only, so neither the message nor the prompt holds the content.
    const privateCosts = await send(
      author,
      paths.chat,
      conversationId,
      route.model,
      {
        label: "costs",
        text: "What spoil rate do I have on screen?",
        surfaceObservation: { ...COSTS_MARK, view: COSTS_VIEW },
      },
    );
    expect(privateCosts.status, await privateCosts.clone().text()).toBe(200);
    await showPage(conversationId);
    await finished(author, conversationId);
    const privateInput = latestUserInput(model.requests);
    expect(privateInput).toContain(
      "The current request carries Costs & margins from the operator's screen",
    );
    expect(privateInput).toContain("changes that the person did not save");
    expect(privateInput).toContain(TOOL);
    expect(privateInput).not.toContain("Shelf waste");
    expect(model.found.at(-1)?.slice(0, 3)).toContain(TOOL);
    expect(model.results.at(-1)).toContain("Shelf waste (spoil)");
    expect(model.results.at(-1)).toContain("11%");
    expect(model.results.at(-1)).toContain("edits that are not saved");
    expect(
      JSON.stringify(
        (await storedConversation(author, conversationId))?.conversation
          .timeline,
      ),
    ).not.toContain("Shelf waste");

    const malformed = await send(
      author,
      paths.chat,
      conversationId,
      route.model,
      {
        label: "bad",
        text: "And now?",
        surfaceObservation: { ...COSTS_MARK, path: "costs" },
      },
    );
    expect(malformed.status).toBe(422);

    // One letter with 1,000 combining marks is one grapheme cluster but
    // 1,001 characters: over the 400 characters of a page cell, so the
    // message is refused before any model call.
    const modelCalls = model.requests.length;
    const stacked = await send(
      author,
      paths.chat,
      conversationId,
      route.model,
      {
        label: "stacked-marks",
        text: "And this note?",
        surfaceObservation: {
          ...COSTS_MARK,
          view: [
            {
              title: "Page state",
              facts: [{ label: "Note", value: `a${"\u0301".repeat(1_000)}` }],
              table: null,
            },
          ],
        },
      },
    );
    expect(stacked.status).toBe(422);
    expect(model.requests.length).toBe(modelCalls);

    // Every member may open Costs & margins, so a shared chat reads it too.
    const shared = await sharedConversation(
      author,
      route,
      paths.projects,
      reviewer,
    );
    const sharedCosts = await send(author, paths.chat, shared, route.model, {
      label: "shared-costs",
      text: "What spoil rate is on my screen now?",
      surfaceObservation: COSTS_MARK,
    });
    expect(sharedCosts.status, await sharedCosts.clone().text()).toBe(200);
    await showPage(shared);
    await finished(author, shared);
    const sharedCostsInput = latestUserInput(model.requests);
    expect(sharedCostsInput).toContain("spoil rate is on my screen now?");
    expect(model.results.at(-1)).toContain("Shelf waste (spoil)");
    expect(await pageCommandCount(author)).toBe(2);

    const sharedOrder = await send(author, paths.chat, shared, route.model, {
      label: "shared-order",
      text: "Why is this order held?",
      surfaceObservation: ORDER_MARK,
    });
    expect(sharedOrder.status, await sharedOrder.clone().text()).toBe(200);
    await finished(author, shared);
    const sharedOrderInput = latestUserInput(model.requests);
    expect(sharedOrderInput).toContain("Why is this order held?");
    // The chat started on Costs & margins, and the agent still reads that.
    expect(sharedOrderInput).toContain("This chat started on Costs & margins");
    expect(sharedOrderInput).toContain(
      "The current request carries no page from the operator's screen",
    );
    expect(sharedOrderInput).not.toContain("#1042");
    // The tool finds no page either, and nothing reaches the browser.
    expect(model.results.at(-1)).toContain(
      "carries no page that holds a state",
    );
    expect(await pageCommandCount(author)).toBe(2);
    // The message keeps only its text: no page went with it.
    const stored = await storedConversation(author, shared);
    const orderMessage = stored?.conversation.timeline.findLast(
      (event) => event.kind === "user",
    );
    expect(
      orderMessage?.kind === "user"
        ? orderMessage.parts.map((part) => part.kind)
        : [],
    ).not.toContain("surface_observation");

    task.meta.chatPageView = {
      privateChatModelInput: privateInput,
      malformedStatus: malformed.status,
      stackedMarksStatus: stacked.status,
      sharedChatCostsModelInput: sharedCostsInput,
      sharedChatOrdersModelInput: sharedOrderInput,
      screenResults: model.results,
      answers: await answers(author, conversationId),
    };
  },
);

/** A new chat of the owner, shared with a Project that has a viewer. */
async function sharedConversation(
  author: Member,
  route: Parameters<typeof createConversation>[2],
  projectsPath: string,
  viewer: Member,
): Promise<ConversationId> {
  const projectId = newProjectId();
  const created = await post(author, projectsPath, {
    kind: "create_project",
    operationId: crypto.randomUUID(),
    projectId,
    content: { name: "Costs review", brief: "", references: [] },
  });
  expect(created.status, await created.clone().text()).toBe(200);
  const access = await post(author, `${projectsPath}/${projectId}/access`, {
    kind: "share_project",
    operationId: crypto.randomUUID(),
    expectedAccessRevision: 0,
    members: [{ userId: viewer.userId, role: "viewer" }],
  });
  expect(access.status, await access.clone().text()).toBe(200);
  const conversationId = newConversationId();
  await createConversation(author, conversationId, route);
  const stored = await storedConversation(author, conversationId);
  if (stored === null) throw new Error("The new chat is missing");
  const sharing = await post(
    author,
    `${projectsPath.replace(/projects$/u, "chat")}/conversations/${conversationId}/access`,
    {
      kind: "share_conversation",
      operationId: crypto.randomUUID(),
      expectedRevision: stored.revision,
      projectId,
      expectedProjectAccessRevision: 1,
    },
  );
  expect(await sharing.json()).toMatchObject({ kind: "accepted" });
  return conversationId;
}

function send(
  author: Member,
  chatPath: string,
  conversationId: ConversationId,
  model: string,
  message: Readonly<{
    label: string;
    text: string;
    surfaceObservation?: unknown;
  }>,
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
    ...(message.surfaceObservation === undefined
      ? {}
      : { surfaceObservation: message.surfaceObservation }),
  });
}

/** The model: it finds the read of the screen, calls it, and answers. */
async function readScreen(
  model: Model,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  model.requests.push(JSON.stringify(body));
  const id = `page_view_${String(model.requests.length)}`;
  switch (lastCalledTool(body)) {
    case null:
      expect(offeredToolNames(body)).not.toContain(TOOL);
      return openRouterToolCall(
        "tool_search",
        { query: "what I changed on my screen and did not save", limit: 8 },
        id,
      );
    case "tool_search":
      model.found.push(foundTools(requireLastToolOutput(body)));
      return openRouterToolCall(TOOL, {}, id);
    default:
      model.results.push(requireLastToolOutput(body));
      return openRouterText("Your screen shows the plan.", id);
  }
}

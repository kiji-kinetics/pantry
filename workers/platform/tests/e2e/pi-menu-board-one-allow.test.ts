// Plan 40B phase 7 and FND-12: one card covers the changes of one request.
// The owner asks the Portal chat agent to change a text on a board and to
// add a note under it. The agent gives both changes in one call. The private
// chat's content may not reach the shared board, so the call waits on one
// card, the board does not change, and no draft of the agent shows on it.
// The owner allows the card, and the server makes both changes: the new text
// and the new note reach the open editor, and nothing else waits. A later
// request of the owner to change the note gets a new card: the earlier allow
// does not cover it.
//
// In the shop's Slack channel the content may reach the board. There the
// agent adds a second note with no card. Its arguments arrive in small parts,
// as real models write them, and the open editor sees the agent's draft of
// the note before the note lands.
import { expect, it, type TestContext } from "vitest";
import { newConversationId, type SurfaceObservationV2 } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { encodeMenuBoardClientMessage, parseMenuBoardServerMessage } from "@kiji-kinetics/menu-board-crdt/protocol";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BASE,
  BOARD_SHOP,
  BoardPeer,
  boardIdOf,
  delivered,
  installBoardJourney,
  menuBoardEditArgs,
  redactIds,
  send,
  toolOutput,
} from "./menu-board-journey-support";
import { decideOperation, waitingOperations } from "./operation-support";
import { LISTING_OUTCOME_REPLY, sendListingMessage } from "./pi-sdk-effect-support";
import { HttpResponse } from "msw";
import { ROOT_TS, openRouterText, openRouterToolCall } from "./slack-journey-support";
import { offeredToolNames } from "./model-request-support";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";

declare module "vitest" {
  interface TaskMeta {
    menuBoardOneAllow?: Record<string, unknown>;
  }
}

const BEFORE = "Soy milk +¥50";
const AFTER = "Oat milk is free today";
const NOTE = "Ask us about the yuzu tart";
const NOTE_LATER = "The yuzu tart is sold out";
const TEXT_ID = "element_soymilknote";
const CHANNEL_NOTE = "Fresh scones at eleven";
const STAGED = "operation_staged";

type Step = (body: Record<string, unknown>) => Response;
type Script = { steps: Step[]; outputs: string[]; prompts: string[]; calls: number };

it(
  "puts the board changes of one request on one card, asks again for a later request, and shows the agent's draft where the content may reach the board",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const script: Script = { steps: [], outputs: [], prompts: [], calls: 0 };
    const journey = await installBoardJourney("one-allow", (body) =>
      respond(script, body),
    );
    const created = await send(`${BASE}/menu-boards`, journey.owner, "POST", {
      title: "Drinks",
      layout: "canvas_landscape",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const boardId = boardIdOf(created.body);
    const socket = `${BASE}/menu-boards/${boardId}/socket`;
    const ownerPeer = await BoardPeer.open(socket, journey.owner);
    // The agent's draft frames that reach the open editor.
    const drafts: string[] = [];
    // Frames that the Portal's board client refuses: it stops on the first.
    const refused: string[] = [];
    ownerPeer.socket.addEventListener("message", (event: MessageEvent) => {
      const text = String(event.data);
      if (!parseMenuBoardServerMessage(event.data).ok || text.includes('"kind":"failure"')) refused.push(text);
      if (text.includes("presence_changed") && text.includes('"state":"pending"') && (text.includes("Ask us") || text.includes("Fresh")))
        drafts.push(text);
    });
    try {
      await ownerPeer.submit(
        "owner-text",
        ownerPeer.doc.addElement({
          id: TEXT_ID,
          kind: "text",
          placement: {
            frameId: "canvas",
            order: 3,
            rect: { x: 200, y: 400, width: 500, height: 120 },
            constraints: { horizontal: "scale", vertical: "scale" },
          },
          text: BEFORE,
        }),
      );
      // The mark of the Menu Designer page: the open board and the selected
      // element, by id, as the Portal sends it.
      const screen: SurfaceObservationV2 = {
        kind: "surface-observation",
        schemaVersion: 2,
        surface: "menus",
        area: "cafe",
        instance: null,
        title: "Menu Designer",
        path: "/portal/cafe/main/menus",
        record: { kind: "menu_board", id: boardId, label: "Drinks" },
        place: { tab: "boards", filter: null, selected: [TEXT_ID], unsaved: false },
        capturedAt: Date.now(),
        view: [],
        state: null,
        commands: ["read_screen"],
        sources: [],
      };
      const chat = await send(`${BASE}/chat`, journey.owner, "GET");
      expect(chat.status, JSON.stringify(chat.body).slice(0, 400)).toBe(200);
      const model =
        isRecord(chat.body) && isRecord(chat.body.model) && typeof chat.body.model.selected === "string"
          ? chat.body.model.selected
          : "";
      const conversationId = newConversationId();
      const message = (label: string, text: string) =>
        send(`${BASE}/chat`, journey.owner, "POST", {
          kind: "message",
          conversationId,
          requestId: `request_${conversationId}_${label}`,
          model,
          text,
          browserContext: { kind: "unavailable" },
          surfaceObservation: screen,
        });
      const person = { session: journey.owner };
      const waiting = () => waitingOperations(BOARD_SHOP, person);

      // 1. One call holds both changes. It waits on one card, the board
      // keeps its text, and no draft of the agent shows on the board.
      script.steps.push(
        streamedEdit(boardId, "first", [
          setTextChange(TEXT_ID, BEFORE, AFTER),
          addTextChange(NOTE, 560),
        ]),
        reply("PR_CARD"),
      );
      const ask = `Make it say "${AFTER}" and add a note under it: "${NOTE}"`;
      expect((await message("first", ask)).status).toBe(200);
      await expect
        .poll(() => lastAnswer(journey.owner, conversationId), { timeout: 60_000 })
        .toBe("PR_CARD");
      expect(script.outputs.at(-1)).toContain(STAGED);
      expect(textOf(ownerPeer, TEXT_ID)).toBe(BEFORE);
      expect(noteOf(ownerPeer)).toBeNull();
      expect(drafts).toEqual([]);
      // The model knows which element "it" is only through the mark of the
      // page, and the mark holds no text of the board.
      expect(script.prompts[0]).toContain(TEXT_ID);
      expect(script.prompts[0]).toContain(boardId);
      expect(script.prompts[0]).not.toContain(BEFORE);
      // One card for the whole call, with the values of both changes. The
      // older permission request has no part in it.
      const firstCards = await waiting();
      expect(firstCards).toMatchObject([
        {
          operation: "menu_board.edit",
          level: 1,
          facts: [
            {
              label: { en: "Change a text" },
              before: BEFORE,
              after: AFTER,
              written: true,
            },
            { label: { en: "Add a text" }, after: NOTE, written: true },
          ],
        },
      ]);
      expect(await pending(journey.owner)).toHaveLength(0);
      const [firstCard] = firstCards;
      if (firstCard === undefined) throw new Error("No card waits");

      // 2. The owner allows the card. The server makes both changes, the
      // agent learns the end of the card in a turn of its own, and nothing
      // else waits for the owner.
      // The owner moves the pointer over the board while the change lands,
      // at the rate of the Portal's board client.
      let tick = 0;
      const pointer = setInterval(() => {
        tick += 1;
        if (ownerPeer.socket.readyState !== WebSocket.OPEN) return;
        ownerPeer.socket.send(encodeMenuBoardClientMessage({
          kind: "pointer_update",
          position: { x: (tick % 100) / 100, y: 0.5 },
        }));
      }, 50);
      const allowed = await decideOperation(BOARD_SHOP, person, firstCard, "allow");
      expect(allowed.status, JSON.stringify(allowed.body).slice(0, 400)).toBe(200);
      expect(allowed.body).toMatchObject({
        outcome: {
          changed: true,
          elements: [TEXT_ID, expect.stringMatching(/^element_[0-9a-f]{16}$/u)],
        },
      });
      await expect
        .poll(() => lastAnswer(journey.owner, conversationId), { timeout: 60_000 })
        .toBe(LISTING_OUTCOME_REPLY);
      clearInterval(pointer);
      expect(refused).toEqual([]);
      await expect.poll(() => textOf(ownerPeer, TEXT_ID), { timeout: 10_000 }).toBe(AFTER);
      await expect.poll(() => noteOf(ownerPeer)?.text ?? null, { timeout: 10_000 }).toBe(NOTE);
      expect(await waiting()).toEqual([]);
      expect(await pending(journey.owner)).toHaveLength(0);
      const noteId = noteOf(ownerPeer)?.id ?? "";

      // 3. A later request to change the note gets a new card.
      script.steps.push(
        streamedEdit(boardId, "later", [setTextChange(noteId, NOTE, NOTE_LATER)]),
        reply("PR_CARD_AGAIN"),
      );
      expect((await message("later", `Make the note say "${NOTE_LATER}"`)).status).toBe(200);
      await expect
        .poll(() => lastAnswer(journey.owner, conversationId), { timeout: 60_000 })
        .toBe("PR_CARD_AGAIN");
      expect(script.outputs.at(-1)).toContain(STAGED);
      expect(noteOf(ownerPeer)?.text).toBe(NOTE);
      expect(await waiting()).toMatchObject([
        {
          operation: "menu_board.edit",
          facts: [{ before: NOTE, after: NOTE_LATER }],
        },
      ]);

      // 4. The shop's channel. The content of the channel may reach the
      // board, so the agent adds a note with no card. The open editor sees
      // the draft of the note while the model writes it.
      expect(drafts).toEqual([]);
      script.steps.push(
        streamedEdit(boardId, "channel", [addTextChange(CHANNEL_NOTE, 700)]),
        () => openRouterText("PR_CHANNEL_DONE", "oa_channel_done"),
      );
      await sendListingMessage(
        "app_mention",
        "EvOneAllowChannel",
        ROOT_TS,
        `<@U0PANTRY> Add a note to the Drinks board: "${CHANNEL_NOTE}"`,
      );
      await expect
        .poll(delivered.bind(null, journey.slack), { timeout: 60_000 })
        .toContain("PR_CHANNEL_DONE");
      await expect
        .poll(() => textsOf(ownerPeer), { timeout: 10_000 })
        .toContain(CHANNEL_NOTE);
      expect(drafts.length).toBeGreaterThan(0);
      expect(refused).toEqual([]);
      expect(await waiting()).toHaveLength(1);

      task.meta.menuBoardOneAllow = {
        substituted: ["model provider (deterministic OpenRouter transport)"],
        real: [
          "Pantry Worker, the Portal chat route, the gate of the operation and the board room",
          "Slack events route (signed events)",
        ],
        firstRequest: { card: firstCard.facts, boardText: BEFORE, draftFrames: 0 },
        afterOneAllow: {
          changes: 2,
          boardText: textOf(ownerPeer, TEXT_ID),
          note: NOTE,
          cardsAfter: 0,
        },
        laterRequest: { card: true, note: noteOf(ownerPeer)?.text, cardsAfter: 1 },
        channel: { card: false, note: CHANNEL_NOTE, noteDraftFrames: drafts.length },
        toolOutputs: script.outputs.map(redactIds),
      };
    } finally {
      await closeSocket(ownerPeer.socket);
    }
  },
);

function respond(script: Script, body: Record<string, unknown>): Response {
  script.calls += 1;
  const last = toolOutput(body);
  if (last.length > 0) script.outputs.push(last);
  script.prompts.push(JSON.stringify(body.messages ?? []));
  // The board tools come through the tool search, as with a real model.
  if (!offeredToolNames(body).includes("menu_board_edit"))
    return openRouterToolCall(
      "tool_search",
      { query: "menu_board_edit", limit: 8 },
      `oa_discover_${script.calls}`,
    );
  const step = script.steps.shift();
  if (step === undefined) throw new Error("Unexpected model request");
  return step(body);
}

function setTextChange(elementId: string, before: string, text: string) {
  return { kind: "set_text", elementId, prop: "text", before, text };
}

/** A new note on the canvas. The rect comes before the text, as a model writes it. */
function addTextChange(text: string, y: number) {
  return { kind: "add_text", frameId: "canvas", x: 200, y, width: 500, height: 96, text };
}

/**
 * One menu_board_edit call with the changes of a request. Its arguments
 * arrive in parts of 12 characters, 40 ms apart: the real routes take 0.3 to
 * 2 s for such a call (docs/evidence/plan-40b-phase-7/real-routes).
 */
function streamedEdit(
  boardId: string,
  label: string,
  changes: readonly Record<string, unknown>[],
): Step {
  return () => {
    const callId = `oa_edit_${label}`;
    const args = JSON.stringify(menuBoardEditArgs(boardId, ...changes));
    const parts: string[] = [];
    for (let at = 0; at < args.length; at += 12) parts.push(args.slice(at, at + 12));
    const chunk = (delta: Record<string, unknown>, finish: string | null) => ({
      id: `chatcmpl_${callId}`,
      object: "chat.completion.chunk",
      created: 1_787_500_000,
      model: PLATFORM_DEFAULT_PI_MODEL,
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const events = [
      chunk(
        {
          role: "assistant",
          tool_calls: [{ index: 0, id: callId, type: "function", function: { name: "menu_board_edit", arguments: "" } }],
        },
        null,
      ),
      ...parts.map((part) => chunk({ tool_calls: [{ index: 0, function: { arguments: part } }] }, null)),
      chunk({}, "tool_calls"),
    ].map((event) => `data: ${JSON.stringify(event)}\n\n`);
    events.push("data: [DONE]\n\n");
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const event of events) {
          controller.enqueue(encoder.encode(event));
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
        controller.close();
      },
    });
    return new HttpResponse(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
}

function reply(text: string): Step {
  return () => openRouterText(JSON.stringify({ kind: "reply", text }), `oa_${text}_${Date.now()}`);
}

async function pending(
  session: Parameters<typeof send>[1],
): Promise<readonly Record<string, unknown>[]> {
  const listed = await send(`${BASE}/access-control/permission-requests`, session, "GET");
  expect(listed.status).toBe(200);
  const held = isRecord(listed.body) && Array.isArray(listed.body.heldOutputs) ? listed.body.heldOutputs : [];
  return held.filter(isRecord);
}

/** The newest answer of a finished run, as the Portal reads the chat. */
async function lastAnswer(
  session: Parameters<typeof send>[1],
  conversationId: string,
): Promise<string | null> {
  const read = await send(`${BASE}/chat?conversation=${conversationId}`, session, "GET");
  const conversation = isRecord(read.body) && isRecord(read.body.conversation) ? read.body.conversation : null;
  if (conversation === null || !isRecord(conversation.work) || conversation.work.kind !== "ready") return null;
  const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
  const answer: unknown = [...messages].reverse().find((entry: unknown) => isRecord(entry) && entry.kind === "assistant");
  return isRecord(answer) && typeof answer.text === "string" ? answer.text : null;
}

function textOf(peer: BoardPeer, id: string): string | null {
  const element = peer.read().elements.find((candidate) => candidate.id === id);
  return element?.kind === "text" ? element.text : null;
}

function textsOf(peer: BoardPeer): readonly string[] {
  return peer.read().elements.flatMap((element) => (element.kind === "text" ? [element.text] : []));
}

function noteOf(peer: BoardPeer): Readonly<{ id: string; text: string }> | null {
  for (const element of peer.read().elements)
    if (element.kind === "text" && element.id !== TEXT_ID && (element.text === NOTE || element.text === NOTE_LATER))
      return { id: element.id, text: element.text };
  return null;
}

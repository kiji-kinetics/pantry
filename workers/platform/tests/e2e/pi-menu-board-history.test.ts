// Plan 40B phase 5, slice 7: version history with restore. A board keeps a
// version when it is made, when the owner names one and when it is
// published. Later, the owner and staff change the open board, and staff
// remove the heading, which has a comment. A viewer reads the history but
// cannot restore. The owner restores the named version while both editors
// are open: both replicas converge on it at once, the comment is on the
// board again, and a repeated restore changes nothing. The TV keeps its
// release. Sous Chef reads the history, an unknown version is refused in words
// that it can act on, and it undoes the owner's restore by restoring the
// version that the restore saved. That restore runs at once and has a record:
// its undo gives the morning look back. The name that Sous Chef gives the
// version waits on one card for the owner. The next release carries the
// result.
import { expect, it, type TestContext } from "vitest";
import type {
  MenuBoardCommentThread,
  MenuBoardVersionSummary,
} from "@kiji-kinetics/control-api";
import type {
  MenuBoardElement,
  MenuBoardPlacement,
  MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BASE,
  BoardPeer,
  boardIdOf,
  delivered,
  feed,
  installBoardJourney,
  pairScreen,
  publishBoard,
  redactIds,
  send,
  toolOutput,
  createBoard,
  boardOperation,
  BOARD_SHOP,
} from "./menu-board-journey-support";
import { decideOperation, waitingOperations } from "./operation-support";
import {
  LISTING_OUTCOME_REPLY,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardHistory?: Record<string, unknown>;
  }
}

const MORNING_QR: MenuBoardPlacement = {
  frameId: "canvas",
  order: 5,
  rect: { x: 96, y: 600, width: 400, height: 220 },
  constraints: { horizontal: "left", vertical: "bottom" },
};

type Script = {
  boardId: string;
  beforeRestoreId: string;
  /** The record of the restore that the agent made. */
  restoreEdit: string;
  outputs: string[];
  steps: number;
};

it(
  "keeps a board's versions, restores one into the open editors as one edit, and lets Urk undo the restore",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const script: Script = {
      boardId: "",
      beforeRestoreId: "",
      restoreEdit: "",
      outputs: [],
      steps: 0,
    };
    const journey = await installBoardJourney("history", (body) =>
      respond(script, body),
    );
    const created = await createBoard(BASE, journey.owner, {
      title: "Counter",
      layout: "canvas_landscape",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    script.boardId = boardIdOf(created.body);
    const versionsPath = `${BASE}/menu-boards/${script.boardId}/versions`;
    const commentsPath = `${BASE}/menu-boards/${script.boardId}/comments`;
    const socket = `${BASE}/menu-boards/${script.boardId}/socket`;
    expect(kinds((await send(versionsPath, journey.owner, "GET")).body)).toEqual([
      "created",
    ]);
    const ownerPeer = await BoardPeer.open(socket, journey.owner);
    const staffPeer = await BoardPeer.open(socket, journey.staff);
    try {
      const heading = elementOf(ownerPeer.read(), "heading");
      const qr = elementOf(ownerPeer.read(), "order_qr");

      // The morning look: a new title and the QR code on the left. The owner
      // names that version.
      await ownerPeer.submit("morning-title", ownerPeer.doc.updateElement(heading.id, { title: "Morning" }));
      await ownerPeer.submit("morning-qr", ownerPeer.doc.moveElement(qr.id, MORNING_QR));
      await expect.poll(() => staffPeer.read(), { timeout: 10_000 }).toEqual(ownerPeer.read());
      const morning = ownerPeer.read();
      const named = await boardOperation(BASE, journey.owner, "menu_board_version.save", {
        boardId: script.boardId,
        name: "Morning look",
      });
      expect(named.status, JSON.stringify(named.body)).toBe(200);
      expect(named.body).toMatchObject({ outcome: { saved: true } });
      const morningId = versionsOf((await send(versionsPath, journey.owner, "GET")).body)
        .find((version) => version.label === "Morning look")?.versionId ?? "";

      // Later changes: a new title, a text from staff, a comment on the
      // heading, and staff remove the heading.
      await ownerPeer.submit("lunch-title", ownerPeer.doc.updateElement(heading.id, { title: "Lunch" }));
      await staffPeer.submit(
        "staff-soup",
        staffPeer.doc.addElement({
          id: "element_soup",
          kind: "text",
          placement: {
            frameId: "canvas",
            order: 9,
            rect: { x: 600, y: 300, width: 400, height: 120 },
            constraints: { horizontal: "scale", vertical: "scale" },
          },
          text: "Soup of the day",
        }),
      );
      const note = await boardOperation(BASE, journey.owner, "menu_board_comment.add", {
        boardId: script.boardId,
        elementId: heading.id,
        commentId: null,
        text: "Keep the morning title?",
        commentKey: "heading-note",
      });
      expect(note.status).toBe(200);
      await staffPeer.submit("staff-remove", staffPeer.doc.removeElement(heading.id));
      await expect.poll(() => ownerPeer.read(), { timeout: 10_000 }).toEqual(staffPeer.read());
      const lunch = ownerPeer.read();
      expect(lunch.elements.map((element) => element.id)).not.toContain(heading.id);
      expect(onBoard(await send(commentsPath, journey.owner, "GET"))).toEqual([false]);

      // The owner publishes the lunch board to a TV.
      const token = await pairScreen(journey.owner, script.boardId);
      const first = await publishBoard(journey.owner, script.boardId, null);
      expect(kinds((await send(versionsPath, journey.owner, "GET")).body)).toEqual([
        "published",
        "named",
        "created",
      ]);

      // A viewer reads the history but cannot restore.
      const viewerRead = await send(versionsPath, journey.viewer, "GET");
      expect(viewerRead.status).toBe(200);
      const viewerRestore = await restore(journey.viewer, script.boardId, morningId);
      expect(viewerRestore.status).toBe(404);
      expect(viewerRestore.body).toMatchObject({ error: "organisation_role_insufficient" });

      // The owner restores the morning look into both open editors.
      const restored = await restore(journey.owner, script.boardId, morningId);
      expect(restored.status, JSON.stringify(restored.body)).toBe(200);
      expect(restored.body).toMatchObject({ outcome: { changed: true } });
      await expect.poll(() => staffPeer.read(), { timeout: 10_000 }).toEqual(morning);
      await expect.poll(() => ownerPeer.read(), { timeout: 10_000 }).toEqual(morning);
      const stored = await BoardPeer.open(socket, journey.owner);
      expect(stored.read()).toEqual(morning);
      await closeSocket(stored.socket);
      expect(onBoard(await send(commentsPath, journey.owner, "GET"))).toEqual([true]);
      const afterRestore = versionsOf((await send(versionsPath, journey.owner, "GET")).body);
      expect(afterRestore.map((version) => version.kind)).toEqual([
        "before_restore",
        "published",
        "named",
        "created",
      ]);
      script.beforeRestoreId = afterRestore[0]?.versionId ?? "";
      // The same restore again: the draft is that version, and nothing is kept.
      const again = await restore(journey.owner, script.boardId, morningId);
      expect(again.body).toMatchObject({ outcome: { changed: false } });
      expect(versionsOf((await send(versionsPath, journey.owner, "GET")).body)).toHaveLength(4);
      expect(staffPeer.read()).toEqual(morning);
      // The TV keeps the lunch release until a person publishes.
      expect((await feed(token)).release?.releaseRevision).toBe(first);
      expect((await feed(token)).release?.elements.map((element) => element.id)).toEqual(
        lunch.elements.map((element) => element.id),
      );

      // Sous Chef undoes the owner's restore.
      await sendListingMessage(
        "app_mention",
        "EvHistoryUrk",
        ROOT_TS,
        "<@U0PANTRY> Undo the restore on the Counter board, then name that version Lunch plan.",
      );
      await expect
        .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
        .toContain("HS_DONE");
      await expect.poll(() => staffPeer.read(), { timeout: 10_000 }).toEqual(lunch);
      expect(ownerPeer.read()).toEqual(lunch);
      // The restore of Sous Chef ran at once: its undo takes it back. The
      // name of a version waits for the owner, who asked.
      const owner = { session: journey.owner };
      const [card, ...others] = await waitingOperations(BOARD_SHOP, owner);
      expect(others).toEqual([]);
      expect(card).toMatchObject({
        operation: "menu_board_version.save",
        level: 2,
        facts: [
          { label: { en: "Menu board" }, after: "Counter", written: true },
          { label: { en: "Name of the version" }, after: "Lunch plan", written: true },
          { label: { en: "Draft" } },
        ],
      });
      if (card === undefined) throw new Error("No card waits");
      const allowed = await decideOperation(BOARD_SHOP, owner, card, "allow");
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
      await expect
        .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
        .toContain(LISTING_OUTCOME_REPLY);

      // The undo of the agent's restore gives the morning look back to both
      // editors, and the undo of that undo is the lunch board again.
      const undone = await boardOperation(BASE, journey.owner, "menu_board.edit_undo", {
        boardId: script.boardId,
        edit: script.restoreEdit,
      });
      expect(undone.status, JSON.stringify(undone.body)).toBe(200);
      await expect.poll(() => staffPeer.read(), { timeout: 10_000 }).toEqual(morning);
      const redone = await boardOperation(BASE, journey.owner, "menu_board.edit_undo", {
        boardId: script.boardId,
        edit: isRecord(undone.body) && isRecord(undone.body.outcome) ? undone.body.outcome.edit : "",
      });
      expect(redone.status, JSON.stringify(redone.body)).toBe(200);
      await expect.poll(() => staffPeer.read(), { timeout: 10_000 }).toEqual(lunch);
      await expect.poll(() => ownerPeer.read(), { timeout: 10_000 }).toEqual(lunch);
      const history = versionsOf((await send(versionsPath, journey.owner, "GET")).body);
      expect(history.map((version) => [version.kind, version.label])).toEqual([
        ["named", "Lunch plan"],
        ["before_restore", ""],
        ["before_restore", ""],
        ["published", "Release 1"],
        ["named", "Morning look"],
        ["created", ""],
      ]);
      const second = await publishBoard(journey.owner, script.boardId, first);
      expect((await feed(token)).release?.elements).toEqual(lunch.elements);

      task.meta.menuBoardHistory = {
        substituted: [
          "model provider (deterministic OpenRouter transport)",
          "Slack (signed events)",
        ],
        real: [
          "Pantry Worker, the board room and its version store",
          "Commerce fixture Worker",
          "screen feed",
        ],
        versions: history.map((version) => ({
          kind: version.kind,
          label: version.label,
          by: version.createdBy === null ? null : "named",
        })),
        restore: {
          editorsConverged: true,
          headingBack: morning.elements.some((element) => element.id === heading.id),
          commentOnBoardAgain: true,
          repeatedRestoreAddedVersions: 0,
        },
        viewerRestore: [viewerRestore.status, viewerRestore.body],
        nameOfVersionWaitedFor: "the owner, on one card",
        undoOfRestore: { undone: undone.body, redone: redone.body },
        releases: { first, second },
        toolOutputs: script.outputs.map(redactIds).map(redactVersions),
      };
    } finally {
      await Promise.all(
        [ownerPeer, staffPeer].map((peer) => closeSocket(peer.socket)),
      );
    }
  },
);

function respond(script: Script, body: Record<string, unknown>): Response {
  script.steps += 1;
  const last = toolOutput(body);
  if (last.length > 0) script.outputs.push(last);
  switch (script.steps) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_board_read menu_board_version_restore menu_board_version_save", limit: 8 },
        "hs_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_board_read",
        { boardId: script.boardId },
        "hs_read",
      );
    case 3: {
      const read: unknown = JSON.parse(last);
      const board =
        isRecord(read) && Array.isArray(read.boards) ? read.boards[0] : null;
      // The read shows the history, newest first: the owner's restore saved
      // the board as it was.
      expect(isRecord(board) && Array.isArray(board.versions) ? board.versions[0] : null).toMatchObject({
        kind: "before_restore",
        versionId: script.beforeRestoreId,
      });
      return openRouterToolCall(
        "menu_board_version_restore",
        { boardId: script.boardId, versionId: "version_unknown" },
        "hs_bad",
      );
    }
    case 4:
      expect(last).toContain("no such version");
      return openRouterToolCall(
        "menu_board_version_restore",
        { boardId: script.boardId, versionId: script.beforeRestoreId },
        "hs_undo",
      );
    case 5: {
      // The restore ran at once, and its answer names the record of the change.
      const answer: unknown = JSON.parse(last);
      expect(answer).toMatchObject({
        kind: "operation_done",
        outcome: { changed: true, edit: expect.stringMatching(/^edit_[0-9a-f]{32}$/u) },
        undo: { tool: "menu_board_edit_undo" },
      });
      script.restoreEdit =
        isRecord(answer) && isRecord(answer.outcome) && typeof answer.outcome.edit === "string"
          ? answer.outcome.edit
          : "";
      return openRouterToolCall(
        "menu_board_version_save",
        { boardId: script.boardId, name: "Lunch plan" },
        "hs_save",
      );
    }
    case 6:
      // A name of a version waits for the person who asked.
      expect(JSON.parse(last)).toMatchObject({ kind: "operation_staged" });
      return openRouterText("HS_DONE", "hs_done");
    default:
      throw new Error(`Unexpected history model request ${script.steps}`);
  }
}

/** A restore of a version, as the history panel sends it. */
function restore(
  session: Parameters<typeof send>[1],
  boardId: string,
  versionId: string,
) {
  return boardOperation(BASE, session, "menu_board_version.restore", {
    boardId,
    versionId,
  });
}

function versionsOf(body: unknown): readonly MenuBoardVersionSummary[] {
  if (!isRecord(body) || !Array.isArray(body.versions))
    throw new Error(`No versions: ${JSON.stringify(body)}`);
  return body.versions as MenuBoardVersionSummary[];
}

function kinds(body: unknown): readonly string[] {
  return versionsOf(body).map((version) => version.kind);
}

function onBoard(read: Readonly<{ body: unknown }>): readonly boolean[] {
  const threads =
    isRecord(read.body) && Array.isArray(read.body.threads)
      ? (read.body.threads as MenuBoardCommentThread[])
      : [];
  return threads.map((thread) => thread.onBoard);
}

function elementOf(
  board: MenuBoardSnapshot,
  kind: MenuBoardElement["kind"],
): MenuBoardElement {
  const element = board.elements.find((candidate) => candidate.kind === kind);
  if (element === undefined) throw new Error(`No ${kind} element`);
  return element;
}

/** Version IDs that hash the operation change from run to run. */
function redactVersions(text: string): string {
  return text
    .replace(/version_before_[0-9a-f]{16}/gu, "version_before_…")
    .replace(/version_[0-9a-f]{20}/gu, "version_…");
}

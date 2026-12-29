// The draft of a menu board through the gate (FND-12): the changes of one
// request are one operation, and so is the undo of one such call. People edit
// the same draft in the board editor through the socket of its room (FND-10).
//
// An operator makes two texts and a style with one press. The same list a
// second time writes nothing, and a list with one wrong change makes none of
// its changes. She then changes one text by hand in the open editor. An
// administrator asks the agent for two changes, which it sends in one call:
// a new text for the first element, and the second element off the board.
// In her private chat she allows one card for both, and the open editor shows
// them. The operator adds a text by hand. The administrator asks the agent to
// take its call back: both changes go back as one, the element comes back
// with the text that the operator wrote, and the new text of the operator
// stays. The undo of an undo makes the call again.
//
// The model answers from a script and only chooses the tool calls. Product
// code makes the changes in the room, keeps the record and takes them back.
// The artifact is `output/operations/menu-board.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import { closeSocket } from "./hibernatable-socket-support";
import { BoardPeer, boardIdOf } from "./menu-board-journey-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
} from "./memory-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT = "merchant_menu_board_operation";

type Changed = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
  elements: readonly (string | null)[];
}>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

/** A text at a rect of a free canvas, as one change of a list. */
function addText(text: string, y: number): Record<string, unknown> {
  return {
    kind: "add_text",
    frameId: "canvas",
    x: 80,
    y,
    width: 600,
    height: 120,
    text,
  };
}

it(
  "changes a menu board with one call for a page and for the chat agent, and takes the call back beside the edits of a person",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "board", "operator");
    await openDemoShop(owner, MERCHANT);
    await grantToRoles(
      owner,
      [
        CAPABILITY_KEYS.commerceMenuDraftEdit,
        CAPABILITY_KEYS.commerceMenuDraftRead,
      ],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const base = controlBase(organisationId);
    const created = await send(`${base}/menu-boards`, owner.session, "POST", {
      title: "Drinks",
      layout: "canvas_landscape",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const boardId = boardIdOf(created.body);
    const results: Record<string, unknown> = {};

    // The board editor of the operator stays open: it gets each change.
    const editor = await BoardPeer.open(
      `${base}/menu-boards/${boardId}/socket`,
      operator.session,
    );
    const texts = (): readonly string[] =>
      editor
        .read()
        .elements.flatMap((element) =>
          element.kind === "text" ? [element.text] : [],
        )
        .sort();
    const textElement = (text: string): MenuBoardElement | undefined =>
      editor
        .read()
        .elements.find(
          (element) => element.kind === "text" && element.text === text,
        );
    const start = texts();
    try {
      // 1. A press with three changes: either each is made, or none. The
      //    same list again writes nothing. A list with a wrong change makes
      //    none of its changes, and a viewer changes nothing.
      const list = {
        boardId,
        edits: [
          addText("Coffee", 100),
          addText("Tea", 260),
          { kind: "set_style", prop: "accent", text: "#aa5500" },
        ],
      };
      const made = await operate(fixture, operator, "menu_board.edit", list);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      const first = (made.body as { outcome: Changed }).outcome;
      expect(first).toMatchObject({ changed: true });
      expect(first.elements).toEqual([
        expect.stringMatching(/^element_/u),
        expect.stringMatching(/^element_/u),
        null,
      ]);
      expect(first.elements[0]).not.toBe(first.elements[1]);
      await expect.poll(texts).toEqual([...start, "Coffee", "Tea"].sort());
      expect(editor.read().style).toMatchObject({ accent: "#aa5500" });
      const again = await operate(fixture, operator, "menu_board.edit", list);
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: first.edit },
        said: { ja: "ボードはすでにこの内容です。" },
      });
      const wrong = await operate(fixture, operator, "menu_board.edit", {
        boardId,
        edits: [
          addText("Juice", 420),
          {
            kind: "set_text",
            elementId: "element_nobody",
            prop: "text",
            before: "Milk",
            text: "Oat milk",
          },
        ],
      });
      expect(wrong.status).toBe(409);
      expect(wrong.body).toMatchObject({
        error: "menu_board_element_missing",
        detail: { index: 1 },
      });
      const incomplete = await operate(fixture, operator, "menu_board.edit", {
        boardId,
        edits: [{ kind: "set_text", elementId: first.elements[0], text: "x" }],
      });
      expect(incomplete.status).toBe(422);
      expect(incomplete.body).toMatchObject({
        error: "menu_board_edit_invalid",
        detail: { index: 0 },
      });
      expect(
        (
          await operate(fixture, fixture.viewer, "menu_board.edit", {
            boardId,
            edits: [addText("Viewer text", 580)],
          })
        ).body,
      ).toMatchObject({ error: "organisation_role_insufficient" });
      const [coffeeId, teaId] = first.elements;
      if (typeof coffeeId !== "string" || typeof teaId !== "string")
        throw new Error("The call named no new elements");
      // Nothing of the wrong lists is on the board.
      expect(texts()).toEqual([...start, "Coffee", "Tea"].sort());
      results.press = { made: made.body, again: again.body, wrong: wrong.body };

      // 2. The operator changes the second text by hand.
      await editor.submit(
        "hand-tea",
        editor.doc.updateElement(teaId, { text: "Green tea" }),
      );

      // 3. The chat agent, in the private chat of the administrator: two
      //    changes in one call, and one card for both.
      const chat = newConversationId();
      await createConversation(admin, chat, fixture.route);
      const cards: PendingOperation[] = [];
      const ask = async (
        words: string,
        tool: string,
        input: Record<string, unknown>,
      ): Promise<Changed> => {
        await model.turn(fixture, admin, chat, words, [
          model.find(tool),
          model.call(tool, input),
          model.reply("Done."),
        ]);
        const answer = model.lastValue<Answer>();
        if (answer.kind === "operation_done" && answer.outcome !== undefined)
          return answer.outcome;
        expect(answer.kind).toBe("operation_staged");
        const [card, ...others] = await waitingOperations(fixture, admin);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        model.add(model.tell("The board has it."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const before = texts();
      const called = await ask(
        "Call the coffee Espresso on the drinks board, and take the tea off.",
        "menu_board_edit",
        {
          boardId,
          edits: [
            {
              kind: "set_text",
              elementId: coffeeId,
              prop: "text",
              before: "Coffee",
              text: "Espresso",
            },
            { kind: "remove_element", elementId: teaId },
          ],
        },
      );
      expect(called).toMatchObject({
        changed: true,
        elements: [coffeeId, teaId],
      });
      expect(cards).toMatchObject([
        {
          operation: "menu_board.edit",
          level: 1,
          facts: [
            {
              label: { en: "Change a text" },
              before: "Coffee",
              after: "Espresso",
              written: true,
            },
            {
              label: { en: "Remove an element" },
              before: "Green tea",
              after: null,
            },
          ],
        },
      ]);
      await expect.poll(texts).toEqual([...start, "Espresso"].sort());
      expect(before).toEqual([...start, "Coffee", "Green tea"].sort());

      // 4. The operator adds a text by hand, after the call of the agent.
      await editor.submit(
        "hand-open",
        editor.doc.addElement({
          id: "element_open_daily",
          kind: "text",
          placement: {
            frameId: "canvas",
            order: 40,
            rect: { x: 800, y: 100, width: 500, height: 120 },
            constraints: { horizontal: "scale", vertical: "scale" },
          },
          text: "Open daily",
        }),
      );

      // 5. The agent takes its call back: both changes as one. The element
      //    comes back with the text of the operator, and her new text stays.
      const undone = await ask(
        "Undo your last change of the drinks board.",
        "menu_board_edit_undo",
        { boardId, edit: called.edit },
      );
      expect(undone.changed).toBe(true);
      expect(cards).toHaveLength(1);
      await expect
        .poll(texts)
        .toEqual([...start, "Coffee", "Green tea", "Open daily"].sort());
      expect(textElement("Green tea")).toMatchObject({
        id: teaId,
        placement: { rect: { x: 80, y: 260, width: 600, height: 120 } },
      });
      // The same undo a second time writes nothing.
      const twice = await operate(fixture, admin, "menu_board.edit_undo", {
        boardId,
        edit: called.edit,
      });
      expect(twice.body).toMatchObject({
        outcome: { changed: false, edit: undone.edit },
      });

      // 6. The undo of an undo makes the call again, with a press.
      const redone = await operate(fixture, operator, "menu_board.edit_undo", {
        boardId,
        edit: undone.edit,
      });
      expect(redone.status, JSON.stringify(redone.body)).toBe(200);
      await expect
        .poll(texts)
        .toEqual([...start, "Espresso", "Open daily"].sort());
      const unknown = await operate(fixture, operator, "menu_board.edit_undo", {
        boardId,
        edit: `edit_${"0".repeat(32)}`,
      });
      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({ error: "menu_board_edit_missing" });
      // A removal at the end of a long list must be visible before approval.
      const drinks = [
        "Latte",
        "Mocha",
        "Cappuccino",
        "Americano",
        "Flat white",
        "Cortado",
        "Matcha",
        "Chai",
        "Oolong",
        "Jasmine tea",
        "Hojicha",
        "Cocoa",
      ];
      const edits = drinks.map(drinkLabel);
      edits.push({ kind: "remove_element", elementId: "element_open_daily" });
      const specials = await ask(
        "Add the twelve drink specials and remove the opening notice.",
        "menu_board_edit",
        { boardId, edits },
      );
      expect(specials.changed).toBe(true);
      expect(cards.at(-1)?.facts.at(-1)).toMatchObject({
        label: { en: "Remove an element" },
        before: "Open daily",
        after: null,
      });
      await expect
        .poll(texts)
        .toEqual([...start, "Espresso", ...drinks].sort());
      results.agent = { cards, called, undone };
      results.undo = { twice: twice.body, redone: redone.body };
    } finally {
      await closeSocket(editor.socket);
    }

    // 7. One line of the activity for each call, whoever asked.
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "menu_board.edit", status: "done", n: 2 },
        { operation: "menu_board.edit_undo", status: "done", n: 1 },
      ],
    });

    const read = await send(`${base}/menu-boards`, operator.session, "GET");
    await writeArtifact("operations/menu-board.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Organisation, Session and Case Actors",
        "the room of the menu board and its socket",
        "regional D1 (activity, operation_decision)",
      ],
      operations: ["menu_board.edit", "menu_board.edit_undo"],
      results,
      lines,
      board: editor.read(),
      boards: read.body,
    });
  },
);

function drinkLabel(text: string, index: number): Record<string, unknown> {
  return {
    ...addText(text, 240 + (index % 6) * 130),
    x: index < 6 ? 80 : 800,
  };
}

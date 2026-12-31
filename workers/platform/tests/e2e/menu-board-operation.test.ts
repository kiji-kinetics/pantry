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
import { BoardPeer, boardIdOf, createBoard } from "./menu-board-journey-support";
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
    const created = await createBoard(base, owner.session, {
      title: "Drinks",
      layout: "canvas_landscape",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const boardId = boardIdOf(created.body);
    const results: Record<string, unknown> = {};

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
      expect(texts()).toEqual([...start, "Coffee", "Tea"].sort());
      results.press = { made: made.body, again: again.body, wrong: wrong.body };

      await editor.submit(
        "hand-tea",
        editor.doc.updateElement(teaId, { text: "Green tea" }),
      );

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
      const twice = await operate(fixture, admin, "menu_board.edit_undo", {
        boardId,
        edit: called.edit,
      });
      expect(twice.body).toMatchObject({
        outcome: { changed: false, edit: undone.edit },
      });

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

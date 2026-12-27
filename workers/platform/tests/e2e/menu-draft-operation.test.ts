// The shared menu draft through the gate (FND-12): the changes of one request
// are one operation, and so is the undo of one such call. People edit the same
// draft in the Menu Designer through the socket of its room (FND-10).
//
// An operator makes a section and its first item with one press: the item
// names the new section by its place in the list. The same list a second time
// writes nothing, and a list with one wrong change makes none of its changes.
// She then works in the Menu Designer by hand: she adds a latte and a cookie.
// An administrator asks the agent to rename the latte and to remove the
// cookie, which it sends in one call, and then to rename the menu. In her
// private chat she allows one card for each call, and the open Menu Designer
// shows the changes. The operator goes on by hand: she writes a description
// for the latte and gives the menu her own name. The administrator then asks
// the agent to take its calls back. The name of the latte and the cookie come
// back as one, the description of the operator stays, and the name that the
// operator gave to the menu stays too. The undo of an undo makes the call
// again.
//
// The model answers from a script and only chooses the tool calls. Product
// code makes each change in the room, keeps its record and takes it back.
// The artifact is `output/operations/menu-draft.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { MenuDraftDoc } from "@kiji-kinetics/menu-draft-crdt";

import { writeArtifact } from "./bake-support";
import {
  readMenuDraftAs,
  submitMenuDraft,
  syncMenuDraft,
} from "./cafe-menu-journey-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase } from "./device-fleet-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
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

const MERCHANT = "merchant_menu_draft_operation";
const LATTE = "item_latte";
const COOKIE = "item_cookie_hand";

/** One change of a list: its kind and the fields of that kind. */
function change(
  kind: string,
  fields: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return { kind, ...fields };
}

/** The input of one call: the changes of one request. */
function list(
  ...edits: readonly Record<string, unknown>[]
): Record<string, unknown> {
  return { edits };
}

type Changed = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
  records: readonly (string | null)[];
}>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

it(
  "changes the shared menu draft with one call for a page and for the chat agent, and takes the call back beside the edits of a person",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "menu", "operator");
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
    const menu = async () =>
      (await readMenuDraftAs(base, operator.session)).draft;
    const item = async (id: string) =>
      (await menu()).items.find((candidate) => candidate.id === id) ?? null;
    const results: Record<string, unknown> = {};

    // 1. A press with two changes: a section, and an item in that section,
    //    which the item names by the place of the first change. The same
    //    list a second time writes nothing and names the record of the first
    //    one. A list with a wrong change makes none of its changes, and a
    //    viewer changes nothing.
    const drinks = list(
      change("add_section", { title: "Drinks" }),
      change("add_item", {
        productId: "product_tea",
        title: "Tea",
        description: "",
        sectionId: "new:0",
      }),
    );
    const added = await operate(fixture, operator, "menu_draft.edit", drinks);
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(added.body).toMatchObject({
      outcome: { changed: true, edit: expect.stringMatching(/^edit_/u) },
      said: { ja: "メニューの下書きに2件の変更を加えました。" },
    });
    const first = (added.body as { outcome: Changed }).outcome;
    const [drinksId, teaId] = first.records;
    if (typeof drinksId !== "string" || typeof teaId !== "string")
      throw new Error("The call named no new records");
    const again = await operate(fixture, operator, "menu_draft.edit", drinks);
    expect(again.body).toMatchObject({
      outcome: { changed: false, edit: first.edit, records: first.records },
      said: { en: "The menu draft had these changes already." },
    });
    const sections = (await menu()).sections;
    expect(sections).toMatchObject([
      { title: "Menu" },
      { id: drinksId, title: "Drinks" },
    ]);
    expect(await item(teaId)).toMatchObject({
      displayName: "Tea",
      placement: { sectionId: drinksId },
    });
    const byViewer = await operate(
      fixture,
      fixture.viewer,
      "menu_draft.edit",
      list(change("rename_menu", { title: "Viewer menu" })),
    );
    expect(byViewer.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const incomplete = await operate(
      fixture,
      operator,
      "menu_draft.edit",
      list(change("add_item", { sectionId: drinksId, title: "Juice" })),
    );
    expect(incomplete.status).toBe(422);
    expect(incomplete.body).toMatchObject({
      error: "menu_edit_invalid",
      detail: { index: 0 },
    });
    const missing = await operate(
      fixture,
      operator,
      "menu_draft.edit",
      list(
        change("rename_menu", { title: "Half a list" }),
        change("rename_item", { itemId: "item_nobody", title: "Juice" }),
      ),
    );
    expect(missing.status).toBe(409);
    expect(missing.body).toMatchObject({
      error: "menu_record_missing",
      detail: { index: 1 },
      words: { ja: expect.stringContaining("メニューの下書き") },
    });
    // Nothing of the wrong list is in the draft.
    expect((await menu()).title).toBe("Café menu");
    results.page = {
      added: added.body,
      again: again.body,
      refused: missing.body,
    };

    // 2. The Menu Designer. The operator adds a latte and a cookie by hand.
    const socket = await openSocket(
      `${base}/collaboration/menu-draft/socket`,
      operator.session,
    );
    const replica = MenuDraftDoc.createReplica();
    try {
      await syncMenuDraft(socket, replica);
      await submitMenuDraft(
        socket,
        "hand-latte",
        replica.addItem({
          id: LATTE,
          productId: "product_latte",
          displayName: "Latte",
          description: "",
          placement: { sectionId: drinksId, order: 1 },
        }),
      );
      await submitMenuDraft(
        socket,
        "hand-cookie",
        replica.addItem({
          id: COOKIE,
          productId: "product_cookie",
          displayName: "Butter cookie",
          description: "Baked each morning",
          placement: { sectionId: drinksId, order: 2 },
        }),
      );

      // 3. The chat agent, in the private chat of the administrator. The
      //    text of a change goes into a draft that each member reads, so she
      //    allows one card for each change, and the server then makes it. An
      //    undo holds no text and runs at once. The open Menu Designer has
      //    each change after its next sync.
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
        // Nobody else decides what the chat of the administrator read.
        expect(
          (await decideOperation(fixture, owner, card, "allow")).status,
        ).toBe(404);
        model.add(model.tell("It is on the menu draft."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const undo = (changed: Changed) => ({ edit: changed.edit });
      const called = await ask(
        "Call the latte Café latte on the menu, and take the cookie off.",
        "menu_draft_edit",
        list(
          change("rename_item", { itemId: LATTE, title: "Café latte" }),
          change("remove_item", { itemId: COOKIE }),
        ),
      );
      expect(called).toMatchObject({ changed: true, records: [null, null] });
      expect(cards).toMatchObject([
        {
          operation: "menu_draft.edit",
          level: 1,
          facts: [
            { label: { en: "Change" }, after: { en: "Rename an item" } },
            {
              label: { en: "Name" },
              before: "Latte",
              after: "Café latte",
              written: true,
            },
            { label: { en: "Change" }, after: { en: "Remove an item" } },
            { label: { en: "Item" }, before: "Butter cookie", after: null },
          ],
        },
      ]);
      const titled = await ask(
        "Name the menu Winter menu.",
        "menu_draft_edit",
        list(change("rename_menu", { title: "Winter menu" })),
      );
      expect(cards).toHaveLength(2);
      expect(await waitingOperations(fixture, admin)).toEqual([]);
      await syncMenuDraft(socket, replica);
      expect(replica.read()).toMatchObject({
        title: "Winter menu",
        items: [{ id: teaId }, { id: LATTE, displayName: "Café latte" }],
      });

      // 4. The operator goes on by hand, after the changes of the agent.
      await submitMenuDraft(
        socket,
        "hand-describe",
        replica.describeItem(LATTE, "Oat milk on request"),
      );
      await submitMenuDraft(
        socket,
        "hand-title",
        replica.rename("Holiday menu"),
      );

      // 5. The agent takes its calls back. The name of the latte and the
      //    cookie come back as one. The description of the operator stays,
      //    and so does the name that she gave to the menu.
      const uncalled = await ask(
        "Undo the new name of the latte and bring the cookie back.",
        "menu_draft_edit_undo",
        undo(called),
      );
      expect(uncalled.changed).toBe(true);
      expect(await item(LATTE)).toMatchObject({
        displayName: "Latte",
        description: "Oat milk on request",
      });
      expect(await item(COOKIE)).toMatchObject({
        productId: "product_cookie",
        displayName: "Butter cookie",
        description: "Baked each morning",
        placement: { sectionId: drinksId, order: 2 },
      });
      const untitled = await ask(
        "Undo the name of the menu.",
        "menu_draft_edit_undo",
        undo(titled),
      );
      expect(untitled.changed).toBe(false);
      expect(model.lastOutput()).toContain(
        "Nothing of that change was left to take back.",
      );
      // An undo waits for nobody.
      expect(cards).toHaveLength(2);
      expect((await menu()).title).toBe("Holiday menu");
      // The same undo a second time writes nothing.
      const revision = (await readMenuDraftAs(base, operator.session)).revision;
      const twice = await operate(
        fixture,
        admin,
        "menu_draft.edit_undo",
        undo(called),
      );
      expect(twice.body).toMatchObject({
        outcome: { changed: false, edit: uncalled.edit, revision },
      });

      // 6. The undo of an undo makes the change again, with a press.
      const redone = await operate(
        fixture,
        operator,
        "menu_draft.edit_undo",
        undo(uncalled),
      );
      expect(redone.status, JSON.stringify(redone.body)).toBe(200);
      expect(await item(LATTE)).toMatchObject({
        displayName: "Café latte",
        description: "Oat milk on request",
      });
      expect(await item(COOKIE)).toBeNull();
      const unknown = await operate(fixture, operator, "menu_draft.edit_undo", {
        edit: `edit_${"0".repeat(32)}`,
      });
      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({ error: "menu_edit_missing" });
      expect(
        (
          await operate(
            fixture,
            fixture.viewer,
            "menu_draft.edit_undo",
            undo(called),
          )
        ).body,
      ).toMatchObject({ error: "organisation_role_insufficient" });
      await syncMenuDraft(socket, replica);
      results.agent = { cards, called, titled, uncalled, untitled };
      results.press = { twice: twice.body, redone: redone.body };
    } finally {
      await closeSocket(socket);
    }

    // 7. One line of the activity for each change, whoever asked.
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "menu_draft.edit", status: "done", n: 2 },
        { operation: "menu_draft.edit_undo", status: "done", n: 2 },
      ],
    });

    const draft = await menu();
    expect(draft).toEqual(replica.read());
    await writeArtifact("operations/menu-draft.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Organisation, Session and Case Actors",
        "the room of the menu draft and its socket",
        "regional D1 (activity)",
      ],
      operations: ["menu_draft.edit", "menu_draft.edit_undo"],
      results,
      lines,
      draft,
    });
  },
);

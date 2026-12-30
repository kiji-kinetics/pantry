import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  SCENARIO_CHANNEL_FEE_CELL_KEY,
  productPriceCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { CostsSheetRoomClient } from "./costs-sheet-room-support";
import { controlBase } from "./device-fleet-support";
import { openSocket } from "./hibernatable-socket-support";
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
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT = "merchant_costs_sheet_operation";
const LABOR = OVERHEAD_LABOR_CELL_KEY;
const RENT = OVERHEAD_RENT_CELL_KEY;
const FEE = SCENARIO_CHANNEL_FEE_CELL_KEY;

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

function cells(...changes: readonly (readonly [string, string | null])[]) {
  return { changes: changes.map(([cellKey, value]) => ({ cellKey, value })) };
}

it(
  "changes the shared costs sheet with one call for a page and for the chat agent, and takes the call back beside the edits of a person",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "costs", "operator");
    await openDemoShop(owner, MERCHANT);
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceSupplyCostSave],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const results: Record<string, unknown> = {};

    const page = new CostsSheetRoomClient(
      await openSocket(
        `${controlBase(organisationId)}/commerce/costs/sheet/socket`,
        operator.session,
      ),
    );
    try {
      expect(await page.sync()).toMatchObject({ access: "edit" });
      const first = cells([LABOR, "19500"], [RENT, "12500"]);
      const pressed = await operate(
        fixture,
        operator,
        "costs_sheet.edit",
        first,
      );
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
      expect(pressed.body).toMatchObject({
        outcome: { changed: true, edit: expect.stringMatching(/^edit_/u) },
        said: { ja: "コストと利益の下書きを変更しました。" },
      });
      const press = (pressed.body as { outcome: Changed }).outcome;
      await expect
        .poll(() => page.cells(), { timeout: 15_000 })
        .toEqual({ [LABOR]: "19500", [RENT]: "12500" });
      const again = await operate(fixture, operator, "costs_sheet.edit", first);
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: press.edit },
        said: { en: "The draft of Costs & margins had these values already." },
      });
      const byViewer = await operate(
        fixture,
        fixture.viewer,
        "costs_sheet.edit",
        cells([LABOR, "1"]),
      );
      expect(byViewer.body).toMatchObject({
        error: "organisation_role_insufficient",
      });

      const unknown = await operate(
        fixture,
        operator,
        "costs_sheet.edit",
        cells([LABOR, "20000"], ["overhead:nothing", "5"]),
      );
      expect(unknown.status).toBe(422);
      expect(unknown.body).toMatchObject({
        error: "sheet_edit_invalid",
        detail: { index: 1 },
        words: { ja: expect.stringContaining("下書き") },
      });
      const wrongValue = await operate(
        fixture,
        operator,
        "costs_sheet.edit",
        cells([LABOR, "20000"], [FEE, "a lot"]),
      );
      expect(wrongValue.body).toMatchObject({
        error: "sheet_edit_invalid",
        detail: { index: 1 },
      });
      const twice = await operate(
        fixture,
        operator,
        "costs_sheet.edit",
        cells([LABOR, "20000"], [LABOR, "20001"]),
      );
      expect(twice.body).toMatchObject({
        error: "sheet_edit_invalid",
        detail: { index: 1 },
      });
      await page.sync();
      expect(page.cells()).toEqual({ [LABOR]: "19500", [RENT]: "12500" });
      results.page = {
        pressed: pressed.body,
        again: again.body,
        refused: [unknown.body, wrongValue.body, twice.body],
      };

      await page.submit(
        "hand-fee",
        page.setCells([{ cellKey: FEE, value: "350" }]),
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
        expect(answer.kind, JSON.stringify(answer)).toBe("operation_staged");
        const [card, ...others] = await waitingOperations(fixture, admin);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        expect(
          (await decideOperation(fixture, owner, card, "allow")).status,
        ).toBe(404);
        await page.sync();
        expect(page.cells()).toMatchObject({
          [LABOR]: "19500",
          [RENT]: "12500",
        });
        model.add(model.tell("It is in the draft."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const product = await firstProduct();
      const PRICE = productPriceCellKey(product.id);
      const called = await ask(
        "Plan 21,000 yen of labor a day, use the saved rent again, and try a price of 580 yen.",
        "costs_sheet_edit",
        cells([LABOR, "21000"], [RENT, null], [PRICE, "580"]),
      );
      expect(called.changed).toBe(true);
      expect(cards).toMatchObject([
        {
          operation: "costs_sheet.edit",
          level: 1,
          facts: [
            {
              label: { en: "Daily labor cost", ja: "1日の人件費" },
              before: "19500",
              after: "21000",
              written: true,
            },
            {
              label: { en: "Daily rent cost" },
              before: "12500",
              after: { en: "Saved value" },
            },
            {
              label: { en: "Offer price", ja: "価格" },
              after: `${product.title} · 580`,
              written: true,
            },
          ],
        },
      ]);
      expect(await waitingOperations(fixture, admin)).toEqual([]);
      await expect
        .poll(() => page.cells(), { timeout: 15_000 })
        .toEqual({ [LABOR]: "21000", [FEE]: "350", [PRICE]: "580" });

      await page.submit(
        "hand-labor",
        page.setCells([{ cellKey: LABOR, value: "22000" }]),
      );

      const uncalled = await ask(
        "Take your change of the sheet back.",
        "costs_sheet_edit_undo",
        { edit: called.edit },
      );
      expect(uncalled.changed).toBe(true);
      expect(cards).toHaveLength(1);
      await expect
        .poll(() => page.cells(), { timeout: 15_000 })
        .toEqual({ [LABOR]: "22000", [RENT]: "12500", [FEE]: "350" });

      const redone = await operate(fixture, operator, "costs_sheet.edit_undo", {
        edit: uncalled.edit,
      });
      expect(redone.body).toMatchObject({
        outcome: { changed: true },
        said: { en: "The change of the draft is taken back." },
      });
      await expect
        .poll(() => page.cells(), { timeout: 15_000 })
        .toEqual({ [LABOR]: "22000", [FEE]: "350", [PRICE]: "580" });
      const secondUndo = await operate(
        fixture,
        operator,
        "costs_sheet.edit_undo",
        { edit: called.edit },
      );
      expect(secondUndo.body).toMatchObject({
        outcome: { changed: false, edit: uncalled.edit },
      });
      const nothing = await operate(
        fixture,
        operator,
        "costs_sheet.edit_undo",
        {
          edit: `edit_${"0".repeat(32)}`,
        },
      );
      expect(nothing.status).toBe(404);
      expect(nothing.body).toMatchObject({ error: "sheet_edit_missing" });
      results.agent = { cards, called, uncalled };
      results.press = { redone: redone.body, again: secondUndo.body };
      results.cells = page.cells();
    } finally {
      await page.close();
    }

    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "costs_sheet.edit", status: "done", n: 1 },
        { operation: "costs_sheet.edit_undo", status: "done", n: 1 },
      ],
    });

    await writeArtifact("operations/costs-sheet.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Organisation, Session and Case Actors",
        "the room of the costs sheet and its socket",
        "regional D1 (activity)",
      ],
      operations: ["costs_sheet.edit", "costs_sheet.edit_undo"],
      results,
      lines,
    });
  },
);

async function firstProduct(): Promise<
  Readonly<{ id: string; title: string }>
> {
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const product = stock.value.commerce.resources.products[0];
  if (product === undefined) throw new Error("The café sells no product");
  return { id: product.id, title: product.title };
}

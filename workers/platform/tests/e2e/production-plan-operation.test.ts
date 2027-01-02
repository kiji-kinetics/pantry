import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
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
import { LOCATION, PlanRoomClient } from "./production-plan-support";

import { pageOnScreen, readOnPage } from "./read-journey-support";

const MERCHANT = "merchant_production_plan_operation";
const DAY = 86_400_000;
const LINES = 9;
const SHORT = [
  {
    item: "Butter",
    needed: "5760",
    inStock: "2000",
    missing: "3760",
    words: {
      en: "Butter · all requests need 5,760 g · 2,000 g in stock · 3,760 g short",
      ja: "Butter · 全依頼で必要 5,760 g · 在庫 2,000 g · 不足 3,760 g",
    },
  },
  {
    item: "Flour",
    needed: "10800",
    inStock: "4000",
    missing: "6800",
    words: {
      en: "Flour · all requests need 10,800 g · 4,000 g in stock · 6,800 g short",
      ja: "Flour · 全依頼で必要 10,800 g · 在庫 4,000 g · 不足 6,800 g",
    },
  },
  {
    item: "Sugar",
    needed: "4320",
    inStock: "1500",
    missing: "2820",
    words: {
      en: "Sugar · all requests need 4,320 g · 1,500 g in stock · 2,820 g short",
      ja: "Sugar · 全依頼で必要 4,320 g · 在庫 1,500 g · 不足 2,820 g",
    },
  },
] as const;
const INGREDIENTS = {
  checked: 4,
  countedAll: true,
  short: SHORT.map(({ item, needed, inStock, missing }) => ({
    inventoryItemId: `inventory_${item.toLowerCase()}`,
    item,
    unit: "gram",
    needed,
    inStock,
    missing,
  })),
  more: false,
};
function line(quantity: string): unknown {
  return expect.stringMatching(
    new RegExp(String.raw` \(\d{4}-\d{2}-\d{2}\) · ${quantity}$`, "u"),
  );
}

type Changed = Readonly<{
  edit: string | null;
  changed: boolean;
  revision: number;
}>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

function plan(...lines: readonly (readonly [string, string])[]) {
  return {
    locationId: LOCATION,
    edits: lines.map(([requestId, quantity]) => ({ requestId, quantity })),
  };
}

it(
  "plans production requests with one call for a page and for the chat agent, and takes the call back beside the edits of a person",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "plan", "operator");
    await openDemoShop(owner, MERCHANT);
    await grantToRoles(
      owner,
      [
        CAPABILITY_KEYS.commerceProductionRequestAdvance,
        CAPABILITY_KEYS.portalPagesRead,
      ],
      ["owner", "admin", "operator"],
    );
    await grantToRoles(owner, [CAPABILITY_KEYS.commerceProductionPlanEdit]);
    const model = new ChatSteps();
    model.install();
    const base = `${controlBase(organisationId)}/commerce`;
    const requests = async () => {
      const read = await send(
        `${base}/inventory/production-requests`,
        operator.session,
        "GET",
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const demand = isRecord(read.body) ? read.body.demand : null;
      const listed =
        isRecord(demand) && Array.isArray(demand.requests)
          ? (demand.requests as Record<string, unknown>[])
          : [];
      return listed.map(({ id, status, revision, quantity }) => ({
        id: String(id),
        status: String(status),
        revision: Number(revision),
        amount: isRecord(quantity) ? Number(quantity.amount) : Number.NaN,
      }));
    };
    const results: Record<string, unknown> = {};

    const setup = await operate(fixture, owner, "production.set_up", {});
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    const cookieItemId = await cookie();
    const ids: string[] = [];
    for (const [index, quantity] of [
      "24",
      "12",
      "36",
      "15",
      "16",
      "17",
      "18",
      "19",
      "21",
    ].entries()) {
      const created = await operate(
        fixture,
        operator,
        "production_request.create",
        {
          inventoryItemId: cookieItemId,
          locationId: LOCATION,
          quantity,
          neededBy: new Date(Date.now() + (index + 2) * DAY).toISOString(),
          recipeId: null,
        },
      );
      expect(created.status, JSON.stringify(created.body)).toBe(200);
      ids.push(
        (created.body as { outcome: { requestId: string } }).outcome.requestId,
      );
    }
    const [first, second, third] = ids;
    if (first === undefined || second === undefined || third === undefined)
      throw new Error("The kitchen has no three requests");

    const page = new PlanRoomClient(
      await openSocket(
        `https://localhost/v1/control/organisations/${organisationId}/commerce/inventory/production-plan/${LOCATION}/socket`,
        operator.session,
      ),
    );
    try {
      expect(await page.sync()).toMatchObject({ access: "edit" });
      const pressed = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "30"], [second, "18"]),
      );
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
      expect(pressed.body).toMatchObject({
        outcome: { changed: true, edit: expect.stringMatching(/^edit_/u) },
        said: { ja: "製造計画の数量を変更しました。" },
      });
      const press = (pressed.body as { outcome: Changed }).outcome;
      await expect
        .poll(() => page.lines(), { timeout: 15_000 })
        .toEqual({ [first]: "30", [second]: "18" });
      const again = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "30"], [second, "18"]),
      );
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: press.edit },
        said: { en: "The production plan had these quantities already." },
      });
      const byViewer = await operate(
        fixture,
        fixture.viewer,
        "production_plan.edit",
        plan([first, "99"]),
      );
      expect(byViewer.body).toMatchObject({
        error: "organisation_role_insufficient",
      });

      const unknown = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "31"], ["entry_nobody", "5"]),
      );
      expect(unknown.status).toBe(409);
      expect(unknown.body).toMatchObject({
        error: "plan_request_not_waiting",
        detail: { index: 1 },
        words: { ja: expect.stringContaining("受付待ち") },
      });
      const half = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "31"], [second, "2.5"]),
      );
      expect(half.body).toMatchObject({
        error: "plan_quantity_whole",
        detail: { index: 1 },
      });
      const twice = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "31"], [first, "32"]),
      );
      expect(twice.body).toMatchObject({
        error: "plan_edit_invalid",
        detail: { index: 1 },
      });
      await page.sync();
      expect(page.lines()).toEqual({ [first]: "30", [second]: "18" });
      results.page = {
        pressed: pressed.body,
        again: again.body,
        refused: [unknown.body, half.body, twice.body],
      };

      await page.submit("hand-third", page.set(third, "40"));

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
        expect(page.lines()).toMatchObject({ [first]: "30", [second]: "18" });
        model.add(model.tell("It is in the plan."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      await model.turn(fixture, admin, chat, "Which requests wait?", [
        model.find("production_requests_read"),
        model.call("production_requests_read", { status: "requested" }),
        model.reply("Nine requests for cookies wait."),
      ]);
      const called = await ask(
        "Plan 48 cookies for the first request and 20 for the second.",
        "production_plan_edit",
        plan([first, "48"], [second, "20"]),
      );
      expect(called.changed).toBe(true);
      expect(cards).toMatchObject([
        {
          operation: "production_plan.edit",
          level: 1,
          facts: [
            {
              label: { en: "Planned quantity" },
              before: line("30"),
              after: line("48"),
              written: true,
            },
            {
              label: { en: "Planned quantity" },
              before: line("18"),
              after: line("20"),
              written: true,
            },
          ],
        },
      ]);
      expect(await waitingOperations(fixture, admin)).toEqual([]);
      await expect
        .poll(() => page.lines(), { timeout: 15_000 })
        .toEqual({ [first]: "48", [second]: "20", [third]: "40" });

      const [, , , fourth] = ids;
      if (fourth === undefined) throw new Error("The kitchen has no fourth");
      await page.submit("hand-third-more", page.set(third, "41"));
      const same = [
        await ask(
          "Plan 48 and 20 again.",
          "production_plan_edit",
          plan([first, "48"], [second, "20"]),
        ),
        await ask(
          "Plan 15 cookies for the fourth request.",
          "production_plan_edit",
          plan([fourth, "15"]),
        ),
      ];
      expect(same).toMatchObject([
        { edit: called.edit, changed: false },
        { edit: null, changed: false },
      ]);
      const pressedSame = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([fourth, "15"]),
      );
      expect(pressedSame.body).toMatchObject({
        outcome: { edit: null, changed: false },
        said: { ja: "製造計画はすでにこの数量です。" },
      });
      expect(cards).toHaveLength(1);
      await page.sync();
      expect(page.lines()).toEqual({
        [first]: "48",
        [second]: "20",
        [third]: "41",
      });
      await page.submit("hand-third-back", page.set(third, "40"));
      results.same = { agent: same, press: pressedSame.body };

      await page.submit("hand-first", page.set(first, "50"));

      const uncalled = await ask(
        "Take your plan back.",
        "production_plan_edit_undo",
        { locationId: LOCATION, edit: called.edit },
      );
      expect(uncalled.changed).toBe(true);
      expect(cards).toHaveLength(1);
      await expect
        .poll(() => page.lines(), { timeout: 15_000 })
        .toEqual({ [first]: "50", [second]: "18", [third]: "40" });

      const redone = await operate(
        fixture,
        operator,
        "production_plan.edit_undo",
        { locationId: LOCATION, edit: uncalled.edit },
      );
      expect(redone.body).toMatchObject({
        outcome: { changed: true },
        said: { en: "The change of the production plan is taken back." },
      });
      await expect
        .poll(() => page.lines(), { timeout: 15_000 })
        .toEqual({ [first]: "50", [second]: "20", [third]: "40" });
      const second_undo = await operate(
        fixture,
        operator,
        "production_plan.edit_undo",
        { locationId: LOCATION, edit: called.edit },
      );
      expect(second_undo.body).toMatchObject({
        outcome: { changed: false, edit: uncalled.edit },
      });
      const nothing = await operate(
        fixture,
        operator,
        "production_plan.edit_undo",
        { locationId: LOCATION, edit: `edit_${"0".repeat(32)}` },
      );
      expect(nothing.status).toBe(404);
      expect(nothing.body).toMatchObject({ error: "plan_edit_missing" });
      results.agent = { cards, called, uncalled };
      results.press = { redone: redone.body, again: second_undo.body };

      const waiting = await requests();
      const operatorChat = newConversationId();
      const production = pageOnScreen(
        "production-requests",
        null,
        "kitchen-tablet",
      );
      await model.turn(
        fixture,
        operator,
        operatorChat,
        "Review the plan.",
        [
          model.find("production_plan_read"),
          model.call("production_plan_read", { locationId: LOCATION }),
          model.reply("Nine quantities are ready for review."),
        ],
        production,
      );
      const review = model.lastValue<{
        requests: {
          requestId: string;
          requestRevision: number;
          plannedQuantity: string | null;
          requestedQuantity: string;
        }[];
        ingredients: unknown;
      }>();
      expect(review.requests).toHaveLength(waiting.length);
      expect(review.ingredients).toEqual(INGREDIENTS);
      await model.turn(
        fixture,
        operator,
        operatorChat,
        "Accept the plan.",
        [
          model.find("production_plan_accept"),
          model.call("production_plan_accept", {
            locationId: LOCATION,
            lines: review.requests.map(
              ({
                requestId,
                requestRevision,
                plannedQuantity,
                requestedQuantity,
              }) => ({
                requestId,
                requestRevision,
                quantity: plannedQuantity ?? requestedQuantity,
              }),
            ),
          }),
          model.reply("I asked for the acceptance."),
        ],
        production,
      );
      expect(model.lastValue<Answer>().kind).toBe("operation_staged");
      const [acceptCard, ...otherCards] = await waitingOperations(
        fixture,
        operator,
      );
      expect(otherCards).toEqual([]);
      if (acceptCard === undefined) throw new Error("No card for the accept");
      expect(acceptCard).toMatchObject({
        operation: "production_plan.accept",
        level: 2,
      });
      expect(acceptCard.facts).toHaveLength(LINES + SHORT.length);
      expect(acceptCard.facts[LINES - 1]).toMatchObject({ after: line("21") });
      expect(acceptCard.facts.slice(LINES)).toEqual(
        SHORT.map(({ words }) => ({
          label: { en: "Not enough stock", ja: "在庫不足" },
          before: null,
          after: words,
        })),
      );
      expect(
        (await decideOperation(fixture, admin, acceptCard, "allow")).status,
      ).toBe(404);
      const last = ids.at(-1);
      if (!last) throw new Error("Missing last request");
      await page.submit("adjust-last", page.set(last, "25"));
      const changed = await decideOperation(
        fixture,
        operator,
        acceptCard,
        "allow",
      );
      expect(changed.body).toMatchObject({ error: "operation_values_changed" });
      const [updated] = await waitingOperations(fixture, operator);
      if (!updated) throw new Error("No updated plan to review");
      expect(updated.facts[LINES - 1]).toMatchObject({
        before: { en: expect.stringContaining("25 planned") },
        after: line("21"),
      });
      expect(await requests()).toEqual(waiting);
      const accepted = await decideOperation(
        fixture,
        operator,
        updated,
        "allow",
      );
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      expect(accepted.body).toMatchObject({
        outcome: { accepted: 9, refused: 0, notReached: 0 },
      });
      const after = await requests();
      expect(
        Object.fromEntries(after.map(({ id, amount }) => [id, amount])),
      ).toMatchObject({ [first]: 50, [second]: 20, [third]: 40, [last]: 21 });
      expect(after.filter(({ status }) => status === "accepted")).toHaveLength(
        9,
      );
      results.reviewed = updated;
      const left = await readOnPage(operator, "production_plan.read", {
        locationId: LOCATION,
      });
      expect(left.body).toMatchObject({
        view: { requests: [], ingredients: INGREDIENTS },
      });
      results.ingredients = { card: acceptCard.facts.slice(LINES), left };
      await expect.poll(() => page.lines(), { timeout: 15_000 }).toEqual({});
      const late = await operate(
        fixture,
        operator,
        "production_plan.edit",
        plan([first, "60"]),
      );
      expect(late.body).toMatchObject({
        error: "plan_request_not_waiting",
        detail: { index: 0, status: "accepted" },
      });
      results.accepted = { answer: accepted.body, requests: after };
    } finally {
      await page.close();
    }

    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "production_plan.accept", status: "done", n: 1 },
        { operation: "production_plan.edit", status: "done", n: 3 },
        { operation: "production_plan.edit_undo", status: "done", n: 1 },
      ],
    });

    await writeArtifact("operations/production-plan.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Organisation, Session and Case Actors",
        "the room of the production plan and its socket",
        "the commerce engine of the test (the production requests)",
        "regional D1 (activity)",
      ],
      operations: [
        "production_plan.edit",
        "production_plan.edit_undo",
        "production_plan.accept",
      ],
      results,
      lines,
    });
  },
);

async function cookie(): Promise<string> {
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const recipe = stock.value.foodService.resources.recipeRevisions.find(
    ({ recipeId }) => recipeId === "recipe_sesame_cookie_stocked",
  );
  if (recipe?.output.kind !== "stocked")
    throw new Error("The café has no cookie recipe");
  return recipe.output.inventoryItemId;
}

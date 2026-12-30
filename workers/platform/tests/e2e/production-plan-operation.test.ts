// The shared production plan through the gate (FND-12): the planned
// quantities of one request of a person are one operation, and so is the
// undo of one such call. People edit the same plan on its page through the
// socket of its room (FND-10).
//
// The kitchen has three requests for cookies that wait for acceptance. An
// operator plans two of them with one press. The same list a second time
// writes nothing, a list with one wrong line sets none of its quantities,
// and a viewer changes nothing. She then plans the third request by hand on
// the open page. An administrator asks the agent in her private chat to plan
// two requests. The agent sends both quantities in one call, and she allows
// one card, which names each item with its quantity before and after. The
// open page then shows both quantities. The operator changes one of the two
// lines by hand. The administrator asks the agent to take its call back, and
// no card waits for an undo: the line that nobody touched gets its quantity
// from before the call, and the line of the operator stays. The undo of an
// undo sets the quantity of the agent again, and a second undo of one call
// has the answer of the first.
// At the end the operator accepts the plan, and the requests in the shop have
// the planned quantities.
//
// The model answers from a script and only chooses the tool calls. Product
// code reads the requests, sets the quantities in the room, keeps the record
// of each call and takes it back. The artifact is
// `output/operations/production-plan.json`.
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

const MERCHANT = "merchant_production_plan_operation";
const DAY = 86_400_000;
/** A line of a card: the item with the day of its request, then the quantity. */
function line(quantity: string): unknown {
  return expect.stringMatching(
    new RegExp(String.raw` \(\d{4}-\d{2}-\d{2}\) · ${quantity}$`, "u"),
  );
}

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

/** The input of one call: the quantities of one request of a person. */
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
        CAPABILITY_KEYS.commerceProductionPlanEdit,
        CAPABILITY_KEYS.commerceStockRequestChange,
      ],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const base = `${controlBase(organisationId)}/commerce`;
    /** What the Production requests page lists. */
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

    // 1. The kitchen has three requests for cookies: 24, 12 and 36 pieces.
    const setup = await operate(fixture, owner, "production.set_up", {});
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    const cookieItemId = await cookie();
    const ids: string[] = [];
    for (const [index, quantity] of ["24", "12", "36"].entries()) {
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

    // 2. The operator has the plan open. One press plans the first two
    //    requests. The same list again writes nothing and names the record
    //    of the first press. A viewer changes nothing.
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

      // 3. A list with one wrong line sets none of its quantities: a request
      //    that the shop does not have, half a cookie, and one request two
      //    times.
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

      // 4. The operator plans the third request by hand on the page.
      await page.submit("hand-third", page.set(third, "40"));

      // 5. The chat agent. The administrator asks in her private chat. The
      //    agent reads the requests and sends both quantities in one call.
      //    The quantities go into a plan that each member reads, so she
      //    allows one card, and the server then sets them. Nobody else
      //    decides what her chat read. The open page of the operator shows
      //    both quantities.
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
        // The plan keeps its quantities until she allows the card.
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
        model.reply("Three requests for cookies wait."),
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
            // One line for each request. Both are for the same cookie, so
            // each line names the day that the kitchen needs it.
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

      // 6. The operator changes the first line by hand, after the agent.
      await page.submit("hand-first", page.set(first, "50"));

      // 7. The agent takes its call back, and no card waits: an undo holds
      //    two ids. The second line gets the quantity from before the call.
      //    The first line is the operator's, and the third one was never the
      //    agent's: both stay.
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

      // 8. A press. The undo of the undo sets the quantity of the agent
      //    again. A second undo of the first call has the answer of the
      //    first undo, and an unknown record is refused.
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

      // 9. The administrator asks the agent to accept the plan. No step
      //    takes an acceptance back, so the agent gets a card that names
      //    each request with its quantity before and after. Until she
      //    allows it, each request waits. Another person cannot answer her
      //    card. After her allow, the requests in the shop have the planned
      //    quantities, and the plan is empty.
      const waiting = await requests();
      const planned = page.lines();
      await model.turn(fixture, admin, chat, "Accept the plan.", [
        model.find("production_plan_accept"),
        model.call("production_plan_accept", {
          locationId: LOCATION,
          lines: waiting.map((request) => ({
            requestId: request.id,
            requestRevision: null,
            quantity: planned[request.id] ?? String(request.amount),
          })),
        }),
        model.reply("I asked for the acceptance."),
      ]);
      expect(model.lastValue<Answer>().kind).toBe("operation_staged");
      const [acceptCard, ...otherCards] = await waitingOperations(
        fixture,
        admin,
      );
      expect(otherCards).toEqual([]);
      if (acceptCard === undefined) throw new Error("No card for the accept");
      expect(acceptCard).toMatchObject({
        operation: "production_plan.accept",
        level: 2,
        facts: [
          { label: { en: "Accepted quantity" }, written: true },
          { label: { en: "Accepted quantity" }, written: true },
          { label: { en: "Accepted quantity" }, written: true },
        ],
      });
      expect((await requests()).map(({ status }) => status)).toEqual([
        "requested",
        "requested",
        "requested",
      ]);
      expect(
        (await decideOperation(fixture, operator, acceptCard, "allow")).status,
      ).toBe(404);
      model.add(model.tell("The plan is accepted."));
      const accepted = await decideOperation(
        fixture,
        admin,
        acceptCard,
        "allow",
      );
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      await model.settled(admin, chat);
      expect(accepted.body).toMatchObject({
        outcome: { accepted: 3, refused: 0, notReached: 0 },
      });
      const after = await requests();
      expect(
        Object.fromEntries(after.map(({ id, amount }) => [id, amount])),
      ).toEqual({ [first]: 50, [second]: 20, [third]: 40 });
      expect(after.map(({ status }) => status)).toEqual([
        "accepted",
        "accepted",
        "accepted",
      ]);
      await expect.poll(() => page.lines(), { timeout: 15_000 }).toEqual({});
      // A request that is accepted has no line: the agent hears it.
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

    // 10. One line of the activity for each call, whoever asked.
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "production_plan.accept", status: "done", n: 1 },
        { operation: "production_plan.edit", status: "done", n: 1 },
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

/** The cookie that the café makes from a recipe. */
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

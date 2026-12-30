import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  answers,
  ask,
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import { connectCommerceFixture } from "./commerce-support";
import { openSocket } from "./hibernatable-socket-support";
import {
  createConversation,
  installMemoryFixture,
  workKind,
} from "./memory-support";
import { network } from "./network";
import { allowAsPortal, readRequest } from "./permission-request-support";
import { decideOperation, waitingOperations } from "./operation-support";
import {
  LOCATION,
  PlanJourney,
  PlanRoomClient,
  readPlan,
} from "./production-plan-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    productionPlanAgent?: Record<string, unknown>;
  }
}

it(
  "lets a private Portal chat agent ask to read production requests, then plans two lines in one call that waits on one card while a person plans a third, and the owner allows the card and accepts the result",
  { timeout: 240_000 },
  productionPlanAgentJourney,
);

const MERCHANT_ID = "merchant_bakery_c3_plan_agent";
const QUESTION = `Plan today's production for ${LOCATION}.`;
const ASKED = "I asked for permission to plan production.";
const STAGED =
  "I put two lines on a card. Allow it, and they go into the plan.";
const ANSWER = "The two lines are in the plan. Review the plan and accept it.";

type Recorded = {
  readonly requests: Record<string, unknown>[];
  readonly turns: string[][];
  readonly editOutputs: string[];
  planRead: string;
};

async function productionPlanAgentJourney({
  task,
}: TestContext): Promise<void> {
  const { author, reviewer, route, paths } = await installMemoryFixture();
  await connectCommerceFixture(
    author.organisationId,
    author.userId,
    MERCHANT_ID,
  );
  const shop = new PlanJourney(
    author.organisationId,
    MERCHANT_ID,
    author.session,
  );
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: author.organisationId,
    merchantId: MERCHANT_ID,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  await shop.setUpProduction();
  const [first, second, third] = await shop.createRequests(3);
  if (first === undefined || second === undefined || third === undefined)
    throw new Error("Production requests missing");
  const opened = await shop.requested();

  const page = new PlanRoomClient(
    await openSocket(
      `https://localhost/v1/control/organisations/${author.organisationId}/commerce/inventory/production-plan/${LOCATION}/socket`,
      reviewer.session,
    ),
  );
  expect(await page.sync()).toMatchObject({ access: "edit" });

  const recorded: Recorded = {
    requests: [],
    turns: [],
    editOutputs: [],
    planRead: "",
  };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, recorded, [first, second]),
    ),
  );
  const conversationId = newConversationId();
  await createConversation(author, conversationId, route);

  await ask(author, paths.chat, conversationId, route.model, QUESTION, "plan");

  const pause = await pausedRequest(author, paths.chat, conversationId);
  const request = await readRequest(
    author.organisationId,
    author.session,
    pause.id,
  );
  expect(request).toMatchObject({ status: "pending", origin: "portal_chat" });
  expect(request.items).toEqual(
    expect.arrayContaining([
      ...[
        ["owner", "Owners"],
        ["admin", "Admins"],
        ["operator", "Operators"],
        ["viewer", "Viewers"],
      ].map(([role, subjectLabel]) =>
        expect.objectContaining({
          itemId: `commerce.entity.read:production_requests:${role}`,
          label: "Read production requests",
          granted: false,
          grant: expect.objectContaining({
            subjectLabel,
            target: expect.objectContaining({
              kind: "commerce_list",
              listId: "production_requests",
            }),
          }),
        }),
      ),
      expect.objectContaining({
        capabilityId: "commerce.production_plan.edit",
        granted: false,
      }),
    ]),
  );

  await page.submit("person-third", page.set(third, "40"));

  const allowed = await allowAsPortal(
    author.organisationId,
    author.session,
    pause.id,
  );
  expect(allowed.status, await allowed.clone().text()).toBe(200);
  const resumed = await resumeChat(
    author,
    paths.chat,
    conversationId,
    pause.id,
  );
  expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
  await expect
    .poll(workKind.bind(null, author, conversationId), { timeout: 60_000 })
    .toBe("ready");
  expect(recorded.planRead).toContain(third);
  expect(recorded.planRead).toContain("Sesame cookie");
  expect(recorded.planRead.replaceAll("\\", "")).toContain(
    '"plannedQuantity":"40"',
  );
  expect(recorded.editOutputs).toHaveLength(1);
  expect(recorded.editOutputs[0]).toContain("operation_staged");
  const [card, ...otherCards] = await waitingOperations(author, author);
  expect(otherCards).toEqual([]);
  if (card === undefined)
    throw new Error(`No card waits: ${recorded.editOutputs.join("\n")}`);
  expect(await page.lines()).toEqual({ [third]: "40" });

  const decided = await decideOperation(author, author, card, "allow");
  expect(decided.status, JSON.stringify(decided.body)).toBe(200);
  const planned = { [first]: "48", [second]: "36", [third]: "40" };
  await expect.poll(() => page.lines()).toEqual(planned);
  await expect
    .poll(() => answers(author, conversationId), { timeout: 60_000 })
    .toEqual([STAGED, ANSWER]);

  const accepted = await shop.acceptedPlan(
    opened.map((line) => ({
      requestId: line.id,
      requestRevision: line.revision,
      quantity: planned[line.id] ?? String(line.quantity.amount),
    })),
  );
  expect(accepted.every((line) => line.result === "accepted")).toBe(true);
  const after = await shop.requestFields([first, second, third]);
  for (const [id, quantity] of Object.entries(planned))
    expect(after.get(id)).toMatchObject({
      status: "accepted",
      quantity: { amount: Number(quantity) },
    });
  await expect.poll(() => page.lines()).toEqual({});
  await page.close();

  task.meta.productionPlanAgent = {
    location: LOCATION,
    requests: { first, second, third },
    permissionRequest: request,
    agentEdit: recorded.editOutputs[0],
    card,
    cardAnswer: decided.body,
    toolsAtTurnStart: recorded.turns,
    personLine: { [third]: "40" },
    planBeforeAccept: planned,
    accept: accepted,
    commerceAfter: Object.fromEntries(after),
    answers: await answers(author, conversationId),
  };
}

async function replyToModel(
  recorded: Recorded,
  edits: readonly [string, string],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  recorded.requests.push(body);
  const offered = offeredToolNames(body);
  const id = `plan_agent_${String(recorded.requests.length)}`;
  const called = lastCalledTool(body);
  if (called === null) {
    recorded.turns.push(offered);
    if (recorded.turns.length === 1) {
      expect(offered).toContain("request_permission");
      return openRouterToolCall(
        "request_permission",
        {
          capabilityIds: requestableIds(body).filter((capability) =>
            [
              "commerce.entity_plane.context",
              "commerce.production_plan.edit",
            ].includes(capability),
          ),
          entityTypeReads: ["production_requests"],
        },
        `call_${id}`,
      );
    }
    if (recorded.turns.length > 2)
      return openRouterText(
        JSON.stringify({ kind: "reply", text: ANSWER }),
        id,
      );
    return offered.includes("production_plan_read")
      ? readPlan(id)
      : openRouterToolCall(
          "tool_search",
          { query: "production_plan_read production_plan_edit" },
          `call_${id}`,
        );
  }
  const output = requireLastToolOutput(body);
  switch (called) {
    case "request_permission":
      expect(output).toContain("Allow prompt");
      return openRouterText(JSON.stringify({ kind: "reply", text: ASKED }), id);
    case "tool_search":
      return readPlan(id);
    case "production_plan_read":
      recorded.planRead = output;
      return openRouterToolCall(
        "production_plan_edit",
        {
          locationId: LOCATION,
          edits: [
            { requestId: edits[0], quantity: "48" },
            { requestId: edits[1], quantity: "36" },
          ],
        },
        `call_${id}`,
      );
    case "production_plan_edit":
      recorded.editOutputs.push(output);
      return openRouterText(
        JSON.stringify({ kind: "reply", text: STAGED }),
        id,
      );
    default:
      throw new Error(`Unexpected tool ${called}: ${output}`);
  }
}

function requestableIds(body: Record<string, unknown>): string[] {
  const tools = Array.isArray(body.tools) ? body.tools : [];
  for (const tool of tools) {
    if (!isRecord(tool) || !isRecord(tool.function)) continue;
    if (tool.function.name !== "request_permission") continue;
    const parameters = tool.function.parameters;
    if (
      isRecord(parameters) &&
      isRecord(parameters.properties) &&
      isRecord(parameters.properties.capabilityIds) &&
      isRecord(parameters.properties.capabilityIds.items) &&
      Array.isArray(parameters.properties.capabilityIds.items.enum)
    )
      return parameters.properties.capabilityIds.items.enum.filter(
        (value): value is string => typeof value === "string",
      );
  }
  return [];
}

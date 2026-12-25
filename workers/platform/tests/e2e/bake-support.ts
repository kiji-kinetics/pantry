import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import type { HttpResponseResolver } from "msw";
import { expect } from "vitest";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import {
  parseBakeBoard,
  type BakeBoard,
  type BakeLevelChange,
  type BakeProposalView,
} from "@kiji-kinetics/kitchen-control-api";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "../../../../packages/production-simulation/src/recipes/bakery/financier-production";
import counterDay from "../../../../scripts/plan-24/counter-day.json";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { placePickupOrder, required } from "./cafe-order-support";
import { finished, messageWord, startChat } from "./chat-journey-support";
import {
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import { connectCommerceFixture } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import type { Member, MemoryFixture } from "./memory-support";
import { allowAsPortal } from "./permission-request-support";
import { approvalFollowUpInput } from "./pi-sdk-effect-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";

/**
 * Plan 24: the café counter of the bake journeys. The café sells financiers
 * through its real QR order path, from the declared morning of
 * scripts/plan-24/counter-day.json, and Commerce restocks the counter. The
 * Bakes page reads and writes through the Portal's routes.
 */

export const day = counterDay;

export type DayEvent = Readonly<{
  at: string;
  kind: "sale" | "restock" | "checkpoint";
  quantity?: number;
  name?: string;
}>;

const EVENTS = day.events as readonly DayEvent[];

export type Artifact = Record<string, unknown>;

/** The café of a demo shop, with a counted financier on its menu. */
export async function openCounterShop(
  organisationId: string,
  ownerUserId: string,
  /** The merchant that the shop's fixture already connected, if any. */
  connected: string | null = null,
  /** The day's events and its opening count, if not the declared morning. */
  dayOf: Readonly<{
    openingStock: number;
    events: readonly DayEvent[];
  }> = { openingStock: day.openingStock, events: EVENTS },
) {
  const merchantId =
    connected ?? `merchant_bakes_${crypto.randomUUID().replaceAll("-", "")}`;
  if (connected === null)
    await connectCommerceFixture(organisationId, ownerUserId, merchantId);
  const admin = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  await required(
    admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: organisationId,
      merchantId,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    }),
  );
  const base = async (key: string) => ({
    merchantId,
    expectedMerchantRevision: (
      await required(admin.readStockSnapshot(merchantId))
    ).commerce.merchantRevision,
    idempotencyKey: `bakes_${key}`,
  });
  const snapshot = await required(admin.readStockSnapshot(merchantId));
  const salesChannel = snapshot.commerce.resources.salesChannels.find(
    (channel) => channel.id === "sales_channel_cafe",
  );
  if (salesChannel === undefined) throw new Error("No café sales channel");
  const at = new Date().toISOString();
  const { product } = day;
  await openCountedItem(merchantId, {
    inventoryItemId: product.inventoryItemId,
    positionId: product.positionId,
    merchantCode: "COUNTER-FINANCIER",
    name: product.name,
    category: "finished_good",
  });
  await applied(
    admin.prepareCatalogListing({
      ...(await base("listing")),
      salesChannel,
      product: {
        id: product.productId,
        revision: 1,
        title: product.name,
        description: "A brown-butter financier, baked each morning.",
        handle: null,
        productType: "Pastry",
        vendor: "",
        tags: [],
        status: "active",
        occurredAt: at,
      },
      variant: {
        id: product.variantId,
        revision: 1,
        productId: product.productId,
        sku: "COUNTER-FINANCIER",
        title: product.name,
        options: [],
        media: [],
        barcode: null,
        status: "active",
        occurredAt: at,
      },
      offer: {
        id: "offer_counter_financier_cafe",
        revision: 1,
        variantId: product.variantId,
        salesChannelId: salesChannel.id,
        price: { amountMinor: product.priceMinor, currency: "JPY" },
        compareAtPrice: null,
        availability: { state: "available" },
        lifecycle: { state: "prepared", preparedAt: at },
        occurredAt: at,
      },
      consumptionPlan: {
        consumptionPlanId: "consumption_plan_counter_financier",
        variantId: product.variantId,
        revision: 1,
        scope: { kind: "location", locationId: "location_cafe" },
        mode: {
          kind: "direct",
          components: [
            {
              inventoryItemId: product.inventoryItemId,
              quantity: { amount: 1, scale: 0, unit: "each" },
            },
          ],
          commitOn: "fulfillment_completed",
        },
        lifecycle: "active",
      },
    }),
  );
  await applied(
    admin.publishCatalogListing({
      merchantId,
      idempotencyKey: "bakes_publish",
      productId: product.productId,
      productRevision: 1,
      variantId: product.variantId,
      variantRevision: 1,
      offerId: "offer_counter_financier_cafe",
      offerRevision: 1,
      salesChannelId: salesChannel.id,
      salesChannelRevision: salesChannel.revision,
    }),
  );
  const change = async (
    key: string,
    change:
      | Readonly<{ kind: "count"; pieces: number }>
      | Readonly<{ kind: "add"; pieces: number }>,
  ) => {
    const stock = await required(admin.readStockSnapshot(merchantId));
    const position = stock.commerce.resources.inventoryPositions.find(
      (candidate) => candidate.id === product.positionId,
    );
    if (position === undefined) throw new Error("No financier position");
    const quantity = { amount: change.pieces, scale: 0, unit: "each" } as const;
    await applied(
      admin.reconcileInventory({
        merchantId,
        expectedMerchantRevision: stock.commerce.merchantRevision,
        idempotencyKey: `bakes_${key}`,
        inventoryPositionId: product.positionId,
        inventoryPositionRevision: position.revision,
        target: { kind: "aggregate" },
        change:
          change.kind === "count"
            ? {
                kind: "count",
                observedQuantity: quantity,
                explanation: "Opening count of the counter.",
              }
            : {
                kind: "adjustment",
                direction: "increase",
                quantity,
                reason: "correction",
                explanation: "Fresh financiers reached the counter.",
              },
      }),
    );
  };
  await change("opening", { kind: "count", pieces: dayOf.openingStock });
  await reconcileFeed();
  let next = 0;
  return {
    merchantId,
    /** Runs the declared day's events up to the named checkpoint. */
    async runUntil(checkpoint: string): Promise<void> {
      for (; next < dayOf.events.length; next += 1) {
        const event = dayOf.events[next];
        if (event === undefined) break;
        if (event.kind === "checkpoint") {
          if (event.name === checkpoint) {
            next += 1;
            return;
          }
          continue;
        }
        const key = `${event.kind}_${String(next)}`;
        if (event.kind === "sale")
          await placePickupOrder(
            merchantId,
            "storefront_cafe",
            [
              {
                kind: "catalog",
                variantId: product.variantId,
                quantity: event.quantity ?? 1,
              },
            ],
            { key, email: "counter@example.test" },
          );
        else await change(key, { kind: "add", pieces: event.quantity ?? 0 });
        await reconcileFeed();
      }
      throw new Error(`No checkpoint ${checkpoint}`);
    },
  };
}

/**
 * An item that the café counts in pieces, with its position at the café:
 * the financier of the counter, or an ingredient such as a box of eggs.
 */
export async function openCountedItem(
  merchantId: string,
  item: Readonly<{
    inventoryItemId: string;
    positionId: string;
    merchantCode: string;
    name: string;
    category: "ingredient" | "packaging" | "finished_good";
  }>,
): Promise<void> {
  const admin = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const base = async (key: string) => ({
    merchantId,
    expectedMerchantRevision: (
      await required(admin.readStockSnapshot(merchantId))
    ).commerce.merchantRevision,
    idempotencyKey: `counted_${item.inventoryItemId}_${key}`,
  });
  await applied(
    admin.createInventoryItem({
      ...(await base("item")),
      inventoryItemId: item.inventoryItemId,
      merchantCode: item.merchantCode,
      name: item.name,
      baseUnit: "each",
      category: item.category,
      tracking: { kind: "aggregate" },
    }),
  );
  await applied(
    admin.openInventoryPosition({
      ...(await base("position")),
      inventoryPositionId: item.positionId,
      inventoryItemId: item.inventoryItemId,
      inventoryItemRevision: 1,
      locationId: "location_cafe",
      locationRevision: 1,
    }),
  );
}

export async function reconcileFeed(): Promise<void> {
  const results = await runScheduledCommerceOutboxReconciliation(
    env,
    Date.now(),
  );
  for (const result of results)
    expect(result).toMatchObject({ kind: "drained", rejected: 0 });
}

async function applied(
  result: ReturnType<CommerceAdminClient["createInventoryItem"]>,
): Promise<void> {
  const value = await required(result);
  if (value.outcome === "rejected")
    throw new Error(JSON.stringify(value.error));
}

/**
 * The financier recipe in Kitchen, with one applied revision (Plan 84). Its
 * bake step gives a bake run its oven program, in seconds.
 */
export async function applyFinancierWorkflow(
  organisationId: string,
  session: IssuedControlSession,
  bakeSeconds = 900,
): Promise<void> {
  const compiled = await compileFinancierRecipe(
    financierRecipeInput(1, 2, bakeSeconds),
  );
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.error));
  const response = await send(
    `${controlBase(organisationId)}/bakery/workflows/${day.level.workflowId}/apply`,
    session,
    "POST",
    {
      document: importScenario(compiled.value, {
        title: "Financier",
        recipe: "financier",
      }),
      baseDigest: null,
    },
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
}

export function levelOf(inventoryItemId: string) {
  return {
    inventoryItemId,
    productName: day.product.name,
    levelPieces: day.level.levelPieces,
    piecesPerGroup: day.level.piecesPerGroup,
    workflowId: day.level.workflowId,
    kitchenLocation: day.level.kitchenLocation,
    expectedRevision: null as number | null,
  };
}

/**
 * A level as a journey names it: each part of the one level, and the revision
 * that the page read (null: the product has no level yet).
 */
export type JourneyLevel = Readonly<{
  inventoryItemId: string;
  productName: string;
  levelPieces: number;
  piecesPerGroup: number;
  workflowId: string | null;
  kitchenLocation: string | null;
  expectedRevision: number | null;
  /** Left out keeps the deadline or the limit that the level has. */
  decideByMinute?: number | null;
  limitPieces?: number | null;
}>;

/** The input of `bake_level.set` that the level drawer sends for a level. */
export function levelChange(level: JourneyLevel): BakeLevelChange {
  return {
    inventoryItemId: level.inventoryItemId,
    levelPieces: level.levelPieces,
    productName: level.productName,
    piecesPerGroup: level.piecesPerGroup,
    baker:
      level.workflowId === null || level.kitchenLocation === null
        ? { kind: "hand" }
        : {
            kind: "robots",
            workflowId: level.workflowId,
            kitchenLocation: level.kitchenLocation,
          },
    decideBy:
      level.decideByMinute === undefined
        ? null
        : { minute: level.decideByMinute },
    limit:
      level.limitPieces === undefined ? null : { pieces: level.limitPieces },
    day: null,
    expectedRevision: level.expectedRevision ?? 0,
  };
}

/** What an agent sends to change the pieces of a level that exists. */
export function piecesAlone(
  inventoryItemId: string,
  levelPieces: number,
): BakeLevelChange {
  return {
    inventoryItemId,
    levelPieces,
    productName: null,
    piecesPerGroup: null,
    baker: null,
    decideBy: null,
    limit: null,
    day: null,
    expectedRevision: null,
  };
}

/** Sets a level as the Bakes page does: the operation `bake_level.set`. */
export function setLevel(
  organisationId: string,
  session: IssuedControlSession,
  input: unknown,
) {
  return send(
    `${controlBase(organisationId)}/operations/bake_level.set`,
    session,
    "POST",
    { input },
  );
}

export function putLevel(
  organisationId: string,
  session: IssuedControlSession,
  level: JourneyLevel,
) {
  return setLevel(organisationId, session, levelChange(level));
}

export function decide(
  organisationId: string,
  session: IssuedControlSession,
  proposal: Pick<BakeProposalView, "proposalId">,
  body: Readonly<
    { decision: "approve" } | { decision: "reject"; reason: string }
  >,
) {
  return send(
    `${controlBase(organisationId)}/bakes/proposals/${proposal.proposalId}/decision`,
    session,
    "POST",
    body,
  );
}

export async function readBoard(
  organisationId: string,
  session: IssuedControlSession,
): Promise<BakeBoard> {
  const read = await send(
    `${controlBase(organisationId)}/bakes`,
    session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return parseBakeBoard(read.body);
}

export function productOf(board: BakeBoard): BakeBoard["products"][number] {
  const product = board.products.find((item) => item.name === day.product.name);
  if (product === undefined) throw new Error("No counted financier");
  return product;
}

export async function onlyProposal(
  organisationId: string,
  session: IssuedControlSession,
): Promise<BakeProposalView> {
  const { proposals } = await readBoard(organisationId, session);
  expect(proposals).toHaveLength(1);
  const proposal = proposals[0];
  if (proposal === undefined) throw new Error("No proposal");
  return proposal;
}

export async function proposalOf(
  organisationId: string,
  session: IssuedControlSession,
  wanted: Pick<BakeProposalView, "proposalId">,
): Promise<BakeProposalView> {
  const proposal = (await readBoard(organisationId, session)).proposals.find(
    (item) => item.proposalId === wanted.proposalId,
  );
  if (proposal === undefined) throw new Error("No such proposal");
  return proposal;
}

export async function writeArtifact(
  path: string,
  value: Artifact,
): Promise<void> {
  const response = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/${path}`,
    {
      method: "PUT",
      body: JSON.stringify({ status: "passed", ...value }),
    },
  );
  expect(response.status, await response.clone().text()).toBe(200);
}

/**
 * The Organisation Actor's connection to Commerce loses answers: Commerce
 * makes the first stock change, its answer is lost, and no receipt can be
 * read. The commerce engine itself runs as it is.
 */
export async function loseCommerceAnswers(
  organisation: MemoryFixture["organisation"],
) {
  let lost = 0;
  const fetchAndLose: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (lost > 0 && path.includes("/command-receipts/"))
      throw new Error("The connection to Commerce is down.");
    const response = await env.COMMERCE.fetch(request);
    if (!path.endsWith("/inventory/reconciliations")) return response;
    await response.arrayBuffer();
    lost += 1;
    throw new Error("The answer of Commerce was lost.");
  };
  const original = await runInDurableObject(organisation, (instance) => {
    const descriptor = Object.getOwnPropertyDescriptor(instance, "env");
    if (descriptor === undefined) throw new Error("The Actor has no env.");
    const faulty: unknown = Object.create(
      Reflect.get(instance, "env") as object,
      { COMMERCE: { value: { fetch: fetchAndLose } } },
    );
    Object.defineProperty(instance, "env", { ...descriptor, value: faulty });
    return descriptor;
  });
  return {
    lost: () => lost,
    restore: () =>
      runInDurableObject(organisation, (instance) => {
        Object.defineProperty(instance, "env", original);
      }),
  };
}

export type Journey = {
  readonly outputs: Record<string, string[]>;
  readonly offered: Set<string>;
  inventoryItemId: string;
  proposalId: string;
};

export type Script = Readonly<{
  tool: string;
  args: () => Record<string, unknown>;
  ask?: readonly string[];
  /** The record reads that the ask names with its capabilities. */
  reads?: readonly string[];
}>;

export { toolValue } from "./tool-answer-support";

export function lastOutput(
  journey: Pick<Journey, "outputs">,
  word: string,
): string {
  const output = journey.outputs[word]?.at(-1);
  if (output === undefined) throw new Error(`No output for ${word}`);
  return output;
}

/**
 * One chat message that pauses on `pauses` requests, one after the other,
 * and the person allows each one in place.
 */
export async function chatThrough(
  fixture: MemoryFixture,
  person: Member,
  word: string,
  pauses = 1,
): Promise<ConversationId> {
  const conversationId = await startChat(fixture, person, word);
  let previous: string | null = null;
  for (let count = 0; count < pauses; count += 1) {
    const pause = await pausedRequest(
      person,
      fixture.paths.chat,
      conversationId,
      previous,
    );
    const allowed = await allowAsPortal(
      person.organisationId,
      person.session,
      pause.id,
    );
    expect(allowed.status, await allowed.clone().text()).toBe(200);
    const resumed = await resumeChat(
      person,
      fixture.paths.chat,
      conversationId,
      pause.id,
    );
    expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    previous = pause.id;
  }
  await finished(person, conversationId);
  return conversationId;
}

export async function chatDirect(
  fixture: MemoryFixture,
  person: Member,
  word: string,
): Promise<ConversationId> {
  const conversationId = await startChat(fixture, person, word);
  await finished(person, conversationId);
  return conversationId;
}

let replies = 0;

/**
 * The fake model of an agent journey (bakes, costs, sell-outs): it calls each word's tool, asks
 * for the tool's capability when the turn does not offer it, and keeps each
 * tool output. It only answers; the tools produce every outcome.
 */
export async function replyToModel(
  journey: Pick<Journey, "outputs" | "offered">,
  scripts: () => Readonly<Record<string, Script>>,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  replies += 1;
  const id = `bake_${String(replies)}`;
  const reply = (text: string): Response =>
    openRouterText(JSON.stringify({ kind: "reply", text }), id);
  for (const name of offeredToolNames(body)) journey.offered.add(name);
  // The turn that tells the agent the end of its card has no script.
  if (approvalFollowUpInput(body) !== null)
    return reply("I read the end of the card.");
  const all = scripts();
  const word = messageWord(body, ["GETREADY", ...Object.keys(all)]);
  const called = lastCalledTool(body);
  // A commerce tool needs the shop's commerce context: the person allows it
  // once in a chat of its own.
  if (word === "GETREADY")
    return called === null
      ? openRouterToolCall(
          "request_permission",
          {
            capabilityIds: ["commerce.entity_plane.context"],
            entityTypeReads: [],
          },
          `call_${id}`,
        )
      : reply("Ready.");
  const script = all[word];
  if (script === undefined) throw new Error(`No script for ${word}`);
  const callTool = (): Response =>
    openRouterToolCall(script.tool, script.args(), `call_${id}`);
  if (called === null)
    return offeredToolNames(body).includes(script.tool)
      ? callTool()
      : openRouterToolCall(
          "tool_search",
          { query: script.tool, limit: 1 },
          `call_${id}`,
        );
  const output = requireLastToolOutput(body);
  switch (called) {
    case "tool_search":
      if (offeredToolNames(body).includes(script.tool)) return callTool();
      if (script.ask === undefined)
        throw new Error(`${word} found no ${script.tool}: ${output}`);
      return openRouterToolCall(
        "request_permission",
        { capabilityIds: script.ask, entityTypeReads: script.reads ?? [] },
        `call_${id}`,
      );
    case "request_permission":
      expect(output).toContain("Allow prompt");
      return reply("I asked for permission.");
    case script.tool:
      if (output.includes("Allow prompt"))
        return reply("I asked for permission.");
      journey.outputs[word] = [...(journey.outputs[word] ?? []), output];
      return reply(`Finished ${word}.`);
    default:
      throw new Error(`Unexpected tool ${called} for ${word}`);
  }
}

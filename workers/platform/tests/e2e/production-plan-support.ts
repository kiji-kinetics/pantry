// The café plan journeys: production requests in Commerce through the
// Portal's routes, and one person's socket on a location's shared plan.
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import type { CollaborationAgentActivity } from "@kiji-kinetics/collaboration";
import {
  parseInventoryProductionContext,
  parseInventoryReceiptContext,
  parseProductionDemand,
  type InventoryProductionRequest,
} from "@kiji-kinetics/kitchen-control-api";
import {
  ProductionPlanDoc,
  type ProductionPlanUpdate,
} from "@kiji-kinetics/production-plan-crdt";
import {
  encodePlanClientMessage,
  parsePlanServerMessage,
  type PlanServerMessage,
} from "@kiji-kinetics/production-plan-crdt/protocol";
import {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
  parseEntityPlaneCommand,
  parseListEntryReadRequest,
  parseProductionRequestFields,
  productionRequestAttributes,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import { commerceClient, commerceHeaders } from "./commerce-support";
import { closeSocket } from "./hibernatable-socket-support";
import { operate } from "./operation-support";
import { openRouterToolCall } from "./slack-journey-support";

export const LOCATION = "location_cafe";
export const PRODUCTION = "/inventory/production-requests";

/** One line of "Accept plan", as the page sends it. */
export type AcceptLine = Readonly<{
  requestId: string;
  requestRevision: number | null;
  quantity: string;
}>;

/** The result of one line of `production_plan.accept`. */
type AcceptedLine = Readonly<{
  requestId: string;
  result: "accepted" | "refused" | "not_reached";
  reason: string | null;
  revised: boolean;
}>;

/** The model's call that reads the plan of the café's location. */
export function readPlan(id: string): Promise<Response> | Response {
  return openRouterToolCall(
    "production_plan_read",
    { locationId: LOCATION },
    `call_${id}`,
  );
}

export class PlanJourney {
  readonly entities = new CommerceEntityPlaneClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  readonly native = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });

  constructor(
    readonly organisationId: string,
    readonly merchantId: string,
    readonly session: Awaited<ReturnType<typeof commerceClient>>["session"],
  ) {}

  /** Turns production requests on, as an admin does one time. */
  async setUpProduction(): Promise<void> {
    const done = await operate(this, this, "production.set_up", {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
  }

  /** "Accept plan" of the café, as the page of a person sends it. */
  acceptPlan(
    lines: readonly AcceptLine[],
    key?: string,
    session = this.session,
  ) {
    return operate(
      this,
      { session },
      "production_plan.accept",
      { locationId: LOCATION, lines },
      key,
    );
  }

  /** The lines of an accept that the gate answered with 200. */
  async acceptedPlan(
    lines: readonly AcceptLine[],
    key?: string,
  ): Promise<readonly AcceptedLine[]> {
    const answer = await this.acceptPlan(lines, key);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return (answer.body as { outcome: { lines: readonly AcceptedLine[] } })
      .outcome.lines;
  }

  async stock(): Promise<CommerceStockSnapshot> {
    const stock = await this.native.readStockSnapshot(this.merchantId);
    if (!stock.ok) throw new Error(JSON.stringify(stock.error));
    return stock.value;
  }

  async merchantRevision(): Promise<number> {
    return (await this.stock()).commerce.merchantRevision;
  }

  /** A staff description change, straight to Commerce. */
  async describeProduct(slug: string): Promise<void> {
    const snapshot = await this.native.readSnapshot(this.merchantId);
    if (!snapshot.ok) throw new Error("Snapshot read failed");
    const product = snapshot.value.resources.products.find(
      (item) => item.id === `product_${slug}`,
    );
    if (product === undefined) throw new Error(`Product ${slug} missing`);
    const key = `describe_${slug}_${crypto.randomUUID()}`;
    const result = await this.native.updateProductDescription({
      merchantId: this.merchantId,
      expectedMerchantRevision: snapshot.value.merchantRevision,
      productId: product.id,
      expectedProductRevision: product.revision,
      description: `Now with ${slug.replace("_", " ")} from batch ${key.slice(-4)}.`,
      idempotencyKey: key,
    });
    expect(result.ok && result.value.outcome, JSON.stringify(result)).toBe(
      "applied",
    );
  }

  /**
   * A physical count of the café's oat milk, as staff record it in the
   * Portal. A count below the stock is a decrease movement in Commerce.
   */
  async countOatMilk(amount: number): Promise<void> {
    const stock = await this.stock();
    const position = stock.commerce.resources.inventoryPositions.find(
      (candidate) =>
        candidate.inventoryItemId === "inventory_oat_milk" &&
        candidate.locationId === LOCATION,
    );
    if (position === undefined) throw new Error("Oat milk position missing");
    const context = parseInventoryReceiptContext(
      await this.read(`/inventory/receipts?position=${position.id}`),
    );
    const counted = await operate(this, this, "stock.count", {
      inventoryItemId: context.inventoryItemId,
      locationId: context.locationId,
      quantity: String(amount),
      lotCode: context.lots[0]?.code ?? null,
      note: "Physical count of the oat milk",
      expectedRevision: context.inventoryPositionRevision,
    });
    expect(counted.status, JSON.stringify(counted.body)).toBe(200);
  }

  /** Creates `count` requests at the café for a stocked recipe's product. */
  async createRequests(count: number): Promise<string[]> {
    const stock = await this.stock();
    const recipe = stock.foodService.resources.recipeRevisions.find(
      (candidate) =>
        candidate.recipeId === "recipe_sesame_cookie_stocked" &&
        candidate.output.kind === "stocked",
    );
    if (recipe === undefined || recipe.output.kind !== "stocked")
      throw new Error("Stocked recipe missing");
    const position = stock.commerce.resources.inventoryPositions.find(
      (candidate) =>
        recipe.output.kind === "stocked" &&
        candidate.inventoryItemId === recipe.output.inventoryItemId &&
        candidate.locationId === LOCATION,
    );
    if (position === undefined) throw new Error("Café position missing");
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
      const context = parseInventoryProductionContext(
        await this.read(`${PRODUCTION}?position=${position.id}`),
      );
      const option = context.recipes[0];
      if (option === undefined || context.demand.kind !== "ready")
        throw new Error("Production context missing");
      const key = `production:plan-${index}-${crypto.randomUUID()}`;
      await this.write(
        PRODUCTION,
        {
          kind: "create",
          listRevision: context.demand.listRevision,
          inventoryItemId: context.inventoryItemId,
          locationId: context.locationId,
          merchantRevision: context.merchantRevision,
          positionId: context.inventoryPositionId,
          positionRevision: context.inventoryPositionRevision,
          recipeId: option.id,
          recipeRevision: option.revision,
          quantity: option.yield,
          neededBy: new Date(Date.now() + 86_400_000).toISOString(),
          requestedAt: new Date().toISOString(),
        },
        key,
      );
      ids.push(`production_request_${key}`);
    }
    return ids;
  }

  /** The café's requests that wait for acceptance, as the page reads them. */
  async requested(): Promise<InventoryProductionRequest[]> {
    const raw = await this.read(`${PRODUCTION}?location=${LOCATION}`);
    if (!isRecord(raw)) throw new Error("Production page missing");
    const demand = parseProductionDemand(raw.demand);
    if (demand.kind !== "ready") throw new Error("Production page missing");
    return demand.requests.filter((request) => request.status === "requested");
  }

  /** Another writer changes a request's quantity directly in Commerce. */
  async reviseInCommerce(requestId: string, whole: number) {
    const read = await this.readEntry("production_requests", requestId);
    const fields = parseProductionRequestFields(read.entry.attributeValues);
    const quantity = {
      ...fields.quantity,
      amount: whole * 10 ** fields.quantity.scale,
    };
    await this.writeEntry(
      read,
      productionRequestAttributes({ ...fields, quantity }),
    );
    return { requestId, fromRevision: Number(read.entry.revision), quantity };
  }

  /** One entry of a commerce list, with the revisions that a write names. */
  async readEntry(listId: string, entryId: string) {
    const read = await this.entities.readListEntry(
      parseListEntryReadRequest({
        merchantId: this.merchantId,
        listId,
        entryId,
      }),
    );
    if (!read.ok || read.value.kind !== "found")
      throw new Error(`No entry ${entryId} in ${listId}`);
    return read.value;
  }

  /** New values of an entry, straight to Commerce, as another writer. */
  async writeEntry(
    read: Awaited<ReturnType<PlanJourney["readEntry"]>>,
    attributeValues: readonly unknown[],
  ): Promise<void> {
    const revision = Number(read.entry.revision);
    const commandId = `other-writer-${crypto.randomUUID()}`;
    const target = {
      entry: {
        entryId: read.entry.entryId,
        listId: read.entry.listId,
        revision,
      },
      expectedRevision: revision,
    };
    const result = await this.entities.command(
      parseEntityPlaneCommand({
        organisationId: this.organisationId,
        merchantId: this.merchantId,
        expectedMerchantRevision: Number(read.merchantRevision),
        commandId,
        authority: {
          kind: "commerce_list_entry_command",
          context: {
            organisationId: this.organisationId,
            merchantId: this.merchantId,
            principalId: "another-writer",
            sensitivityCeiling: "restricted",
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            causation: { kind: "command", commandId },
          },
          scope: { kind: "commerce_list_entry", entry: target.entry },
          target,
        },
        command: {
          kind: "patch_commerce_list_entry",
          command: {
            target,
            expectedListRevision: Number(read.listRevision),
            attributeValues,
          },
        },
      }),
    );
    if (!result.ok || result.value.status !== "accepted")
      throw new Error(`Other writer refused: ${JSON.stringify(result)}`);
  }

  async requestFields(ids: readonly string[]) {
    const fields = new Map<
      string,
      ReturnType<typeof parseProductionRequestFields>
    >();
    for (const id of ids) {
      const { entry } = await this.readEntry("production_requests", id);
      fields.set(id, parseProductionRequestFields(entry.attributeValues));
    }
    return fields;
  }

  async send(
    suffix: string,
    body?: unknown,
    session = this.session,
    key = crypto.randomUUID(),
  ): Promise<Response> {
    const headers = commerceHeaders(session);
    headers.set("idempotency-key", key);
    return exports.default.fetch(
      `https://localhost/v1/control/organisations/${this.organisationId}/commerce${suffix}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
  }

  async read(suffix: string): Promise<unknown> {
    const response = await this.send(suffix);
    expect(response.status, await response.clone().text()).toBe(200);
    return response.json();
  }

  async write(
    suffix: string,
    body: unknown,
    key = crypto.randomUUID(),
  ): Promise<unknown> {
    const response = await this.send(suffix, body, this.session, key);
    expect(response.status, await response.clone().text()).toBe(200);
    return response.json();
  }
}

/** One person's socket on the location's plan, with a local replica. */
export class PlanRoomClient {
  readonly doc = ProductionPlanDoc.create();
  readonly failures: string[] = [];
  /** The agents that each presence frame showed, in order. */
  readonly agentFrames: (readonly CollaborationAgentActivity[])[] = [];
  private readonly receive = this.message.bind(this);

  constructor(readonly socket: WebSocket) {
    socket.addEventListener("message", this.receive);
  }

  async sync(): Promise<Readonly<{ access: string; generation: number }>> {
    const vector = this.doc.stateVector();
    if (!vector.ok) throw new Error(vector.error.code);
    const response = this.next((message) => message.kind === "sync_response");
    this.socket.send(
      encodePlanClientMessage({
        kind: "sync_request",
        stateVector: vector.value,
      }),
    );
    const synced = await response;
    if (synced.kind !== "sync_response") throw new Error("No sync response");
    return { access: synced.access, generation: synced.generation };
  }

  set(requestId: string, quantity: string): ProductionPlanUpdate {
    const update = this.doc.setQuantity(requestId, quantity);
    if (!update.ok) throw new Error(update.error.code);
    return update.value;
  }

  async submit(updateId: string, update: ProductionPlanUpdate): Promise<void> {
    const accepted = this.next(
      (message) =>
        message.kind === "update_accepted" && message.updateId === updateId,
    );
    this.socket.send(
      encodePlanClientMessage({ kind: "submit_update", updateId, update }),
    );
    await accepted;
  }

  /** Sends a change that the room must refuse; returns the refusal. */
  async refused(
    updateId: string,
    update: ProductionPlanUpdate,
  ): Promise<string> {
    const failure = this.next((message) => message.kind === "failure");
    this.socket.send(
      encodePlanClientMessage({ kind: "submit_update", updateId, update }),
    );
    const message = await failure;
    if (message.kind !== "failure") throw new Error("No refusal");
    return message.code;
  }

  lines(): Record<string, string> {
    return Object.fromEntries(
      this.doc.read().lines.map((line) => [line.requestId, line.quantity]),
    );
  }

  async close(): Promise<void> {
    this.socket.removeEventListener("message", this.receive);
    await closeSocket(this.socket);
  }

  private message(event: MessageEvent): void {
    const parsed = parsePlanServerMessage(event.data);
    if (!parsed.ok)
      throw new Error(`Invalid plan frame: ${String(event.data)}`);
    const message = parsed.value;
    switch (message.kind) {
      case "sync_response":
        requireApplied(this.doc.apply(message.missingUpdate));
        return;
      case "update_broadcast":
        requireApplied(this.doc.apply(message.update));
        return;
      case "failure":
        this.failures.push(message.code);
        return;
      case "presence_changed":
        this.agentFrames.push(message.agents);
        return;
      case "update_accepted":
        return;
    }
  }

  private next(
    accept: (message: PlanServerMessage) => boolean,
  ): Promise<PlanServerMessage> {
    return new Promise((resolve, reject) => {
      const onMessage = (event: MessageEvent): void => {
        const parsed = parsePlanServerMessage(event.data);
        if (!parsed.ok || !accept(parsed.value)) return;
        this.socket.removeEventListener("message", onMessage);
        resolve(parsed.value);
      };
      this.socket.addEventListener("message", onMessage);
      this.socket.addEventListener(
        "close",
        () => reject(new Error("The plan socket closed")),
        { once: true },
      );
    });
  }
}

function requireApplied(result: ReturnType<ProductionPlanDoc["apply"]>): void {
  if (!result.ok) throw new Error(result.error.code);
}

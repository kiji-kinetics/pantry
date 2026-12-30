import {
  sendTraced,
  type TraceLinkEnv,
} from "@kiji-kinetics/kernel/observability";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { createCommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import {
  commerceCanonicalResourceId,
  commerceProviderResourceId,
} from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import {
  executeStockOperation,
  readStockMutation,
} from "@kiji-kinetics/area-kitchen-contract/server/stock-action-execution";
import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
  CommerceMerchantCatalogV1,
  CommerceMutationErrorV1,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { scaledQuantityAmount } from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { BakeKitchenPorts, CounterStockWrite } from "./commands";
import { pieceCount } from "./counter-memory";
import { refuseBake } from "./rules";

/**
 * The counter stock of the Bakes page, read from the engine and changed
 * through it. A hand bake raises the count, a run's check raises it, and
 * Close the day takes the leftovers away as waste (Plan 106). Each change
 * goes through the same commerce command as the Stock page's count, under
 * the member who asked.
 */

/** A finished good that Commerce counts in pieces: what a level may name. */
type CountedProduct = Readonly<{
  inventoryItemId: string;
  name: string;
  /** The pieces at the item's first position, or null when none is counted. */
  counterPieces: number | null;
}>;

type CounterPosition = Readonly<{ locationId: string; pieces: number }>;

/** The counter stock of the shop as the engine has it now. */
export type CounterStockRead = Readonly<{
  products: readonly CountedProduct[];
  /** The first position of an item (Pantry's id) that is counted in pieces. */
  positionOf(inventoryItemId: string): CounterPosition | null;
}>;

/** The bindings that a read of the engine catalog needs. */
export type CounterStockReadEnv = Parameters<typeof createCommerceClient>[0];

/** The most products that the Bakes page lists. */
const COUNTED_PRODUCTS_LIMIT = 200;

/**
 * Reads the counter stock of the shop from the engine catalog. Null when the
 * shop has no commerce connection or Commerce does not answer.
 */
export async function readCounterStock(
  env: CounterStockReadEnv,
  scope: OrganisationExecutionScope,
): Promise<CounterStockRead | null> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!binding.ok) return null;
  const admin = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: scope.organisationId,
  });
  if (admin === null) return null;
  const catalog = await admin.readMerchantCatalog(binding.value.merchantId);
  return catalog.ok
    ? counterStockOf(binding.value.merchantId, catalog.value)
    : null;
}

function counterStockOf(
  merchantId: string,
  catalog: CommerceMerchantCatalogV1,
): CounterStockRead {
  const canonical = commerceCanonicalResourceId.bind(null, merchantId);
  const positions = catalog.resources.inventoryPositions
    .map((position) => ({
      id: canonical(position.id),
      inventoryItemId: canonical(position.inventoryItemId),
      locationId: canonical(position.locationId),
      pieces: pieceCount(position.balance.available),
    }))
    .toSorted((left, right) => left.id.localeCompare(right.id));
  const positionOf = (inventoryItemId: string): CounterPosition | null => {
    for (const position of positions)
      if (position.inventoryItemId === inventoryItemId && position.pieces !== null)
        return { locationId: position.locationId, pieces: position.pieces };
    return null;
  };
  const products = catalog.resources.inventoryItems
    .filter(
      (item) =>
        item.lifecycle === "active" &&
        item.category === "finished_good" &&
        item.baseUnit === "each",
    )
    .map((item) => ({ id: canonical(item.id), name: item.name }))
    .toSorted((left, right) => left.id.localeCompare(right.id))
    .slice(0, COUNTED_PRODUCTS_LIMIT)
    .map((item) => {
      const first = positions.find(
        (position) => position.inventoryItemId === item.id,
      );
      return {
        inventoryItemId: item.id,
        name: item.name,
        counterPieces: first?.pieces ?? null,
      };
    });
  return { products, positionOf };
}

type CounterStockResult = Awaited<
  ReturnType<BakeKitchenPorts["changeCounterStock"]>
>;

/** Another change of the shop came first; the stock change runs again. */
const STOCK_ATTEMPTS = 4;

// Each refusal that a person reads on the Bakes page has its Japanese in
// `BAKE_TEXTS` (Plan 101).
const bakeText = BAKE_TEXTS.text;

const NO_ANSWER = bakeText(
  "Commerce did not answer, so Pantry does not know yet if the stock changed. Try again: it counts one time.",
);

/** One command of a change: the whole position, or one lot of it. */
type CounterPart = Readonly<{
  lotId: string | null;
  pieces: number;
  key: string;
}>;

type CounterCommerce = Readonly<{
  admin: CommerceAdminClient;
  plane: CommerceEntityPlaneClient;
  organisationId: OrganisationId;
  merchantId: string;
  /** Null when the Portal's id names no item of this merchant. */
  itemId: string | null;
  locationId: string | null;
}>;

/**
 * One change of a counter position, up or down. Commerce keeps a receipt for
 * each key. The key is read before each attempt, so a change whose answer was
 * lost is found and never made a second time. A product that Commerce tracks
 * in lots loses its pieces from the lots that expire first, one command for
 * each lot, each with its own key.
 */
export async function changeCounterStock(
  env: Env,
  scope: OrganisationExecutionScope,
  change: CounterStockWrite,
): Promise<CounterStockResult> {
  const { product } = change;
  const unknown = (message: string) =>
    refuseBake("bake_stock_unavailable", message);
  const organisationId = scope.organisationId;
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId,
  });
  if (!binding.ok)
    return unknown(
      bakeText("The shop has no commerce connection for its stock."),
    );
  const caller = {
    kind: "organisation",
    organisationId,
    actor: change.changedBy,
  } as const;
  const admin = createCommerceClient(env, undefined, caller);
  const plane = createCommerceEntityPlaneClient(env, undefined, caller);
  if (admin === null || plane === null)
    return unknown(bakeText("Commerce is not configured."));
  const merchantId = binding.value.merchantId;
  // The product names the Portal's ids; Commerce names its own.
  const commerce: CounterCommerce = {
    admin,
    plane,
    organisationId,
    merchantId,
    itemId: commerceProviderResourceId(merchantId, product.inventoryItemId),
    locationId:
      product.stockLocationId === null
        ? null
        : commerceProviderResourceId(merchantId, product.stockLocationId),
  };
  const snapshot = await admin.readStockSnapshot(merchantId);
  if (!snapshot.ok) return unknown(NO_ANSWER);
  const parts = counterParts(snapshot.value, commerce, change);
  if (parts === null)
    return refuseBake("bake_stock_refused", shortageWords(product.productName));
  let receiptId: string | null = null;
  for (const part of parts) {
    const done = await changeCounterPart(commerce, change, part);
    if (!done.ok) return done;
    receiptId = done.value.receiptId;
  }
  if (receiptId === null)
    return refuseBake(
      "bake_stock_refused",
      bakeText("{product} has no counter stock position.", {
        product: product.productName,
      }),
    );
  await sendOutboxReconcile(
    env,
    organisationId,
    binding.value.integrationAccountId,
  );
  return { ok: true, value: { receiptId } };
}

/**
 * The commands of one change. A rise, and a product with no lots, is one
 * command on the position. A fall of a product in lots takes the lots that
 * expire first; null when its lots hold fewer pieces than the fall.
 */
function counterParts(
  snapshot: CommerceStockSnapshot,
  commerce: CounterCommerce,
  change: CounterStockWrite,
): readonly CounterPart[] | null {
  const whole = [{ lotId: null, pieces: change.pieces, key: change.key }];
  const position = positionOf(snapshot, commerce);
  const item = snapshot.commerce.resources.inventoryItems.find(
    (candidate) => candidate.id === commerce.itemId,
  );
  if (
    position === undefined ||
    item?.tracking.kind !== "lot_tracked" ||
    change.pieces >= 0
  )
    return whole;
  const lots = snapshot.lots
    .filter(
      (lot) =>
        lot.inventoryItemId === position.inventoryItemId &&
        lot.locationId === position.locationId &&
        lot.lifecycle.state === "available" &&
        scaledQuantityAmount(lot.remainingQuantity) > 0,
    )
    .toSorted(
      (left, right) =>
        expiryOf(left) - expiryOf(right) ||
        left.occurredAt.localeCompare(right.occurredAt),
    );
  const parts: CounterPart[] = [];
  let left = -change.pieces;
  for (const lot of lots) {
    if (left === 0) break;
    const pieces = Math.min(left, scaledQuantityAmount(lot.remainingQuantity));
    parts.push({
      lotId: lot.id,
      pieces: -pieces,
      key: `${change.key}_${lot.id}`,
    });
    left -= pieces;
  }
  return left === 0 ? parts : null;
}

function expiryOf(lot: CommerceStockSnapshot["lots"][number]): number {
  return lot.expiry.kind === "expires"
    ? Date.parse(lot.expiry.expiresAt)
    : Number.MAX_SAFE_INTEGER;
}

function positionOf(
  snapshot: CommerceStockSnapshot,
  commerce: CounterCommerce,
) {
  return snapshot.commerce.resources.inventoryPositions.find(
    (candidate) =>
      candidate.inventoryItemId === commerce.itemId &&
      (commerce.locationId === null ||
        candidate.locationId === commerce.locationId),
  );
}

/** One command of a change, read again and retried when another came first. */
async function changeCounterPart(
  commerce: CounterCommerce,
  change: CounterStockWrite,
  part: CounterPart,
): Promise<CounterStockResult> {
  const { admin, plane, organisationId, merchantId } = commerce;
  const { product } = change;
  const unknown = (message: string) =>
    refuseBake("bake_stock_unavailable", message);
  for (let attempt = 0; attempt < STOCK_ATTEMPTS; attempt += 1) {
    const known = await readStockMutation({
      admin,
      merchantId,
      idempotencyKey: part.key,
    });
    if (known.kind === "indeterminate") return unknown(NO_ANSWER);
    const snapshot = await admin.readStockSnapshot(merchantId);
    if (!snapshot.ok) return unknown(NO_ANSWER);
    if (known.kind === "settled") {
      const made = piecesOfKey(snapshot.value, part.key);
      return made === null || made === part.pieces
        ? { ok: true, value: { receiptId: known.receipt.receiptId } }
        : refuseBake(
            "bake_stock_refused",
            bakeText(
              "An earlier request already changed the counter stock of {product} by {pieces} pieces. Give that number. Nothing more changed.",
              { product: product.productName, pieces: made },
            ),
          );
    }
    const position = positionOf(snapshot.value, commerce);
    if (position === undefined)
      return refuseBake(
        "bake_stock_refused",
        bakeText("{product} has no counter stock position.", {
          product: product.productName,
        }),
      );
    const lot =
      part.lotId === null
        ? null
        : snapshot.value.lots.find((candidate) => candidate.id === part.lotId);
    if (lot === undefined)
      return refuseBake(
        "bake_stock_refused",
        refusalWords(product.productName, undefined),
      );
    const executed = await executeStockOperation({
      admin,
      plane,
      organisationId,
      merchantId,
      actor: change.changedBy,
      idempotencyKey: part.key,
      nonce: part.key,
      action: {
        kind: "stock_operation",
        reason: change.reason,
        operation: {
          kind: "count_stock",
          inventoryPositionId: position.id,
          expectedPositionRevision: position.revision,
          itemName: product.productName,
          locationName: position.locationId,
          onHandAtProposal: null,
          target:
            lot === null
              ? { kind: "aggregate" }
              : {
                  kind: "lot",
                  lotId: lot.id,
                  lotRevision: lot.revision,
                  lotCode: lot.lotCode,
                },
          change: {
            kind: "adjustment",
            direction: part.pieces > 0 ? "increase" : "decrease",
            quantity: {
              amount: Math.abs(part.pieces),
              scale: 0,
              unit: "each",
            },
            reason: change.movement ?? "correction",
          },
        },
      },
      now: Date.now(),
    });
    switch (executed.kind) {
      case "settled":
        return { ok: true, value: { receiptId: executed.receipt.receiptId } };
      case "indeterminate":
        return unknown(NO_ANSWER);
      case "absent":
        if (!cameLater(executed.refusal))
          return refuseBake(
            "bake_stock_refused",
            refusalWords(product.productName, executed.refusal),
          );
    }
  }
  return unknown(
    bakeText(
      "The shop's stock changes too fast now. The change was not made. Try again.",
    ),
  );
}

/** The pieces that the change of a key moved, or null when none is listed. */
/**
 * True when the stock holds a change of this key, so a second run of the
 * same call has nothing to do. A fall in lots has one movement for each lot,
 * each with the key as its start. Null: Commerce gave no answer.
 */
export async function counterChangeMade(
  env: CounterStockReadEnv,
  scope: OrganisationExecutionScope,
  key: string,
): Promise<boolean | null> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!binding.ok) return null;
  const admin = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: scope.organisationId,
  });
  if (admin === null) return null;
  const snapshot = await admin.readStockSnapshot(binding.value.merchantId);
  return snapshot.ok
    ? snapshot.value.movements.some(
        ({ idempotencyKey }) =>
          idempotencyKey === key || idempotencyKey.startsWith(`${key}_`),
      )
    : null;
}

function piecesOfKey(
  snapshot: CommerceStockSnapshot,
  key: string,
): number | null {
  const movement = snapshot.movements.find(
    (candidate) => candidate.idempotencyKey === key,
  );
  if (movement === undefined) return null;
  const { kind, quantity } = movement.change;
  const pieces = scaledQuantityAmount(quantity);
  return kind === "increase" ? pieces : -pieces;
}

/** A refusal that another change caused, or that this key's own receipt did. */
function cameLater(refusal: CommerceMutationErrorV1 | undefined): boolean {
  return (
    refusal?.code === "stale_merchant_revision" ||
    refusal?.code === "stale_resource_revision" ||
    refusal?.code === "idempotency_conflict"
  );
}

function shortageWords(productName: string): string {
  return bakeText(
    "Commerce refused the stock change: some of these {product} pieces are sold.",
    { product: productName },
  );
}

function refusalWords(
  productName: string,
  refusal: CommerceMutationErrorV1 | undefined,
): string {
  if (
    refusal?.code === "inventory_count_shortage" ||
    (refusal?.code === "resource_relationship_invalid" &&
      refusal.field === "change.quantity.amount")
  )
    return shortageWords(productName);
  return refusal === undefined
    ? bakeText("Commerce refused the stock change of {product}.", {
        product: productName,
      })
    : bakeText("Commerce refused the stock change of {product} ({code}).", {
        product: productName,
        code: refusal.code,
      });
}

/** Asks for the read of the change, so that the Bakes page shows it soon. */
async function sendOutboxReconcile(
  env: Pick<Env, "EVENT_Q"> & TraceLinkEnv,
  organisationId: OrganisationId,
  integrationAccountId: IntegrationAccountId,
): Promise<void> {
  try {
    await sendTraced(
      env,
      env.EVENT_Q,
      createCommerceOutboxReconcileQueueMessage({
        requestId: newRequestId(),
        receivedAt: Date.now(),
        organisationId,
        integrationAccountId,
      }),
      { contentType: "json" },
    );
  } catch {
    // The scheduled reconciliation reads the change later.
  }
}

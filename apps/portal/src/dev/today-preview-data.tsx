import {
  ProductPhotosIndexProvider,
  type ProductPhotoIndex,
} from "@purin-labs/ui/product-photos";
import React from "react";
import {
  HomePage,
  TodayBakes,
  TodayOrders,
  TodayStock,
} from "@purin-labs/surface-portal/ui/page-code";

/*
 * Today with example data, for the Today preview and the frame preview.
 * Scenarios:
 *   quiet   nothing to bake, order or pack, and no problem
 *   late    two bakes, two ingredients and two orders wait, a refund waits
 *           for a review, two payments failed, and the commerce source is late
 *   shadow  as late, and the kitchen is in shadow mode
 *   hand    as late, in a shop with no robots: a person bakes each product
 * The fetch answers each read of Today, and the one write: a started bake.
 */
type TodayScenario = "quiet" | "late" | "shadow" | "hand";

const state: { scenario: TodayScenario } = { scenario: "quiet" };

/** The scenario of the address: `?scenario=late`, or quiet. */
export function todayScenario(search: string): TodayScenario {
  const value = new URLSearchParams(search).get("scenario");
  return value === "late" || value === "shadow" || value === "hand"
    ? value
    : "quiet";
}

/**
 * Answers the reads of Today with the example data; each other read answers
 * "not in preview". A write needs the cookie of a session, and the preview
 * has no sign-in, so this sets one.
 */
export function installTodayPreviewFetch(chosen: TodayScenario): void {
  state.scenario = chosen;
  document.cookie = `pantry_csrf=preview; path=${window.location.pathname}; SameSite=Strict`;
  window.fetch = previewFetch;
}

const OBSERVED_AT = "2026-11-23T03:00:00.000Z";

function homeResponse(): unknown {
  return {
    ok: true,
    schemaVersion: "pantry.home.v1",
    generatedAt: Date.parse(OBSERVED_AT),
    home: {
      workspace: {
        organisationId: "organisation_preview",
        name: "Cafe operations",
        lifecycle: "active",
        environment: "development",
      },
      attention:
        state.scenario !== "quiet"
          ? [
              {
                kind: "governed_action",
                urgency: "high",
                status: "awaiting_review",
                title: "Refund for order #1042",
                reason: "The refund is above the automatic limit.",
                resource: { kind: "customer_order", label: "Order #1042" },
                observedAt: OBSERVED_AT,
                assignee: { kind: "unassigned" },
                nextAction: {
                  kind: "review_operations",
                  label: "Review",
                  destination: { kind: "orders" },
                },
              },
            ]
          : [],
      today: [],
      blockers: [],
      permissions: {
        role: "owner",
        canApproveCommerceActions: true,
        canConfigureIntegrations: true,
        canManageWorkspace: true,
      },
      availableActions: [],
      sourceObservations: [
        {
          kind: "commerce",
          status: state.scenario !== "quiet" ? "delayed" : "current",
          observedAt: OBSERVED_AT,
        },
        { kind: "governed_work", status: "current", observedAt: null },
        {
          kind: "workspace_readiness",
          status: "current",
          observedAt: OBSERVED_AT,
        },
      ],
    },
  };
}

function graphAnswer(
  entities: readonly unknown[],
  aggregations: readonly unknown[],
): unknown {
  return {
    ok: true,
    result: {
      merchantRevision: 174,
      entities,
      relationships: [],
      listEntries: [],
      aggregations,
      nextCursor: null,
      provenance: [],
      freshness: [],
    },
  };
}

function count(value: string): unknown {
  return graphAnswer([], [{ kind: "count", value }]);
}

function orderAttribute(attributeId: string, value: unknown): unknown {
  return {
    attributeId,
    scope: { kind: "system", entityTypeId: "order", schemaRevision: 1 },
    definitionRevision: 1,
    sensitivity: "internal",
    value,
  };
}

function order(
  entityId: string,
  displayName: string,
  lifecycle: string,
  placedAt: string,
  totalYen: number,
): unknown {
  return {
    reference: { origin: "system", typeId: "order", entityId },
    revision: 3,
    displayName,
    attributes: [
      orderAttribute("placed_at", { kind: "timestamp", value: placedAt }),
      orderAttribute("total", {
        kind: "money",
        value: { amountMinor: totalYen, currency: "JPY" },
      }),
      orderAttribute("lifecycle", { kind: "status", value: lifecycle }),
    ],
    provenance: {
      organisationId: "organisation_preview",
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: "commerce_order",
      resourceId: entityId,
      revision: 4,
      occurredAt: placedAt,
      observedAt: OBSERVED_AT,
    },
    freshness: { state: "current", observedAt: OBSERVED_AT },
  };
}

/**
 * The open orders, newest first as the engine answers them. Read when the
 * page reads them, so the scenario is set.
 */
function openOrders(): readonly unknown[] {
  return state.scenario !== "quiet"
    ? [
        order(
          "ord_1051",
          "Order #1051",
          "fulfillment_pending",
          "2026-11-23T01:15:00.000Z",
          2520,
        ),
        order(
          "ord_1048",
          "Order #1048",
          "fulfillment_pending",
          "2026-11-22T23:40:00.000Z",
          5040,
        ),
      ]
    : [];
}

function supply(
  id: string,
  name: string,
  stock: Readonly<{
    available: string;
    reorderPoint: string;
    target: string;
    status: "out" | "low" | "healthy";
  }>,
): unknown {
  return {
    id,
    inventoryItemId: `item_${id}`,
    positionId: `position_${id}`,
    recipeCount: 1,
    locationId: "location_shop",
    name,
    location: "Shop",
    onHand: stock.available,
    allocated: "0",
    ...stock,
    kind: "supply",
    category: "ingredient",
    product: null,
    lots: [],
    movements: [],
    reservations: [],
  };
}

function inventoryResponse(): unknown {
  return {
    ok: true,
    rows: [
      supply("butter", "Fermented butter sheets (kg)", {
        available: state.scenario !== "quiet" ? "1" : "6",
        reorderPoint: "2",
        target: "5",
        status: state.scenario !== "quiet" ? "low" : "healthy",
      }),
      supply("almond", "Almond flour (kg)", {
        available: state.scenario !== "quiet" ? "0" : "8",
        reorderPoint: "3",
        target: "5",
        status: state.scenario !== "quiet" ? "out" : "healthy",
      }),
    ],
    untrackedProducts: [],
    archivedProducts: [],
  };
}

const BAKE_TIME = Date.parse(OBSERVED_AT);

function bakeLevel(
  inventoryItemId: string,
  productName: string,
  levelPieces: number,
  counterPieces: number,
): unknown {
  const byHand = state.scenario === "hand";
  return {
    inventoryItemId,
    productName,
    levelPieces,
    piecesPerGroup: 12,
    workflowId: byHand ? null : "financier-bake",
    kitchenLocation: byHand ? null : "Shop kitchen",
    revision: 1,
    setBy: "Shop owner",
    setAt: BAKE_TIME,
    counterPieces,
    toBakePieces: Math.ceil(Math.max(0, levelPieces - counterPieces) / 12) * 12,
    recipe: byHand
      ? null
      : { title: "Financier bake", revision: 3, bakeMinutes: 11 },
  };
}

function bakeProposal(
  suffix: string,
  inventoryItemId: string,
  productName: string,
  quantityPieces: number,
  stockAvailable: number,
  stockLevel: number,
): unknown {
  return {
    proposalId: `bake_${suffix.repeat(24)}`,
    inventoryItemId,
    productName,
    state: "open",
    origin: "stock",
    caseId: `case_${suffix}`,
    workflowId: "financier-bake",
    workflowRevision: 3,
    workflowDigest: "a".repeat(64),
    quantityPieces,
    mouldGroups: quantityPieces / 12,
    piecesPerGroup: 12,
    kitchenLocation: "Shop kitchen",
    oven: { deviceId: "device_oven_1", name: "Oven 1" },
    stockLocationId: "location_shop",
    stockAvailable,
    stockLevel,
    proposedBy: "Purin Pantry",
    proposedAt: BAKE_TIME,
    openedAt: BAKE_TIME,
    announcedAt: null,
    decision: null,
    endedAt: null,
    endReason: null,
  };
}

/** The approvals of the preview: a started bake leaves its row as "runs". */
const startedBakes = new Set<string>();

function bakesResponse(): unknown {
  const proposals =
    state.scenario === "late" || state.scenario === "shadow"
      ? [
          bakeProposal(
            "a",
            "item_brown_butter",
            "Brown butter financier",
            48,
            6,
            48,
          ),
          bakeProposal("b", "item_oolong", "Oolong financier", 24, 4, 24),
        ]
      : [];
  return {
    ok: true,
    readAt: BAKE_TIME,
    handRecords: [],
    levels: [
      bakeLevel(
        "item_brown_butter",
        "Brown butter financier",
        48,
        state.scenario !== "quiet" ? 6 : 50,
      ),
      bakeLevel(
        "item_oolong",
        "Oolong financier",
        24,
        state.scenario !== "quiet" ? 4 : 30,
      ),
      bakeLevel("item_pineapple", "Pineapple financier", 24, 30),
      bakeLevel(
        "item_sesame",
        "Sesame financier",
        24,
        state.scenario !== "quiet" ? 2 : 30,
      ),
    ],
    proposals: proposals.map((proposal) => {
      const record = proposal as { proposalId: string };
      return startedBakes.has(record.proposalId)
        ? { ...record, state: "approved" }
        : record;
    }),
    runs: [...startedBakes].map((proposalId) => ({
      runId: `run_${proposalId}`,
      proposalId,
      mode: state.scenario === "shadow" ? "shadow" : "approval",
      state: "running",
      problem: null,
      holdCode: null,
      startedAt: BAKE_TIME,
      endedAt: null,
      goodPieces: null,
    })),
    products: [],
    workflows: [],
    kitchenLocations: state.scenario === "hand" ? [] : ["Shop kitchen"],
    authority: [
      {
        kitchenLocation: "Shop kitchen",
        mode: state.scenario === "shadow" ? "shadow" : "approval",
        revision: 1,
        setBy: "Shop owner",
        setAt: BAKE_TIME,
      },
    ],
    access: { mayEditLevels: true, mayDecide: true },
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function requestBody(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<string> {
  if (typeof init?.body === "string") return init.body;
  return input instanceof Request ? await input.clone().text() : "";
}

async function previewFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url.endsWith("/home")) return json(homeResponse());
  if (url.endsWith("/bakes")) return json(bakesResponse());
  const decision = /\/bakes\/proposals\/([^/]+)\/decision$/.exec(url);
  if (decision !== null) {
    // Only an approval starts a bake; each other body changes nothing.
    const sent = await requestBody(input, init);
    if (sent.includes('"decision":"approve"'))
      startedBakes.add(decodeURIComponent(decision[1] ?? ""));
    return json({ ok: true });
  }
  if (url.endsWith("/commerce/inventory")) return json(inventoryResponse());
  if (url.endsWith("/commerce/graph")) {
    const body = await requestBody(input, init);
    // One query is the open orders; a list of queries is the problem counts.
    return body.includes('"queries"')
      ? json({
          results: [count(state.scenario !== "quiet" ? "2" : "0"), count("0")],
        })
      : json(graphAnswer(openOrders(), []));
  }
  return json({ ok: false, error: "not_in_preview" }, 404);
}

/** The pages that the rows of Today open. */
type TodayPage = "bakes" | "suppliers" | "products" | "orders";

/** The Today page with its three area blocks, as `pages.tsx` mounts it. */
export function TodayPreviewPage(props: {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  /** The address of a page of the workspace. */
  readonly pageHref: (page: TodayPage) => string;
}): React.ReactNode {
  const organisationId = "organisation_preview";
  const { pageHref } = props;
  return (
    <React.Suspense fallback={null}>
      <HomePage
        organisationId={organisationId}
        organisationHandle={props.organisationHandle}
        workspaceHandle={props.workspaceHandle}
        operationsOnPage={true}
        blocks={{
          bake: (
            <ProductPhotosIndexProvider value={PREVIEW_PHOTOS}>
              <TodayBakes
                organisationId={organisationId}
                bakesHref={pageHref("bakes")}
              />
            </ProductPhotosIndexProvider>
          ),
          order: (
            <TodayStock
              organisationId={organisationId}
              purchasingHref={pageHref("suppliers")}
              productsHref={pageHref("products")}
            />
          ),
          pack: (
            <TodayOrders
              organisationId={organisationId}
              ordersHref={pageHref("orders")}
              orderHref={(orderId) => `${pageHref("orders")}/${orderId}`}
            />
          ),
        }}
      />
    </React.Suspense>
  );
}

function previewPhoto(name: string): string {
  return new URL(
    `../../../storefront/public/products/patisserie/${name}-320.webp`,
    import.meta.url,
  ).href;
}

/** Shop photos for some of the preview's bakes; the others have none. */
const PREVIEW_PHOTOS: ProductPhotoIndex = {
  byProduct: new Map(),
  byInventoryItem: new Map([
    ["item_oolong", previewPhoto("financier_houjicha")],
    ["item_pineapple", previewPhoto("financier_maple")],
    ["item_financier", previewPhoto("financier_hazelnut")],
    ["item_canele", previewPhoto("pastry_pear")],
  ]),
};

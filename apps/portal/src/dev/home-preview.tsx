import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import "@purin-labs/surface-portal/ui/styles.css";
import { PageHeader } from "@purin-labs/ui/page-components";
import {
  HomePage,
  TodayBakes,
  TodayOrders,
  TodayStock,
} from "@purin-labs/surface-portal/ui/page-code";

/*
 * Today with example data. Scenarios:
 *   ?scenario=quiet    nothing to bake, order or pack, and no problem (the default)
 *   ?scenario=late     two bakes, two ingredients and two orders wait, a refund
 *                      waits for a review, two payments failed, and the
 *                      commerce source is late
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Home preview is development-only.");

const scenario =
  new URLSearchParams(window.location.search).get("scenario") === "late"
    ? "late"
    : "quiet";
const OBSERVED_AT = "2026-11-23T03:00:00.000Z";
// A write needs the cookie of a session; the preview has no sign-in.
document.cookie = `pantry_csrf=preview; path=${window.location.pathname}; SameSite=Strict`;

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
        scenario === "late"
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
          status: scenario === "late" ? "delayed" : "current",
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

const OPEN_ORDERS =
  scenario === "late"
    ? [
        order(
          "ord_1048",
          "Order #1048",
          "paid",
          "2026-11-22T23:40:00.000Z",
          5040,
        ),
        order(
          "ord_1051",
          "Order #1051",
          "paid",
          "2026-11-23T01:15:00.000Z",
          2520,
        ),
      ]
    : [];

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
        available: scenario === "late" ? "1" : "6",
        reorderPoint: "2",
        target: "5",
        status: scenario === "late" ? "low" : "healthy",
      }),
      supply("almond", "Almond flour (kg)", {
        available: scenario === "late" ? "0" : "8",
        reorderPoint: "3",
        target: "5",
        status: scenario === "late" ? "out" : "healthy",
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
  return {
    inventoryItemId,
    productName,
    levelPieces,
    piecesPerGroup: 12,
    workflowId: "financier-bake",
    kitchenLocation: "Shop kitchen",
    revision: 1,
    setBy: "Shop owner",
    setAt: BAKE_TIME,
    counterPieces,
    recipe: { title: "Financier bake", revision: 3 },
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
    scenario === "late"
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
    levels: [
      bakeLevel(
        "item_brown_butter",
        "Brown butter financier",
        48,
        scenario === "late" ? 6 : 50,
      ),
      bakeLevel(
        "item_oolong",
        "Oolong financier",
        24,
        scenario === "late" ? 4 : 30,
      ),
      bakeLevel("item_pineapple", "Pineapple financier", 24, 30),
    ],
    proposals: proposals.map((proposal) => {
      const record = proposal as { proposalId: string };
      return startedBakes.has(record.proposalId)
        ? { ...record, state: "approved" }
        : record;
    }),
    runs: [],
    products: [],
    workflows: [],
    kitchenLocations: ["Shop kitchen"],
    authority: [],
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

// The preview answers the reads of Today, and the one write: a started bake.
window.fetch = async function previewFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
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
      ? json({ results: [count(scenario === "late" ? "2" : "0"), count("0")] })
      : json(graphAnswer(OPEN_ORDERS, []));
  }
  return json({ ok: false, error: "not_in_preview" }, 404);
};

createRoot(root).render(
  <MemoryRouter>
    <div className="portal-shell portal-shell-workspace">
      <main className="portal-main">
        <div className="portal-main-inner">
          <PageHeader title="Today" description={null} />
          <React.Suspense fallback={null}>
            <HomePage
              organisationId="organisation_preview"
              organisationHandle="preview"
              workspaceHandle="cafe"
              operationsOnPage={true}
              blocks={{
                bake: (
                  <TodayBakes
                    organisationId="organisation_preview"
                    bakesHref="/portal/preview/cafe/bakes"
                  />
                ),
                order: (
                  <TodayStock
                    organisationId="organisation_preview"
                    purchasingHref="/portal/preview/cafe/purchasing"
                    productsHref="/portal/preview/cafe/products"
                  />
                ),
                pack: (
                  <TodayOrders
                    organisationId="organisation_preview"
                    ordersHref="/portal/preview/cafe/orders"
                    orderHref={(orderId) =>
                      `/portal/preview/cafe/orders/${orderId}`
                    }
                  />
                ),
              }}
            />
          </React.Suspense>
        </div>
      </main>
    </div>
  </MemoryRouter>,
);

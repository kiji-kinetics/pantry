import {
  openMemberEntityPlane,
  openMemberMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { needsReorder } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import { connectedStockOverview } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import {
  parseCommerceGraphQuery,
  REPLENISHMENT_QUEUE_LIST_ID,
} from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  needsMe,
  partOfNoMerchant,
  type NeedsMePart,
} from "@kiji-kinetics/operations/needs-me";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { listBakeProposals } from "../bakes/records";

/** The most purchase requests that one read looks at. */
const PURCHASES = 50;

/** The parts of the kitchen in "what needs me" (FND-12). */
export const kitchenNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "bake_proposal",
    role: "viewer",
    readers: "page_roles",
    outsideApps: "may_read",
    run: async ({ scope, member }) => {
      const proposals = await listBakeProposals(
        scope.database,
        scope.organisationId,
      );
      return needsMe(
        "bakes",
        roleMayOperate(member.role),
        proposals
          .filter(({ state }) => state === "open")
          .map(({ proposalId, productName, quantityPieces, proposedAt }) => ({
            id: proposalId,
            what: `Decide the bake of ${quantityPieces} × ${productName}`,
            since: proposedAt,
          })),
      );
    },
  },
  {
    id: "low_stock",
    role: "viewer",
    readers: "page_roles",
    outsideApps: "may_read",
    run: async (context) => {
      const merchant = await openMemberMerchant(context.env, readerOf(context));
      if (!merchant.ok) return partOfNoMerchant(merchant.error, "inventory");
      const { client, merchantId } = merchant.value;
      const stock = await client.readStockSnapshot(merchantId);
      if (!stock.ok || stock.value.commerce.merchantId !== merchantId)
        return { kind: "unavailable" };
      return needsMe(
        "inventory",
        roleMayOperate(context.member.role),
        connectedStockOverview(stock.value)
          .rows.filter(needsReorder)
          .map(
            ({ inventoryItemId, name, status, available, reorderPoint }) => ({
              id: inventoryItemId,
              what: `${name} is ${status}: ${available ?? "0"} left${reorderPoint === null ? "" : `, order at ${reorderPoint}`}`,
            }),
          ),
      );
    },
  },
  {
    id: "purchase_to_order",
    role: "viewer",
    readers: "page_roles",
    outsideApps: "may_read",
    run: async (context) => {
      const opened = await openMemberEntityPlane(
        context.env,
        readerOf(context),
      );
      if (!opened.ok) return partOfNoMerchant(opened.error, "suppliers");
      const { merchantId, plane } = opened.value;
      const published = await plane.publishedResourceMetadata({
        kind: "enumerate",
        organisationId: context.scope.organisationId,
        merchantId,
      });
      if (!published.ok || published.value.kind !== "enumerated")
        return { kind: "unavailable" };
      // The shop has no purchasing until an administrator turns it on.
      if (
        !published.value.lists.some(
          ({ listId }) => String(listId) === REPLENISHMENT_QUEUE_LIST_ID,
        )
      )
        return needsMe("suppliers", false, []);
      const page = await plane.query(
        merchantId,
        parseCommerceGraphQuery({
          kind: "commerce_list_page",
          listId: REPLENISHMENT_QUEUE_LIST_ID,
          filter: {
            kind: "attribute",
            filter: {
              operator: "equals",
              attributeId: "status",
              value: { kind: "status", value: "needs_review" },
            },
          },
          sorts: [],
          pagination: { limit: PURCHASES, cursor: null },
        }),
      );
      if (!page.ok) return { kind: "unavailable" };
      const names = new Map(
        page.value.entities.map(({ reference, displayName }) => [
          String(reference.entityId),
          displayName,
        ]),
      );
      return needsMe(
        "suppliers",
        roleMayOperate(context.member.role),
        page.value.listEntries.map(({ entryId, entityRef }) => ({
          id: String(entryId),
          what: `Order ${names.get(String(entityRef.entityId)) ?? "an item"} from its supplier`,
        })),
        page.value.nextCursor !== null,
      );
    },
  },
];

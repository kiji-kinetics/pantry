import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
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
import {
  listEntryDecimal,
  listEntryText,
} from "../purchasing/purchasing-lists";
import { amountWithUnit, isQuantityUnit } from "../quantity-text";
import { openShopLists } from "./shop-lists";

const PURCHASES = 50;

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
      const lists = await openShopLists(context);
      if (!lists.ok) return partOfNoMerchant(lists.error, "suppliers");
      const { merchantId, plane } = lists;
      if (!lists.published(REPLENISHMENT_QUEUE_LIST_ID))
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
      const { listEntries } = page.value;
      // The record of a purchase is its order rule, which has an id and no
      // name. The stock names the item that the person orders.
      const names = new Map<string, string>();
      if (listEntries.length > 0) {
        const merchant = await openMemberMerchant(
          context.env,
          readerOf(context),
        );
        const stock = merchant.ok
          ? await merchant.value.client.readStockSnapshot(merchantId)
          : null;
        if (stock?.ok !== true) return { kind: "unavailable" };
        for (const { id, name } of stock.value.commerce.resources
          .inventoryItems)
          names.set(String(id), name);
      }
      return needsMe(
        "suppliers",
        roleMayOperate(context.member.role),
        listEntries.map(({ entryId, attributeValues }) => {
          const item = names.get(
            listEntryText(attributeValues, "inventory_item_id") ?? "",
          );
          const amount = listEntryDecimal(attributeValues, "required_quantity");
          const unit = listEntryText(attributeValues, "quantity_unit");
          const quantity =
            amount === null || unit === null || !isQuantityUnit(unit)
              ? null
              : amountWithUnit(Number(amount), unit);
          return {
            id: String(entryId),
            what: `Order ${[quantity, item ?? "an item"].filter((part) => part !== null).join(" of ")} from its supplier`,
          };
        }),
        page.value.nextCursor !== null,
      );
    },
  },
];

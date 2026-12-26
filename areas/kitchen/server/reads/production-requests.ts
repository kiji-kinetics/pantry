import { openMemberEntityPlane } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  parseCommerceGraphQuery,
  parseProductionRequestFields,
} from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";

const LIST = "production_requests";
const REQUESTS = 60;
const STATUSES = ["requested", "accepted", "scheduled"] as const;

/** The production requests of the shop, as the Production requests page lists them. */
export const productionRequestsRead = defineRead({
  id: "production_requests.read",
  title: { en: "Production requests", ja: "製造依頼" },
  description:
    "Read the production requests of the shop: what the kitchen is asked to make, how much, by when, and how far each one is. status requested waits for the kitchen, accepted is taken by the kitchen, scheduled has its place in the day. The nearest neededBy comes first. requestId is what production_request_advance takes. quantity is in the unit of the item. production false means that an owner or admin has not turned production requests on. recipe_read gives the name of a recipeId.",
  words: {
    en: "production requests, what must the kitchen make, what is the kitchen asked to bake, open production, accepted requests, scheduled production, make more, production queue",
    ja: "製造依頼、キッチンへの依頼、何を作る必要がありますか、製造の予定、受付済みの依頼、製造キュー、追加で作る",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { status: oneOf(["all", ...STATUSES]) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "production_requests", id: null }),
  view: Type.Object({
    /** False: nobody turned production requests on. */
    production: Type.Boolean(),
    ...boundedList(
      "requests",
      Type.Object({
        requestId: RECORD_ID,
        inventoryItemId: RECORD_ID,
        item: orNull(writtenText("member", 160)),
        locationId: RECORD_ID,
        recipeId: RECORD_ID,
        status: oneOf(STATUSES),
        quantity: Type.Number(),
        unit: writtenText("member", 40),
        neededBy: ISO_TIME,
      }),
      REQUESTS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const opened = await openMemberEntityPlane(context.env, readerOf(context));
    if (!opened.ok) return { kind: "unavailable" };
    const { merchantId, plane } = opened.value;
    const published = await plane.publishedResourceMetadata({
      kind: "enumerate",
      organisationId: context.scope.organisationId,
      merchantId,
    });
    if (!published.ok || published.value.kind !== "enumerated")
      return { kind: "unavailable" };
    if (!published.value.lists.some(({ listId }) => String(listId) === LIST))
      return {
        kind: "found",
        view: { production: false, requests: [], more: false },
      };
    const page = await plane.query(
      merchantId,
      parseCommerceGraphQuery({
        kind: "commerce_list_page",
        listId: LIST,
        filter:
          input.status === "all"
            ? { kind: "all" }
            : {
                kind: "attribute",
                filter: {
                  operator: "equals",
                  attributeId: "status",
                  value: { kind: "status", value: input.status },
                },
              },
        sorts: [
          {
            field: { kind: "attribute", attributeId: "needed_by" },
            direction: "ascending",
          },
        ],
        pagination: { limit: REQUESTS, cursor: null },
      }),
    );
    if (!page.ok) return { kind: "unavailable" };
    const names = new Map(
      page.value.entities.map(({ reference, displayName }) => [
        String(reference.entityId),
        displayName,
      ]),
    );
    return {
      kind: "found",
      view: {
        production: true,
        requests: page.value.listEntries.map(
          ({ entryId, entityRef, attributeValues }) => {
            const fields = parseProductionRequestFields(attributeValues);
            const inventoryItemId = String(entityRef.entityId);
            return {
              requestId: String(entryId),
              inventoryItemId,
              item: names.get(inventoryItemId) ?? null,
              locationId: fields.locationId,
              recipeId: fields.recipeId,
              status: fields.status,
              quantity: fields.quantity.amount / 10 ** fields.quantity.scale,
              unit: fields.quantity.unit,
              neededBy: isoTime(Date.parse(fields.neededBy)),
            };
          },
        ),
        more: page.value.nextCursor !== null,
      },
    };
  },
});

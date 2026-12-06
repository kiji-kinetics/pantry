import { signalShopScreens } from "../../menu-screen-signal";
import {
  readCafeSoldOutMenu,
  setSoldOutMark,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeMerchantRead,
  resolveMerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { organisationMutation } from "@kiji-kinetics/control/worker/organisation-mutation";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { isIanaTimezone } from "@kiji-kinetics/control-api";
import {
  SELL_OUT_ASK_ID,
  readSellOutAsksToday,
  recordSellOutAsk,
  type SellOutAskRequest,
} from "@kiji-kinetics/area-cafe-contract/server/sell-outs";
import type { Variant } from "@kiji-kinetics/type-utils";

/**
 * "Sold out today" (Plan 40B phase 3). Staff mark a menu item that has no stock
 * count from the order queue page. Commerce ends the mark at the shop's next
 * midnight and refuses the item at checkout; the shop's screens show it now.
 */
export type SoldOutControlRoute =
  | Readonly<{ kind: "soldOutItems"; organisationIdRaw: string }>
  | Readonly<{
      kind: "soldOutItem";
      organisationIdRaw: string;
      variantIdRaw: string;
    }>
  | Readonly<{
      kind: "sellOutAsks";
      organisationIdRaw: string;
      variantIdRaw: string;
      /** Set for the withdrawal of one ask. */
      askId: string | null;
    }>;

export function matchSoldOutControlRoute(
  pathname: string,
): SoldOutControlRoute | null {
  const asks =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/sold-out\/([^/]+)\/asks(?:\/(ask_[A-Za-z0-9_-]{8,64})\/withdraw)?$/u.exec(
      pathname,
    );
  if (asks !== null)
    return {
      kind: "sellOutAsks",
      organisationIdRaw: asks[1] ?? "",
      variantIdRaw: decodeURIComponent(asks[2] ?? ""),
      askId: asks[3] ?? null,
    };
  const items =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/sold-out$/u.exec(
      pathname,
    );
  if (items !== null)
    return { kind: "soldOutItems", organisationIdRaw: items[1] ?? "" };
  const item =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/sold-out\/([^/]+)$/u.exec(
      pathname,
    );
  return item === null
    ? null
    : {
        kind: "soldOutItem",
        organisationIdRaw: item[1] ?? "",
        variantIdRaw: decodeURIComponent(item[2] ?? ""),
      };
}

export function handleSoldOutControlRoute(
  request: Request,
  env: Env,
  route: SoldOutControlRoute,
): Promise<Response> {
  switch (route.kind) {
    case "soldOutItems":
      return readSoldOutItems(request, env, route.organisationIdRaw);
    case "soldOutItem":
      return markItem(request, env, route);
    case "sellOutAsks":
      return request.method === "GET" && route.askId === null
        ? readAsks(request, env, route)
        : recordAsk(request, env, route);
  }
}

/**
 * Plan 106: the customers who asked today for one product that is off sale,
 * for the Register's sold-out key.
 */
async function readAsks(
  request: Request,
  env: Env,
  route: Variant<SoldOutControlRoute, "sellOutAsks">,
): Promise<Response> {
  const timeZone = new URL(request.url).searchParams.get("timeZone");
  if (!isIanaTimezone(timeZone))
    return controlError("sell_out_ask_invalid", 422);
  const read = await authorizeMerchantRead(
    request,
    env,
    route.organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const asks = await readSellOutAsksToday(
    read.context,
    route.variantIdRaw,
    timeZone,
    Date.now(),
  );
  return asks === "unavailable"
    ? controlError("commerce_unavailable", 503)
    : controlJson({ ok: true, asksToday: asks });
}

/**
 * Plan 106: one tap on "Customer asked" records one ask; Undo takes it back.
 * The engine refuses an ask for a product on sale. The answer gives the asks
 * of today, so the key shows the new count.
 */
async function recordAsk(
  request: Request,
  env: Env,
  route: Variant<SoldOutControlRoute, "sellOutAsks">,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const withdrawnId = route.askId;
  return organisationMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    role: "operator",
    open: resolveMerchantControlContext,
    operation: withdrawnId === null ? "sell_out.ask" : "sell_out.ask_withdraw",
    invalid: "sell_out_ask_invalid",
    parse: ({
      askId,
      timeZone,
    }): Readonly<{ timeZone: string; ask: SellOutAskRequest }> | null => {
      if (!isIanaTimezone(timeZone)) return null;
      if (withdrawnId !== null)
        return { timeZone, ask: { kind: "withdrawn", askId: withdrawnId } };
      return typeof askId === "string" && SELL_OUT_ASK_ID.test(askId)
        ? {
            timeZone,
            ask: {
              kind: "asked",
              askId,
              variantId: route.variantIdRaw,
              source: "counter",
            },
          }
        : null;
    },
    change: async (context, { timeZone, ask }, idempotencyKey) => {
      const recorded = await recordSellOutAsk(context, ask, idempotencyKey);
      if (!recorded.ok)
        return {
          response: controlError(
            recorded.code,
            recorded.code === "commerce_unavailable"
              ? 503
              : recorded.code === "sell_out_ask_unknown"
                ? 404
                : 409,
          ),
        };
      const asks = await readSellOutAsksToday(
        context,
        route.variantIdRaw,
        timeZone,
        Date.now(),
      );
      return {
        body: { ok: true, asksToday: asks === "unavailable" ? null : asks },
      };
    },
  });
}

async function readSoldOutItems(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const { context } = read;
  const menu = await readCafeSoldOutMenu(context, env.COMMERCE_BASE_URL);
  if (menu === null) return controlError("commerce_unavailable", 503);
  return controlJson({ ok: true, items: menu.items });
}

async function markItem(
  request: Request,
  env: Env,
  route: Variant<SoldOutControlRoute, "soldOutItem">,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  return organisationMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    role: "operator",
    open: resolveMerchantControlContext,
    invalid: "sold_out_request_invalid",
    parse: ({ soldOut, timeZone }) =>
      soldOut === false
        ? { kind: "cleared" as const }
        : soldOut === true && typeof timeZone === "string"
          ? { kind: "today" as const, timeZone }
          : null,
    operation: (mark) =>
      mark.kind === "today" ? "sold_out.mark" : "sold_out.clear",
    change: async (context, mark, idempotencyKey) => {
      const marked = await setSoldOutMark(
        context,
        route.variantIdRaw,
        mark,
        idempotencyKey,
      );
      if (marked.ok)
        return { body: { ok: true, soldOut: mark.kind === "today" } };
      switch (marked.code) {
        case "commerce_unavailable":
          return { response: controlError(marked.code, 503) };
        case "sold_out_item_not_on_menu":
          return { response: controlError(marked.code, 404) };
        default:
          return { response: controlError(marked.code, 409) };
      }
    },
    // The shop's screens and the other pages show the mark now.
    after: (organisationId) =>
      signalShopScreens(env, organisationId, "sold_out"),
  });
}

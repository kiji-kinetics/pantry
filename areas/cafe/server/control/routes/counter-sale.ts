import {
  isCounterRegisterPaymentMethod,
  type CounterRegisterPaymentMethod,
} from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";

import {
  collectCounterSalePayment,
  loadCounterRegisterSnapshot,
  readCounterSaleView,
  recordCounterSaleHandoffResult,
  type CounterSaleHandoffResult,
} from "../../counter-register";
import { runCounterAfterSaleWithDrawer } from "../../counter-printing";
import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError, controlJson, type JsonRecord } from "@kiji-kinetics/control/worker/http";
import {
  beginMutation,
  beginRead,
  decode,
  failureResponse,
  finishMutation,
  match,
} from "./counter-sale-support";
import {
  handleCounterReceiptControlRoute,
  matchCounterReceiptControlRoute,
  type CounterReceiptControlRoute,
} from "./counter-receipt";

export type CounterSaleControlRoute =
  | Readonly<{ kind: "counterRegister"; organisationIdRaw: string }>
  | Readonly<{
      kind: "counterSale";
      organisationIdRaw: string;
      checkoutIdRaw: string;
    }>
  | Readonly<{
      kind: "counterSaleCollection";
      organisationIdRaw: string;
      checkoutIdRaw: string;
    }>
  | Readonly<{
      kind: "counterSaleHandoffResult";
      organisationIdRaw: string;
      checkoutIdRaw: string;
    }>
  | Readonly<{
      kind: "counterSalePickupReady" | "counterSaleHandover" | "counterSaleRefund";
      organisationIdRaw: string;
      checkoutIdRaw: string;
    }>
  | Readonly<{ kind: "counterReceipt"; receipt: CounterReceiptControlRoute }>;

export function matchCounterSaleControlRoute(
  pathname: string,
): CounterSaleControlRoute | null {
  const receipt = matchCounterReceiptControlRoute(pathname);
  if (receipt !== null) return { kind: "counterReceipt", receipt };
  const register = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/counter-register$/u,
  );
  if (register !== null) {
    return { kind: "counterRegister", organisationIdRaw: decode(register[0]) };
  }
  const afterSale = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/counter-sales\/([^/]+)\/(ready|handover|refund)$/u,
  );
  if (afterSale !== null) {
    return {
      kind: afterSaleKind(afterSale[2] ?? ""),
      organisationIdRaw: decode(afterSale[0]),
      checkoutIdRaw: decode(afterSale[1]),
    };
  }
  const subRoute = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/counter-sales\/([^/]+)\/(collection|handoff-result)$/u,
  );
  if (subRoute !== null) {
    return {
      kind:
        subRoute[2] === "collection"
          ? "counterSaleCollection"
          : "counterSaleHandoffResult",
      organisationIdRaw: decode(subRoute[0]),
      checkoutIdRaw: decode(subRoute[1]),
    };
  }
  const sale = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/counter-sales\/([^/]+)$/u,
  );
  if (sale !== null) {
    return {
      kind: "counterSale",
      organisationIdRaw: decode(sale[0]),
      checkoutIdRaw: decode(sale[1]),
    };
  }
  return null;
}

export function handleCounterSaleControlRoute(
  request: Request,
  env: Env,
  route: CounterSaleControlRoute,
): Promise<Response> {
  switch (route.kind) {
    case "counterRegister":
      return handleCounterRegisterRead(request, env, route.organisationIdRaw);
    case "counterSale":
      return handleCounterSaleRead(request, env, route);
    case "counterSaleCollection":
      return handleCounterSaleCollection(request, env, route);
    case "counterSaleHandoffResult":
      return handleCounterSaleHandoffResult(request, env, route);
    case "counterSalePickupReady":
    case "counterSaleHandover":
    case "counterSaleRefund":
      return handleCounterSaleAfterSale(request, env, route);
    case "counterReceipt":
      return handleCounterReceiptControlRoute(request, env, route.receipt);
  }
}

async function handleCounterRegisterRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const deps = await beginRead(request, env, organisationIdRaw, "operator");
  if (deps instanceof Response) return deps;
  const url = new URL(request.url);
  const locationId = url.searchParams.get("locationId");
  const loaded = await loadCounterRegisterSnapshot(deps, locationId);
  return loaded.ok
    ? controlJson({ ok: true, register: loaded.value })
    : failureResponse(loaded.failure);
}

async function handleCounterSaleRead(
  request: Request,
  env: Env,
  route: Variant<CounterSaleControlRoute, "counterSale">,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const deps = await beginRead(request, env, route.organisationIdRaw, "viewer");
  if (deps instanceof Response) return deps;
  const result = await readCounterSaleView(deps, route.checkoutIdRaw);
  return result.ok
    ? controlJson({ ok: true, counterSale: result.value })
    : failureResponse(result.failure);
}

async function handleCounterSaleCollection(
  request: Request,
  env: Env,
  route: Variant<CounterSaleControlRoute, "counterSaleCollection">,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const started = await beginMutation(
    request,
    env,
    route.organisationIdRaw,
    "counter_sale.collect",
    "operator",
  );
  if (started instanceof Response) return started;
  const parsed = parseCollectionRequest(started.body);
  if (parsed === null) return controlError("counter_sale_request_invalid", 422);
  const collected = await collectCounterSalePayment(started.deps, {
    checkoutId: route.checkoutIdRaw,
    ...parsed,
    idempotencyKey: started.boundary.idempotencyKey,
  });
  if (!collected.ok) return failureResponse(collected.failure);
  return finishMutation(request, started, { ok: true, collection: collected.value });
}

/**
 * The Register's callback page sends the Square Point of Sale app's answer
 * here (Plan 90 Phase 3B). Commerce reads the payment from Square before it
 * places the order, so the answer is only a hint.
 */
async function handleCounterSaleHandoffResult(
  request: Request,
  env: Env,
  route: Variant<CounterSaleControlRoute, "counterSaleHandoffResult">,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const started = await beginMutation(
    request,
    env,
    route.organisationIdRaw,
    "counter_sale.handoff_result",
    "operator",
  );
  if (started instanceof Response) return started;
  const result = parseHandoffResultRequest(started.body);
  if (result === null) return controlError("counter_sale_request_invalid", 422);
  const recorded = await recordCounterSaleHandoffResult(started.deps, {
    checkoutId: route.checkoutIdRaw,
    result,
  });
  if (!recorded.ok) return failureResponse(recorded.failure);
  return finishMutation(request, started, { ok: true, counterSale: recorded.value });
}

async function handleCounterSaleAfterSale(
  request: Request,
  env: Env,
  route: Variant<
    CounterSaleControlRoute,
    "counterSalePickupReady" | "counterSaleHandover" | "counterSaleRefund"
  >,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const action = afterSaleAction(route.kind);
  const started = await beginMutation(
    request,
    env,
    route.organisationIdRaw,
    `counter_sale.${action}`,
    "operator",
  );
  if (started instanceof Response) return started;
  const reason =
    typeof started.body.reason === "string" && started.body.reason.trim().length > 0
      ? started.body.reason.trim()
      : undefined;
  const mutated = await runCounterAfterSaleWithDrawer(started.deps, {
    checkoutId: route.checkoutIdRaw,
    action,
    idempotencyKey: started.boundary.idempotencyKey,
    reason,
  });
  if (!mutated.ok) return failureResponse(mutated.failure);
  return finishMutation(request, started, { ok: true, ...mutated.value });
}

function parseMoney(raw: unknown): Readonly<{ amountMinor: number; currency: string }> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const money = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(money.amountMinor) || Number(money.amountMinor) <= 0) return null;
  if (typeof money.currency !== "string" || !/^[A-Za-z]{3}$/u.test(money.currency)) return null;
  return { amountMinor: Number(money.amountMinor), currency: money.currency };
}

function parseCollectionRequest(body: JsonRecord): Readonly<{
  pantryLocationId: string;
  checkoutRevision: number;
  quoteDigest: string;
  amount: Readonly<{ amountMinor: number; currency: string }>;
  paymentMethod?: CounterRegisterPaymentMethod;
}> | null {
  const { pantryLocationId, checkoutRevision, quoteDigest, amount, paymentMethod } = body;
  if (typeof pantryLocationId !== "string" || pantryLocationId.length === 0) return null;
  if (!Number.isSafeInteger(checkoutRevision) || Number(checkoutRevision) <= 0) return null;
  if (typeof quoteDigest !== "string" || !/^quote_[a-f0-9]{64}$/u.test(quoteDigest)) return null;
  const parsedAmount = parseMoney(amount);
  if (parsedAmount === null) return null;
  if (paymentMethod !== undefined && !isCounterRegisterPaymentMethod(paymentMethod)) return null;
  return {
    pantryLocationId,
    checkoutRevision: Number(checkoutRevision),
    quoteDigest,
    amount: parsedAmount,
    ...(paymentMethod === undefined ? {} : { paymentMethod }),
  };
}

function parseHandoffResultRequest(
  body: JsonRecord,
): CounterSaleHandoffResult | null {
  const keys = Object.keys(body).sort().join(",");
  if (
    keys !==
    "clientTransactionId,errorCode,handoffReference,paymentAttemptId,status,transactionId"
  )
    return null;
  const text = (value: unknown): value is string =>
    typeof value === "string" && value.length > 0 && value.length <= 255;
  const nullableText = (value: unknown): value is string | null =>
    value === null || text(value);
  const { paymentAttemptId, handoffReference, status, transactionId, clientTransactionId, errorCode } = body;
  if (
    !text(paymentAttemptId) ||
    !text(handoffReference) ||
    (status !== "ok" && status !== "error") ||
    !nullableText(transactionId) ||
    !nullableText(clientTransactionId) ||
    !nullableText(errorCode)
  )
    return null;
  return { paymentAttemptId, handoffReference, status, transactionId, clientTransactionId, errorCode };
}

function afterSaleKind(
  value: string,
): "counterSalePickupReady" | "counterSaleHandover" | "counterSaleRefund" {
  switch (value) {
    case "ready":
      return "counterSalePickupReady";
    case "handover":
      return "counterSaleHandover";
    case "refund":
      return "counterSaleRefund";
    default:
      throw new Error("Invalid counter-sale after-sale route");
  }
}

function afterSaleAction(
  kind: "counterSalePickupReady" | "counterSaleHandover" | "counterSaleRefund",
): "ready" | "handover" | "refund" {
  switch (kind) {
    case "counterSalePickupReady":
      return "ready";
    case "counterSaleHandover":
      return "handover";
    case "counterSaleRefund":
      return "refund";
  }
}

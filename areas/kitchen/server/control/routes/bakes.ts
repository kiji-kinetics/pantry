import {
  parseBakeAuthorityInput,
  parseBakeDecisionInput,
  parseBakeRunActionInput,
  parseBakeStockLevelInput,
  parseHandBakeInput,
  parseBakePlanAcceptInput,
  parseBakePlanDismissInput,
  parseBakePlanPriceStepInput,
  parseShopDayCloseInput,
  isSellOutWindowDays,
  type BakeRunActionInput,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { KitchenOrganisationActor } from "../../actors/organisation-kitchen-rpc";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  BakeCommand,
  BakeCommandOutcome,
  HandBakeCommand,
} from "../../bakes/commands";
import { setBakeAuthority } from "../../bakes/authority";
import { handRecordView } from "../../bakes/hand-records";
import {
  readBakePlanForPage,
  saveBakeStockLevel,
} from "../../bakes/deadline-card";
import { changeCounterStock } from "../../bakes/counter-stock";
import { readSellOutBoard } from "../../bakes/sell-outs";
import {
  closeShopDayFromSheet,
  readShopDayView,
  type ShopDayErrorCode,
} from "../../bakes/shop-day";
import {
  acceptBakePlanStep,
  dismissBakePlanSuggestion,
  planStepId,
  recordBakePlanPriceStep,
  type BakePlanWriteError,
} from "../../bakes/plan-commands";
import { mayDecideBakes, type BakePerson } from "../../bakes/rules";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  admitControlMutation,
  recordSessionMutationReceipt,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { isIanaTimezone } from "@kiji-kinetics/control-api";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";

/**
 * The Bakes page of Kitchen (Plan 24 S1): the stock level of each fresh
 * product and the bake proposals. Every member reads them. An admin or the
 * owner sets a level. A decision goes to the Organisation Actor, which runs the
 * same check as a Slack click: a viewer is refused there, with the reason.
 * An admin or the owner also sets the authority of each kitchen location
 * (Plan 24 S5): shadow mode, the default, or approval mode. A person with the
 * operator role or a higher one records, corrects and undoes a hand bake,
 * and reads and closes the day of the shop with its cash count (Plan 110).
 */
export type BakeControlRoute = Readonly<{
  kind: "bakes";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "board" }>
    | Readonly<{ kind: "sell_outs" }>
    | Readonly<{ kind: "plan" }>
    | Readonly<{ kind: "plan_accept" }>
    | Readonly<{ kind: "plan_dismiss" }>
    | Readonly<{ kind: "plan_price_step" }>
    | Readonly<{ kind: "close_day" }>
    | Readonly<{ kind: "shop_day" }>
    | Readonly<{ kind: "shop_day_close" }>
    | Readonly<{ kind: "level" }>
    | Readonly<{ kind: "authority" }>
    | Readonly<{ kind: "decision"; proposalId: string }>
    | Readonly<{ kind: "run"; proposalId: string }>
    | Readonly<{ kind: "hand_record"; recordId: string }>;
}>;

const BAKES =
  /^\/v1\/control\/organisations\/([^/]+)\/bakes(?:\/(levels|authority|sell-outs|close-day|shop-day|shop-day\/close|plan|plan\/accept|plan\/dismiss|plan\/price-step)|\/proposals\/(bake_[a-f0-9]{24})\/(decision|run)|\/hand-records\/(hand_[a-f0-9]{24}))?$/u;

const PLAN_TARGETS = new Map<
  string,
  "plan" | "plan_accept" | "plan_dismiss" | "plan_price_step"
>([
  ["plan", "plan"],
  ["plan/accept", "plan_accept"],
  ["plan/dismiss", "plan_dismiss"],
  ["plan/price-step", "plan_price_step"],
]);

export function matchBakeControlRoute(
  pathname: string,
): BakeControlRoute | null {
  const match = BAKES.exec(pathname);
  if (match === null) return null;
  const organisationIdRaw = match[1] ?? "";
  if (match[2] === "levels")
    return { kind: "bakes", organisationIdRaw, target: { kind: "level" } };
  if (match[2] === "authority")
    return { kind: "bakes", organisationIdRaw, target: { kind: "authority" } };
  if (match[2] === "sell-outs")
    return { kind: "bakes", organisationIdRaw, target: { kind: "sell_outs" } };
  if (match[2] === "close-day")
    return { kind: "bakes", organisationIdRaw, target: { kind: "close_day" } };
  if (match[2] === "shop-day")
    return { kind: "bakes", organisationIdRaw, target: { kind: "shop_day" } };
  if (match[2] === "shop-day/close")
    return {
      kind: "bakes",
      organisationIdRaw,
      target: { kind: "shop_day_close" },
    };
  const plan = PLAN_TARGETS.get(match[2] ?? "");
  if (plan !== undefined)
    return { kind: "bakes", organisationIdRaw, target: { kind: plan } };
  if (match[3] !== undefined)
    return {
      kind: "bakes",
      organisationIdRaw,
      target: {
        kind: match[4] === "run" ? "run" : "decision",
        proposalId: match[3],
      },
    };
  if (match[5] !== undefined)
    return {
      kind: "bakes",
      organisationIdRaw,
      target: { kind: "hand_record", recordId: match[5] },
    };
  return { kind: "bakes", organisationIdRaw, target: { kind: "board" } };
}

export function handleBakeControlRoute(
  request: Request,
  env: Env,
  route: BakeControlRoute,
): Promise<Response> {
  switch (route.target.kind) {
    case "board":
      return viewerRead(request, env, route.organisationIdRaw, (authorized) =>
        readBoard(env, authorized),
      );
    case "sell_outs":
      return viewerRead(request, env, route.organisationIdRaw, (authorized) =>
        readSellOuts(request, env, authorized),
      );
    case "plan":
      return viewerRead(request, env, route.organisationIdRaw, (authorized) =>
        readPlan(request, env, authorized),
      );
    case "plan_accept":
      return acceptPlan(request, env, route.organisationIdRaw);
    case "plan_dismiss":
      return dismissPlan(request, env, route.organisationIdRaw);
    case "plan_price_step":
      return recordPriceStep(request, env, route.organisationIdRaw);
    case "close_day":
      return closeDay(request, env, route.organisationIdRaw);
    case "shop_day":
      return memberRead(
        request,
        env,
        route.organisationIdRaw,
        (authorized) => readShopDay(env, authorized),
        "operator",
      );
    case "shop_day_close":
      return closeShopDay(request, env, route.organisationIdRaw);
    case "level":
      return putLevel(request, env, route.organisationIdRaw);
    case "authority":
      return putAuthority(request, env, route.organisationIdRaw);
    case "decision":
      return decide(
        request,
        env,
        route.organisationIdRaw,
        route.target.proposalId,
      );
    case "run": {
      const { proposalId } = route.target;
      return request.method === "GET"
        ? viewerRead(request, env, route.organisationIdRaw, (authorized) =>
            readRun(env, authorized, proposalId),
          )
        : actOnRun(request, env, route.organisationIdRaw, proposalId);
    }
    case "hand_record":
      return actOnHandRecord(
        request,
        env,
        route.organisationIdRaw,
        route.target.recordId,
      );
  }
}

// Each refusal that the Bakes page shows has its Japanese in `BAKE_TEXTS`
// (Plan 101).
const bakeText = BAKE_TEXTS.text;

function refusal(code: string, message: string, status: number): Response {
  return controlJson({ ok: false, error: code, message }, status);
}

/** One read of the Bakes page: a GET by any member of the Organisation. */
function viewerRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  read: (authorized: AuthorizedOrganisationRequest) => Promise<Response>,
): Promise<Response> {
  return memberRead(request, env, organisationIdRaw, read, "viewer");
}

/** One read of the Bakes page: a GET by a member with `role` or a higher one. */
async function memberRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  read: (authorized: AuthorizedOrganisationRequest) => Promise<Response>,
  role: "viewer" | "operator",
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    role,
    false,
  );
  if (authorized.ok) return read(authorized);
  return role === "viewer"
    ? authorized.response
    : ((await viewerRefusal(request, env, organisationIdRaw)) ??
        authorized.response);
}

async function readBoard(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const organisation =
    await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env,
      organisationId: authorized.organisationId,
      now: Date.now(),
    });
  const board = await organisation.readBakeBoard({
    organisationId: authorized.organisationId,
  });
  if (!board.ok) return controlError("bakes_unavailable", 503);
  const role = authorized.membership.role;
  return controlJson({
    ...board.value,
    access: {
      mayEditLevels: roleMayConfigure(role),
      mayDecide: mayDecideBakes(role),
    },
  });
}

/**
 * Plan 106: the sell-outs of the last days, with the pieces lost after them
 * and the waste, in money when Costs & margins knows the product. Every
 * member reads it, as every member reads Costs & margins.
 */
async function readSellOuts(
  request: Request,
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const days = Number(query.get("days") ?? "7");
  const timeZone = query.get("timeZone");
  if (!isSellOutWindowDays(days) || !isIanaTimezone(timeZone))
    return controlError("sell_outs_query_invalid", 422);
  const board = await readSellOutBoard({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    timeZone,
    days,
    now: Date.now(),
  });
  if (board.ok) return controlJson(board.value);
  return board.error === "commerce_unavailable"
    ? controlError(board.error, 503)
    : controlError(board.error, 409);
}

/**
 * Plan 106 phase 2: the bake plan of tomorrow, with a suggested level or
 * price for each product and the result of each accepted step. Every member
 * reads it, as every member reads the sell-outs.
 */
async function readPlan(
  request: Request,
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const timeZone = new URL(request.url).searchParams.get("timeZone");
  if (!isIanaTimezone(timeZone))
    return controlError("bake_plan_query_invalid", 422);
  const plan = await readBakePlanForPage({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    timeZone,
    now: Date.now(),
  });
  if (plan.ok) return controlJson(plan.value);
  return plan.error === "commerce_unavailable"
    ? controlError(plan.error, 503)
    : controlError(plan.error, 409);
}

function planRefusal(error: BakePlanWriteError): BakeWriteOutcome {
  return {
    ok: false,
    code: error.code,
    message: error.message,
    status:
      error.code === "bake_plan_stale"
        ? 409
        : error.code === "bake_level_missing"
          ? 404
          : 422,
  };
}

/** An admin or the owner accepts a suggested level, as they set a level. */
function acceptPlan(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "admin",
    path: "plan/accept",
    parse: (value) => {
      const parsed = parseBakePlanAcceptInput(value);
      return parsed.ok ? parsed.value : null;
    },
    invalid: "bake_plan_invalid",
    operation: () => "kitchen.bake_plan.accept",
    write: async (authorized, input, idempotencyKey) => {
      const accepted = await acceptBakePlanStep({
        scope: authorized.executionScope,
        request: input,
        stepId: planStepId(idempotencyKey),
        acceptedBy: authorized.authenticated.session.userId,
        now: Date.now(),
      });
      return accepted.ok
        ? { ok: true, body: { steps: accepted.value } }
        : planRefusal(accepted.error);
    },
  });
}

function dismissPlan(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "admin",
    path: "plan/dismiss",
    parse: (value) => {
      const parsed = parseBakePlanDismissInput(value);
      return parsed.ok ? parsed.value : null;
    },
    invalid: "bake_plan_invalid",
    operation: () => "kitchen.bake_plan.dismiss",
    write: async (authorized, input) => {
      const dismissed = await dismissBakePlanSuggestion({
        scope: authorized.executionScope,
        request: input,
        dismissedBy: authorized.authenticated.session.userId,
        now: Date.now(),
      });
      return dismissed.ok
        ? { ok: true, body: { until: dismissed.value.until } }
        : planRefusal(dismissed.error);
    },
  });
}

/**
 * D12: after the page opened the Commerce price action, the step keeps its
 * receipt for the paid-off line. The price changes only when an owner or an
 * admin approves that action.
 */
function recordPriceStep(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "admin",
    path: "plan/price-step",
    parse: (value) => {
      const parsed = parseBakePlanPriceStepInput(value);
      return parsed.ok ? parsed.value : null;
    },
    invalid: "bake_plan_invalid",
    operation: () => "kitchen.bake_plan.price_step",
    write: async (authorized, input, idempotencyKey) => {
      const recorded = await recordBakePlanPriceStep({
        scope: authorized.executionScope,
        request: input,
        stepId: planStepId(idempotencyKey),
        acceptedBy: authorized.authenticated.session.userId,
        now: Date.now(),
      });
      return recorded.ok
        ? { ok: true, body: { step: recorded.value } }
        : planRefusal(recorded.error);
    },
  });
}

/**
 * Plan 106: Close the day. An operator or a higher role discards the pieces
 * left on the counter; the engine records them as waste, as "Adjust stock"
 * does. The body names the pieces that the person saw, so a sale in between
 * refuses the discard and nothing changes.
 */
function closeDay(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "operator",
    path: "close-day",
    parse: parseCloseDayInput,
    invalid: "close_day_invalid",
    operation: () => "kitchen.close_day.discard",
    write: async (authorized, input, idempotencyKey) => {
      const organisation =
        await requireActiveOrganisationActor<KitchenOrganisationActor>({
          env,
          organisationId: authorized.organisationId,
          now: Date.now(),
        });
      const board = await organisation.readBakeBoard({
        organisationId: authorized.organisationId,
      });
      if (!board.ok)
        return {
          ok: false,
          code: "bakes_unavailable",
          message: bakeText("Bakes are not available now. Try again."),
          status: 503,
        };
      const product = board.value.products.find(
        (candidate) => candidate.inventoryItemId === input.inventoryItemId,
      );
      if (product === undefined || product.counterPieces !== input.pieces)
        return {
          ok: false,
          code: "close_day_changed",
          message: bakeText(
            "The counter stock changed since you looked. Nothing was discarded. Look again.",
          ),
          status: 409,
        };
      const discarded = await changeCounterStock(
        env,
        authorized.executionScope,
        {
          // The counted item has one position in the shop.
          product: {
            inventoryItemId: product.inventoryItemId,
            productName: product.name,
            stockLocationId: null,
          },
          pieces: -input.pieces,
          key: `close_day_${idempotencyKey}`,
          reason: `Close the day: ${input.pieces} pieces of ${product.name} left on the counter.`,
          changedBy: authorized.authenticated.session.userId,
          movement: "waste",
        },
      );
      return discarded.ok
        ? {
            ok: true,
            body: {
              inventoryItemId: input.inventoryItemId,
              discarded: input.pieces,
            },
          }
        : {
            ok: false,
            code: discarded.error.code,
            message: discarded.error.message,
            status: discarded.error.code === "bake_stock_refused" ? 409 : 503,
          };
    },
  });
}

/**
 * Plan 110 phase 2: the day of the shop on the Close the day sheet, with the
 * cash that the drawer should hold. An operator or a higher role reads it,
 * as they close it.
 */
async function readShopDay(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const view = await readShopDayView({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
  });
  return view.ok
    ? controlJson(view.value)
    : refusal(
        view.error.code,
        view.error.message,
        shopDayStatus(view.error.code),
      );
}

/**
 * Plan 110 phase 2: the cash step of Close the day closes the shop day with
 * the counted cash, the cash paid from the drawer and the next float. The
 * answer is the closed day.
 */
function closeShopDay(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "operator",
    path: "shop-day/close",
    parse: parseShopDayCloseInput,
    invalid: "shop_day_close_invalid",
    operation: () => "kitchen.shop_day.close",
    write: async (authorized, input, idempotencyKey) => {
      const closed = await closeShopDayFromSheet(
        {
          env,
          scope: authorized.executionScope,
          actor: authorized.authenticated.session.userId,
        },
        input,
        `shop_day_${idempotencyKey}`,
      );
      return closed.ok
        ? { ok: true, body: closed.value, plain: true }
        : {
            ok: false,
            code: closed.error.code,
            message: closed.error.message,
            status: shopDayStatus(closed.error.code),
          };
    },
  });
}

function shopDayStatus(code: ShopDayErrorCode): number {
  return code === "commerce_unavailable" ? 503 : 409;
}

function parseCloseDayInput(
  value: Record<string, unknown>,
): Readonly<{ inventoryItemId: string; pieces: number }> | null {
  const { inventoryItemId, pieces } = value;
  return typeof inventoryItemId === "string" &&
    inventoryItemId.length > 0 &&
    inventoryItemId.length <= 255 &&
    typeof pieces === "number" &&
    Number.isInteger(pieces) &&
    pieces >= 1 &&
    pieces <= 10_000
    ? { inventoryItemId, pieces }
    : null;
}

type Authorized = Extract<
  Awaited<ReturnType<typeof authorizeOrganisationRequest>>,
  { ok: true }
>;

type BakeWriteOutcome =
  | Readonly<{
      ok: true;
      body: Readonly<Record<string, unknown>>;
      /** The body is the whole answer, with no `ok`: a view that the page parses strictly. */
      plain?: true;
    }>
  | Readonly<{ ok: false; code: string; message: string; status: number }>;

/**
 * The access check refuses each write of a viewer as a record that does not
 * exist. A viewer reads this page, so the page gives them the reason.
 */
async function viewerRefusal(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response | null> {
  const reader = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  return reader.ok && reader.membership.role === "viewer"
    ? refusal(
        "bake_role_insufficient",
        bakeText(
          "A viewer reads the bakes and cannot record, decide or change one. Ask an operator or an admin.",
        ),
        403,
      )
    : null;
}

/**
 * One person's write on the Bakes page: it checks the role, parses the body,
 * admits the mutation, writes and keeps its receipt. An admin or the owner
 * sets a stock level or the authority of a kitchen location (Plan 24 S5);
 * every other write is a bake command that the Organisation Actor checks, as
 * it checks a Slack click or the agent's request.
 */
async function bakeWrite<Input>(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  route: Readonly<{
    method: "PUT" | "POST";
    role: "admin" | "operator" | "viewer";
    path: string;
    parse: (value: Record<string, unknown>) => Input | null;
    invalid: string;
    operation: (input: Input) => string;
    write: (
      authorized: Authorized,
      input: Input,
      idempotencyKey: string,
    ) => Promise<BakeWriteOutcome>;
  }>,
): Promise<Response> {
  if (request.method !== route.method)
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    route.role,
    true,
  );
  if (!authorized.ok)
    return (
      (await viewerRefusal(request, env, organisationIdRaw)) ??
      authorized.response
    );
  const body = await readJsonRecord(request);
  const input = body.ok ? route.parse(body.value) : null;
  if (!body.ok || input === null) return controlError(route.invalid, 422);
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/bakes/${route.path}`,
    operation: route.operation(input),
  });
  if (admitted instanceof Response) return admitted;
  const written = await route.write(
    authorized,
    input,
    admitted.boundary.idempotencyKey,
  );
  if (!written.ok)
    return refusal(written.code, written.message, written.status);
  const responseBody =
    written.plain === true ? written.body : { ok: true, ...written.body };
  await recordSessionMutationReceipt(
    authorized,
    admitted,
    { status: 200, body: responseBody },
    Date.now(),
  );
  return controlJson(responseBody);
}

function putLevel(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "PUT",
    role: "admin",
    path: "levels",
    parse: parseBakeStockLevelInput,
    invalid: "bake_level_invalid",
    operation: () => "kitchen.bake_level.set",
    write: async (authorized, input) => {
      const set = await saveBakeStockLevel(
        env,
        authorized.executionScope.database,
        authorized.organisationId,
        input,
        authorized.authenticated.session.userId,
        Date.now(),
      );
      return set.ok
        ? { ok: true, body: { level: set.value.level } }
        : {
            ok: false,
            code: set.error.code,
            message: set.error.message,
            status: set.error.code === "bake_level_stale" ? 409 : 422,
          };
    },
  });
}

/** Plan 24 S5: an admin sets a kitchen location's shadow or approval mode. */
function putAuthority(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "PUT",
    role: "admin",
    path: "authority",
    parse: parseBakeAuthorityInput,
    invalid: "bake_authority_invalid",
    operation: (input) => `kitchen.bake_authority.${input.mode}`,
    write: async (authorized, input) => {
      const set = await setBakeAuthority(
        authorized.executionScope.database,
        authorized.organisationId,
        input,
        authorized.authenticated.session.userId,
        Date.now(),
      );
      return set.ok
        ? { ok: true, body: { authority: set.value.authority } }
        : {
            ok: false,
            code: set.error.code,
            message: set.error.message,
            status: 409,
          };
    },
  });
}

/** One person's bake command from the Portal, run by the Organisation Actor. */
function runPortalBakeCommand<Input>(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  route: Readonly<{
    path: string;
    parse: (value: Record<string, unknown>) => Input | null;
    invalid: string;
    operation: (input: Input) => string;
    command: (input: Input, requester: BakePerson) => BakeCommand;
    answer: (outcome: BakeCommandOutcome) => Record<string, unknown>;
  }>,
): Promise<Response> {
  return bakeWrite(request, env, organisationIdRaw, {
    method: "POST",
    role: "viewer",
    path: route.path,
    parse: route.parse,
    invalid: route.invalid,
    operation: route.operation,
    write: async (authorized, input) => {
      const organisation =
        await requireActiveOrganisationActor<KitchenOrganisationActor>({
          env,
          organisationId: authorized.organisationId,
          now: Date.now(),
        });
      const done = await organisation.runBakeCommand({
        organisationId: authorized.organisationId,
        command: route.command(input, {
          userId: authorized.authenticated.session.userId,
          role: authorized.membership.role,
        }),
      });
      if (done.ok) return { ok: true, body: route.answer(done.value) };
      const error = done.error;
      if (!("message" in error))
        return {
          ok: false,
          code: error.code,
          message: bakeText("Bakes are not available now. Try again."),
          status: 503,
        };
      return {
        ok: false,
        code: error.code,
        message: error.message,
        status:
          error.code === "bake_role_insufficient"
            ? 403
            : error.code === "bake_proposal_missing" ||
                error.code === "bake_run_missing" ||
                error.code === "bake_hand_record_missing"
              ? 404
              : 409,
      };
    },
  });
}

function decide(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  proposalId: string,
): Promise<Response> {
  return runPortalBakeCommand(request, env, organisationIdRaw, {
    path: `proposals/${proposalId}/decision`,
    parse: parseBakeDecisionInput,
    invalid: "bake_decision_invalid",
    operation: (input) => `kitchen.bake_proposal.${input.decision}`,
    command: (input, requester) => ({
      kind: "decide",
      proposalId,
      decision: input.decision,
      reason: input.decision === "reject" ? input.reason : null,
      decider: { ...requester, via: "portal" },
    }),
    answer: (outcome) => ({
      changed: outcome.kind !== "unchanged",
      proposal: "proposal" in outcome ? outcome.proposal : null,
    }),
  });
}

/**
 * Plan 24 S4: the one read of a proposal's bake run. The canvas, the
 * timeline and the positions of the run drawer all show this object.
 */
async function readRun(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  proposalId: string,
): Promise<Response> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now: Date.now(),
  });
  const run = await organisation.readBakeRun({
    organisationId: authorized.organisationId,
    proposalId,
  });
  if (!run.ok) return controlError("bakes_unavailable", 503);
  if (run.value === null) return controlError("bake_run_missing", 404);
  return controlJson({
    ok: true,
    run: run.value,
    access: { mayOperate: mayDecideBakes(authorized.membership.role) },
  });
}

function runCommand(
  proposalId: string,
  input: BakeRunActionInput,
  requester: BakePerson,
): BakeCommand {
  switch (input.action) {
    case "start":
      return { kind: "start_run", proposalId, requester };
    case "check":
      return {
        kind: "check_run",
        proposalId,
        goodPieces: input.goodPieces,
        checker: requester,
      };
    case "settle":
      return {
        kind: "run_action",
        proposalId,
        action: {
          kind: "settle",
          decision: input.decision,
          seen: input.seen ?? null,
        },
        requester: { ...requester, via: "person" },
      };
    default:
      return {
        kind: "run_action",
        proposalId,
        action: { kind: input.action },
        requester: { ...requester, via: "person" },
      };
  }
}

/**
 * A person's start, pause, resume, stop, settle or check of a run. The
 * Organisation Actor runs the same check for the agent's pause request.
 */
function actOnRun(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  proposalId: string,
): Promise<Response> {
  return runPortalBakeCommand(request, env, organisationIdRaw, {
    path: `proposals/${proposalId}/run`,
    parse: parseBakeRunActionInput,
    invalid: "bake_run_action_invalid",
    operation: (input) => `kitchen.bake_run.${input.action}`,
    command: (input, requester) => runCommand(proposalId, input, requester),
    answer: (outcome) =>
      outcome.kind === "run_checked"
        ? { receiptId: outcome.receiptId, goodPieces: outcome.goodPieces }
        : {},
  });
}

function handCommand(
  recordId: string,
  input: HandBakeInput,
  person: BakePerson,
): HandBakeCommand {
  switch (input.action) {
    case "record":
      return {
        kind: "hand_record",
        recordId,
        inventoryItemId: input.inventoryItemId,
        productName: null,
        plannedPieces: input.plannedPieces,
        goodPieces: input.goodPieces,
        person,
      };
    case "correct":
      return {
        kind: "hand_correct",
        recordId,
        revision: input.revision,
        goodPieces: input.goodPieces,
        person,
      };
    case "undo":
      return { kind: "hand_undo", recordId, revision: input.revision, person };
  }
}

/** A person's record, correction or undo of a bake that they made by hand. */
function actOnHandRecord(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  recordId: string,
): Promise<Response> {
  return runPortalBakeCommand(request, env, organisationIdRaw, {
    path: `hand-records/${recordId}`,
    parse: parseHandBakeInput,
    invalid: "bake_hand_record_invalid",
    operation: (input) => `kitchen.bake_hand_record.${input.action}`,
    command: (input, person) => handCommand(recordId, input, person),
    answer: (outcome) =>
      outcome.kind === "hand_bake"
        ? { changed: outcome.changed, record: handRecordView(outcome.record) }
        : {},
  });
}

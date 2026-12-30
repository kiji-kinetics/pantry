import type { Env } from "@kiji-kinetics/kernel/env";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  authorizeOrganisationJsonPost,
  authorizeOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { TerminalPairingRequest } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  readCounterPairing,
  startCounterPairing,
  type CounterTerminalRefusal,
} from "../../counter-terminal-changes";
import {
  readCounterTerminals,
  readTerminalConfiguration,
} from "../../counter-terminals";

/**
 * The reads of Counters & payments, and the start of a pairing. Each other
 * change of a counter terminal is an operation (FND-12, CAFE-01). The start
 * of a pairing stays here: its answer holds the code that a person types on
 * the Square Terminal, and the answer of an operation goes into a record.
 */
export type TerminalOperationsControlRoute =
  | Readonly<{ kind: "terminalOperations"; organisationIdRaw: string }>
  | Readonly<{ kind: "terminalPairings"; organisationIdRaw: string }>
  | Readonly<{
      kind: "terminalPairing";
      organisationIdRaw: string;
      deviceCodeIdRaw: string;
    }>;

export function matchTerminalOperationsControlRoute(
  pathname: string,
): TerminalOperationsControlRoute | null {
  const pairings = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/terminal-operations\/pairings$/u,
  );
  if (pairings !== null) {
    return {
      kind: "terminalPairings",
      organisationIdRaw: decode(pairings[0]),
    };
  }
  const pairing = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/terminal-operations\/pairings\/([^/]+)$/u,
  );
  if (pairing !== null) {
    return {
      kind: "terminalPairing",
      organisationIdRaw: decode(pairing[0]),
      deviceCodeIdRaw: decode(pairing[1]),
    };
  }
  const operations = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/terminal-operations$/u,
  );
  return operations === null
    ? null
    : { kind: "terminalOperations", organisationIdRaw: decode(operations[0]) };
}

export function handleTerminalOperationsControlRoute(
  request: Request,
  env: Env,
  route: TerminalOperationsControlRoute,
): Promise<Response> {
  switch (route.kind) {
    case "terminalOperations":
      return handleTerminalOperationsRead(
        request,
        env,
        route.organisationIdRaw,
      );
    case "terminalPairings":
      return handleTerminalPairingStart(request, env, route.organisationIdRaw);
    case "terminalPairing":
      return handleTerminalPairingRead(request, env, route);
  }
}

async function handleTerminalOperationsRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const operations = await readCounterTerminals(
    env,
    authorized.executionScope,
    Date.now(),
  );
  const configuration = await readTerminalConfiguration(
    env,
    authorized.executionScope,
  );
  return configuration.kind === "unavailable"
    ? controlError("commerce_unavailable", 503)
    : controlJson({ ok: true, terminalOperations: operations, configuration });
}

async function handleTerminalPairingStart(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const post = await authorizeOrganisationJsonPost(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
    "terminal_pairing_invalid",
  );
  if (!post.ok) return post.response;
  const { authorized } = post;
  const selection = parseTerminalPairingRequest(post.body);
  if (selection === null) return controlError("terminal_pairing_invalid", 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: post.body,
    boundary: "unversioned",
    user: "before_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/terminal-operations/pairings`,
    operation: "terminal.pairing.start",
  });
  if (admitted instanceof Response) return admitted;
  const started = await startCounterPairing(
    { env, scope: authorized.executionScope, now: Date.now() },
    selection,
    admitted.boundary.idempotencyKey,
  );
  if (!started.ok) return refusalResponse(started.error.code);
  const responseBody = { ok: true, pairing: started.value };
  const recorded = await recordCommerceMutationReceipt({
    authorized,
    identity: admitted.user,
    scope: admitted.scope,
    boundary: admitted.boundary,
    request,
    responseBody,
    now: Date.now(),
  });
  return recorded.ok
    ? controlJson(responseBody)
    : controlError(recorded.error.code, 409);
}

async function handleTerminalPairingRead(
  request: Request,
  env: Env,
  route: Variant<TerminalOperationsControlRoute, "terminalPairing">,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const read = await readCounterPairing(
    { env, scope: authorized.executionScope, now: Date.now() },
    {
      deviceCodeId: route.deviceCodeIdRaw,
      integrationAccountId:
        new URL(request.url).searchParams.get("integrationAccountId") ?? "",
    },
  );
  return read.ok
    ? controlJson({ ok: true, pairing: read.value })
    : refusalResponse(read.error.code);
}

const REFUSAL_STATUS: Readonly<Record<CounterTerminalRefusal, number>> = {
  commerce_unavailable: 503,
  commerce_system_missing: 409,
  development_organisation_required: 409,
  production_organisation_required: 409,
  terminal_configuration_invalid: 422,
  terminal_pairing_invalid: 422,
  terminal_pairing_open: 409,
  terminal_pairing_expired: 409,
  integration_account_not_found: 404,
  square_unavailable: 503,
  square_request_refused: 502,
  terminal_assignment_corrupt: 409,
  terminal_assignment_conflict: 409,
  terminal_collection_unresolved: 409,
  terminal_collection_unverifiable: 503,
};

function refusalResponse(code: CounterTerminalRefusal): Response {
  return controlError(code, REFUSAL_STATUS[code]);
}

function parseTerminalPairingRequest(
  body: Readonly<Record<string, unknown>>,
): TerminalPairingRequest | null {
  const keys = Object.keys(body).sort().join(",");
  return keys ===
    "deviceName,integrationAccountId,pantryLocationId,providerLocationId" &&
    nonEmpty(body.pantryLocationId) &&
    nonEmpty(body.integrationAccountId) &&
    nonEmpty(body.providerLocationId) &&
    nonEmpty(body.deviceName) &&
    body.deviceName.length <= 128
    ? {
        pantryLocationId: body.pantryLocationId,
        integrationAccountId: body.integrationAccountId,
        providerLocationId: body.providerLocationId,
        deviceName: body.deviceName,
      }
    : null;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function match(pathname: string, pattern: RegExp): readonly string[] | null {
  const captures = pattern.exec(pathname);
  return captures === null ? null : captures.slice(1);
}

function decode(value: string | undefined): string {
  if (value === undefined)
    throw new Error("Terminal operations route capture is missing");
  return decodeURIComponent(value);
}

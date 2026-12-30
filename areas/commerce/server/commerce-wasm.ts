import type {
  SupplierPayoutExecutionPlan,
  SupplierPayoutState,
  SupplierPayable,
  CommerceCursor,
  CommerceCursorPayload,
  CommerceEntityPlaneCommand,
  CommerceGraphQuery,
  CommerceQueryPlanOutcome,
} from "@kiji-kinetics/commerce-contracts";
import { parseCommerceCursorValue } from "@kiji-kinetics/commerce-client";
import {
  decodeCommerceCursor as decodeCommerceCursorTypescript,
  parseCommerceCursorPayload,
} from "@kiji-kinetics/commerce-contracts/cursor-payload";
import { validateCommerceEntityPlaneCommandAuthority } from "@kiji-kinetics/commerce-contracts/entity-plane-command-authority";
import { parseCommerceEntityPlaneCommand } from "@kiji-kinetics/commerce-contracts/entity-plane-commands";
import { parseCommerceGraphQuery } from "@kiji-kinetics/commerce-contracts/graph-query";
import { encodeCommerceCursor as encodeCommerceCursorTypescript } from "@kiji-kinetics/commerce-contracts/query-encoders";
import { planCommerceGraphQuery as planCommerceGraphQueryTypescript } from "@kiji-kinetics/commerce-contracts/query-planner";
import type { ContractDecodeResult } from "@kiji-kinetics/contract-schema";
import type { CommerceBoundaryResponse } from "@kiji-kinetics/commerce-contracts/commerce-boundary";
import {
  applySupplierPayableCommand as applySupplierPayableCommandTypescript,
  reconcileSupplierPayout as reconcileSupplierPayoutTypescript,
  validateSupplierPayoutObservation as validateSupplierPayoutObservationTypescript,
  validateSupplierPayoutPlan as validateSupplierPayoutPlanTypescript,
} from "@kiji-kinetics/commerce-contracts/supplier-payouts";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";
import { assertNever, isRecord } from "@kiji-kinetics/std";

export type CommerceWasmError =
  | { readonly code: "commerce_wasm_input_invalid" }
  | { readonly code: "commerce_wasm_response_invalid" }
  | {
      readonly code: "commerce_wasm_rejected";
      readonly reason: string;
    };

export function assertCommerceGraphQueryWithLexicon(
  value: unknown,
): asserts value is CommerceGraphQuery {
  decideLexiconValue(parseCommerceGraphQuery, value, "CommerceGraphQuery");
}

export function assertCommerceEntityPlaneCommandWithLexicon(
  value: unknown,
): asserts value is CommerceEntityPlaneCommand {
  decideLexiconValue(
    parseCommerceEntityPlaneCommand,
    value,
    "CommerceEntityPlaneCommand",
  );
}

export function assertCommerceEntityPlaneCommandAuthorityWithLexicon(
  value: unknown,
): void {
  decideLexiconValue(
    validateCommerceEntityPlaneCommandAuthority,
    value,
    "CommerceEntityPlaneCommandAuthority",
  );
}

export function planCommerceGraphQuery(
  input: unknown,
): Result<CommerceQueryPlanOutcome, CommerceWasmError> {
  const request = encodeJson(input);
  if (!request.ok) return request;
  const planned = planCommerceGraphQueryTypescript(request.value);
  if (!planned.ok) return plannerFailure(typescriptRefusal(planned));
  return { ok: true, value: planned.value };
}

export function encodeCommerceCursor(
  input: unknown,
): Result<CommerceCursor, CommerceWasmError> {
  const payload = encodeJson(input);
  if (!payload.ok) return payload;
  const encoded = typescriptCursor(payload.value);
  if (!encoded.ok) return typescriptRefusal(encoded);
  return { ok: true, value: parseCommerceCursorValue(encoded.value) };
}

export function decodeCommerceCursor(
  input: unknown,
): Result<CommerceCursorPayload, CommerceWasmError> {
  const cursor = encodeJson(input);
  if (!cursor.ok) return cursor;
  const decoded = typescriptDecodedCursor(cursor.value);
  if (!decoded.ok) return typescriptRefusal(decoded);
  return { ok: true, value: decoded.value as CommerceCursorPayload };
}

function plannerFailure(result: {
  readonly ok: false;
  readonly error: CommerceWasmError;
}): Result<never, CommerceWasmError> {
  return result.error.code === "commerce_wasm_rejected" &&
    result.error.reason.startsWith("invalid_request")
    ? { ok: false, error: { code: "commerce_wasm_input_invalid" } }
    : result;
}

export function applySupplierPayableCommandWithLexicon(
  input: Readonly<{
    payable: unknown;
    command: unknown;
  }>,
): Result<SupplierPayable, CommerceWasmError> {
  const encoded = encodeJson({
    payable: input.payable,
    command: input.command,
  });
  if (!encoded.ok) {
    return { ok: false, error: { code: "commerce_wasm_input_invalid" } };
  }
  const response = decideCommerceResponse(
    applySupplierPayableCommandTypescript,
    encoded.value,
  );
  if (!response.ok) return response;
  return isSupplierPayableResponse(response.value)
    ? { ok: true, value: response.value }
    : { ok: false, error: { code: "commerce_wasm_response_invalid" } };
}

function isSupplierPayableResponse(value: unknown): value is SupplierPayable {
  return isRecord(value) && isRecord(value.allocation);
}

type SupplierPayoutPlanValidation = Readonly<{
  economicsDigest: string;
  matchesApproval: boolean;
}>;

export function validateSupplierPayoutPlanWithLexicon(
  plan: unknown,
): Result<SupplierPayoutPlanValidation, CommerceWasmError> {
  const encoded = encodeJson(plan);
  if (!encoded.ok) {
    return { ok: false, error: { code: "commerce_wasm_input_invalid" } };
  }
  const response = decideCommerceResponse(
    validateSupplierPayoutPlanTypescript,
    encoded.value,
  );
  if (!response.ok) return response;
  const value = response.value;
  if (
    !isRecord(value) ||
    typeof value.economicsDigest !== "string" ||
    typeof value.matchesApproval !== "boolean"
  ) {
    return { ok: false, error: { code: "commerce_wasm_response_invalid" } };
  }
  return {
    ok: true,
    value: {
      economicsDigest: value.economicsDigest,
      matchesApproval: value.matchesApproval,
    },
  };
}

export function assertSupplierPayoutPlanWithLexicon(
  value: unknown,
): asserts value is SupplierPayoutExecutionPlan {
  decideCommerceValue(
    validateSupplierPayoutPlanTypescript,
    value,
    "SupplierPayoutExecutionPlan",
  );
}

export type SupplierPayoutObservation = Variant<
  SupplierPayoutState,
  | "provider_pending"
  | "settled"
  | "return_pending"
  | "returned"
  | "reversal_pending"
  | "reversed"
  | "failed"
  | "cancelled"
>;

export function assertSupplierPayoutObservationWithLexicon(
  value: unknown,
): asserts value is SupplierPayoutObservation {
  decideCommerceValue(
    validateSupplierPayoutObservationTypescript,
    value,
    "SupplierPayoutObservation",
  );
}

type SupplierPayoutReconciliation = Readonly<{
  state: SupplierPayoutObservation;
  payable: SupplierPayable;
}>;

export function reconcileSupplierPayoutWithLexicon(
  input: Readonly<{
    fromKind: SupplierPayoutState["kind"];
    observation: SupplierPayoutObservation;
    payable: unknown;
    amount: Readonly<{ amountMinor: number; currency: string }>;
  }>,
): Result<SupplierPayoutReconciliation, CommerceWasmError> {
  const encoded = encodeJson(input);
  if (!encoded.ok)
    return { ok: false, error: { code: "commerce_wasm_input_invalid" } };
  const result = decideCommerceResponse(
    reconcileSupplierPayoutTypescript,
    encoded.value,
  );
  if (!result.ok) return result;
  return isPayoutReconciliationResponse(result.value)
    ? { ok: true, value: result.value }
    : { ok: false, error: { code: "commerce_wasm_response_invalid" } };
}

function isPayoutReconciliationResponse(
  value: unknown,
): value is SupplierPayoutReconciliation {
  return isRecord(value) && isRecord(value.state) && isRecord(value.payable);
}

function decideCommerceResponse(
  typescript: (input: unknown) => CommerceBoundaryResponse,
  input: unknown,
): Result<unknown, CommerceWasmError> {
  return decodeWasmValue(typescript(input));
}

function decideCommerceValue(
  typescript: (input: unknown) => CommerceBoundaryResponse,
  value: unknown,
  label: string,
): void {
  const encoded = encodeJson(value);
  if (!encoded.ok) {
    throw new Error(
      `${label} rejected by Lexicon: commerce_wasm_input_invalid`,
    );
  }
  const response = decideCommerceResponse(typescript, encoded.value);
  if (!response.ok) {
    throw new Error(
      `${label} rejected by Lexicon: ${commerceWasmErrorReason(response.error)}`,
    );
  }
}

function decideLexiconValue(
  parse: (input: unknown) => ContractDecodeResult<unknown>,
  value: unknown,
  label: string,
): void {
  const encoded = encodeJson(value);
  if (!encoded.ok) {
    throw new Error(
      `${label} rejected by Lexicon: commerce_wasm_input_invalid`,
    );
  }
  const parsed = parse(encoded.value);
  if (!parsed.ok) {
    throw new Error(
      `${label} rejected by Lexicon: ${typescriptRefusal(parsed).error.reason}`,
    );
  }
}

function typescriptCursor(input: unknown): ContractDecodeResult<string> {
  const payload = parseCommerceCursorPayload(input);
  if (!payload.ok) return payload;
  return { ok: true, value: encodeCommerceCursorTypescript(payload.value) };
}

function typescriptDecodedCursor(
  input: unknown,
): ContractDecodeResult<unknown> {
  if (typeof input !== "string")
    return {
      ok: false,
      error: {
        kind: "validation_rejected",
        code: "invalid_cursor",
        reason: "cursor is not a string",
        details: null,
      },
    };
  return decodeCommerceCursorTypescript(input as CommerceCursor);
}

function typescriptRefusal(result: {
  readonly ok: false;
  readonly error: Readonly<{ code: string; reason: string }>;
}): {
  readonly ok: false;
  readonly error: VariantBy<
    CommerceWasmError,
    "code",
    "commerce_wasm_rejected"
  >;
} {
  return {
    ok: false,
    error: {
      code: "commerce_wasm_rejected",
      reason: `${result.error.code}: ${result.error.reason}`,
    },
  };
}

function encodeJson(value: unknown): Result<unknown, CommerceWasmError> {
  let encoded: string | undefined;

  try {
    encoded = JSON.stringify(value, encodeWasmJsonValue);
  } catch {
    return { ok: false, error: { code: "commerce_wasm_input_invalid" } };
  }

  return encoded === undefined
    ? { ok: false, error: { code: "commerce_wasm_input_invalid" } }
    : { ok: true, value: JSON.parse(encoded) };
}

function encodeWasmJsonValue(_key: string, value: unknown): unknown {
  if (typeof value !== "bigint") return value;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || BigInt(number) !== value) {
    throw new Error("Wasm JSON integer exceeds the safe range");
  }
  return number;
}

function decodeWasmValue(decoded: unknown): Result<unknown, CommerceWasmError> {
  if (!isRecord(decoded) || typeof decoded.status !== "string") {
    return { ok: false, error: { code: "commerce_wasm_response_invalid" } };
  }

  if (decoded.status === "ok" && Object.hasOwn(decoded, "value")) {
    return { ok: true, value: decoded.value };
  }

  if (decoded.status === "error" && Object.hasOwn(decoded, "error")) {
    return {
      ok: false,
      error: {
        code: "commerce_wasm_rejected",
        reason: wasmErrorReason(decoded.error),
      },
    };
  }

  return { ok: false, error: { code: "commerce_wasm_response_invalid" } };
}

function wasmErrorReason(raw: unknown): string {
  if (!isRecord(raw)) {
    return "unknown";
  }
  if (
    typeof raw.code === "string" &&
    raw.code.length > 0 &&
    typeof raw.reason === "string" &&
    raw.reason.length > 0
  ) {
    return `${raw.code}: ${raw.reason}`;
  }
  if (typeof raw.code === "string" && raw.code.length > 0) {
    return raw.code;
  }
  if (typeof raw.reason === "string" && raw.reason.length > 0) {
    return raw.reason;
  }
  return "unknown";
}

function commerceWasmErrorReason(error: CommerceWasmError): string {
  switch (error.code) {
    case "commerce_wasm_input_invalid":
      return error.code;
    case "commerce_wasm_response_invalid":
      return error.code;
    case "commerce_wasm_rejected":
      return error.reason;
    default:
      return assertNever(error, "Unexpected commerce Wasm error");
  }
}

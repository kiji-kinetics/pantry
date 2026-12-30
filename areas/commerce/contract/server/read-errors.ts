import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { RequestableEntityTypeRead } from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import type {
  CommerceCursorMismatchReason,
  CommerceEntityPlaneError,
  CommerceQueryPlanErrorCapability,
  CommerceReadWatermark,
} from "@kiji-kinetics/commerce-contracts";

export type CommerceGraphSourceError = Readonly<{
  code:
    | "source_unavailable"
    | "source_invalid"
    | "commerce_query_surface_unsupported";
  source: "commerce";
  message: string;
}>;

export type CommerceGraphReaderError =
  | CommerceEntityPlaneError
  | CommerceGraphSourceError
  | Readonly<{
      code: "commerce_system_not_found" | "commerce_query_surface_unsupported";
    }>
  | Readonly<{
      code: "commerce_cursor_mismatch";
      reason: CommerceCursorMismatchReason;
    }>
  | Readonly<{
      code: "commerce_cursor_stale";
      expected: CommerceReadWatermark;
      received: CommerceReadWatermark;
    }>
  | Readonly<{
      code: "commerce_results_changed";
      expected: CommerceReadWatermark;
      received: CommerceReadWatermark;
    }>
  | Readonly<{
      code: "commerce_read_stale";
      expected: CommerceReadWatermark;
      received: CommerceReadWatermark;
      restart: true;
    }>
  | Readonly<{
      code: "commerce_query_unsupported";
      capability: CommerceQueryPlanErrorCapability;
    }>;

export type CommerceContextAssemblyError =
  | CommerceGraphReaderError
  | Readonly<{
      code:
        | "commerce_context_sensitivity_denied"
        | "commerce_context_authority_denied";
    }>
  | Readonly<{ code: "commerce_context_ceiling_denied" }>;

export class CommerceReadRequestError extends ToolRequestError {
  constructor(
    readonly failure: CommerceContextAssemblyError,
    requestableRead:
      | RequestableEntityTypeRead
      | readonly RequestableEntityTypeRead[]
      | null = null,
  ) {
    super(describeCommerceReadFailure(failure), requestableRead);
  }
}

function describeCommerceReadFailure(
  failure: CommerceContextAssemblyError,
): string {
  switch (failure.code) {
    case "commerce_context_authority_denied":
      return "Commerce read denied (commerce_context_authority_denied). No active grant covers this query for the current conversation and merchant. If request_permission is available, call it and name the read that is missing. If it is not available, tell the person which read is missing. Do not send the person to a settings page. Do not retry this denied read.";
    case "commerce_context_sensitivity_denied":
    case "commerce_context_ceiling_denied":
      return `Commerce read denied (${failure.code}). The request's sensitivity ceiling does not permit this query. Ask an authorized operator to review access controls, then start a new turn. Do not retry this denied read.`;
    default:
      return `Commerce read unavailable (${failure.code}). Authoritative evidence was not obtained.`;
  }
}

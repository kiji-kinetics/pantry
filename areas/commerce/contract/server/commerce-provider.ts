import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ActionExecutionRetryEvidence } from "@kiji-kinetics/authority/actors/action-ledger";
import type { CommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { CommerceActionError } from "./action-requests";

export type CommerceProviderExecutionError =
  | CommerceActionError
  | { readonly code: "commerce_action_authority_superseded" }
  | { readonly code: "commerce_action_capability_inactive" }
  | { readonly code: "commerce_action_flow_binding_invalid" }
  | { readonly code: "commerce_action_flow_denied" }
  | { readonly code: "commerce_action_provider_indeterminate" }
  | { readonly code: "commerce_action_provider_execution_failed" }
  | { readonly code: "commerce_action_order_has_prepared_lines" };

export type CommerceProviderReconciliation =
  | Readonly<{
      kind: "settled";
      receipt: CommerceEngineProviderReceipt;
    }>
  | Readonly<{
      kind: "retryable";
      evidence: ActionExecutionRetryEvidence;
    }>
  | Readonly<{ kind: "unresolved" }>;

export type CommerceProviderOperation = {
  readonly kind: "provider_receipt";
  readonly receipt: CommerceEngineProviderReceipt;
};

export interface CommerceProvider<
  K extends CommerceSystemKind = CommerceSystemKind,
> {
  readonly kind: K;
  wire(system: Variant<CommerceSystem, K>): unknown;
}

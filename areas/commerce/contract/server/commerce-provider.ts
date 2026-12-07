// The port of the commerce system (Refactor 17, step A2.5). The one commerce
// system is the built-in commerce engine (Refactor 19 removed Shopify); it
// gives one `CommerceProvider`, which `commerce-providers.ts` names. An
// approved action runs as an engine action (`engine-action.ts`), so the port
// names only the system's control API shape and the outcomes of an action.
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
  /** The control API shape of the selected system. */
  wire(system: Variant<CommerceSystem, K>): unknown;
}

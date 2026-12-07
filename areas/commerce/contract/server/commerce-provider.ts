// The port of the commerce system (Refactor 17, step A2.5). The one commerce
// system is the built-in commerce engine (Refactor 19 removed Shopify); it
// gives one `CommerceProvider`, which `commerce-providers.ts` names.
import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceProjection } from "@kiji-kinetics/commerce-contracts";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";
import type {
  ActionExecutionRetryEvidence,
  ActionLedgerEntry,
  ExecutingActionLedgerEntry,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { CommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { CommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { FlowDecision } from "@kiji-kinetics/authority/policy/index";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  CommerceActionError,
  CommerceActionPath,
} from "./action-requests";

export type CommerceProviderExecutionError =
  | CommerceActionError
  | { readonly code: "commerce_action_authority_superseded" }
  | { readonly code: "commerce_action_capability_inactive" }
  | { readonly code: "commerce_action_flow_binding_invalid" }
  | { readonly code: "commerce_action_flow_denied" }
  | { readonly code: "commerce_action_provider_indeterminate" }
  | { readonly code: "commerce_action_provider_execution_failed" }
  | { readonly code: "commerce_action_order_has_prepared_lines" };

type ApprovedCommerceActionEntry = VariantBy<
  ActionLedgerEntry,
  "state",
  "executing" | "indeterminate"
>;

/** The live credential of a provider that an approved action runs with. */
type CommerceProviderCredential = Readonly<{
  kind: "commerce";
  merchantBinding: CommerceMerchantBinding;
}>;

type CommerceEffectGateCommon = Readonly<{
  current: CommerceProjection;
  flowDecision: Variant<FlowDecision, "allow">;
  approval: ApprovedCommerceActionEntry["approval"];
}>;

export type CommerceEffectGatePermit = CommerceProviderCredential &
  CommerceEffectGateCommon;

/** The permit of a commerce system. */
export type CommerceProviderPermit = CommerceEffectGatePermit;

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

export type CommerceProviderExecuteInput = Readonly<{
  env: Env;
  action: ExecutingActionLedgerEntry;
  path: CommerceActionPath;
  permit: CommerceProviderPermit;
  currentRevision: number;
  now: number;
  fetcher: typeof fetch | undefined;
}>;

export type CommerceProviderReconcileInput = Readonly<{
  env: Env;
  action: VariantBy<ActionLedgerEntry, "state", "indeterminate">;
  path: CommerceActionPath;
  permit: CommerceProviderPermit;
  now: number;
  fetcher: typeof fetch | undefined;
}>;

export interface CommerceProvider<
  K extends CommerceSystemKind = CommerceSystemKind,
> {
  readonly kind: K;
  /** The control API shape of the selected system. */
  wire(system: Variant<CommerceSystem, K>): unknown;
  /**
   * The live credential of an approved action on a record of this system.
   * An error is `commerce_action_provider_execution_failed`.
   */
  resolveActionCredential(
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      integrationAccountId: IntegrationAccountId;
    }>,
  ): Promise<
    Result<CommerceProviderCredential, CommerceProviderExecutionError>
  >;
  /** Runs an approved action after the effect gate passed. */
  executeAction(
    input: CommerceProviderExecuteInput,
  ): Promise<Result<CommerceProviderOperation, CommerceProviderExecutionError>>;
  /** Reads the provider for the outcome of an action with no receipt. */
  reconcileAction(
    input: CommerceProviderReconcileInput,
  ): Promise<
    Result<CommerceProviderReconciliation, CommerceProviderExecutionError>
  >;
}

export function commerceProviderUnsupported(): Result<
  never,
  CommerceProviderExecutionError
> {
  return { ok: false, error: { code: "commerce_action_provider_unsupported" } };
}

/** The revision of a projection, which a provider action compares. */
export function commerceProjectionRevision(
  projection: CommerceProjection,
): number {
  return projection.projection.provenance.revision;
}

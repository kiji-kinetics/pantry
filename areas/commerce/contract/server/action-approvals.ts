import type { OrganisationActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type {
  ActionLedgerEntry,
  LedgerCanonicalAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { MerchantActionRejectionEvidence } from "@kiji-kinetics/authority/approval-authentication";
import type { CommerceProviderReceipt } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { CaseId, OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import type {
  CommerceActionError,
  CommerceActionPath,
} from "./action-requests";

type CommerceCaseOutcomeDelivery =
  | {
      readonly kind: "delivered" | "already_settled";
      readonly caseRevision: number;
      readonly deliveryReceiptId: string;
    }
  | { readonly kind: "unaddressed"; readonly caseRevision: number }
  | { readonly kind: "held"; readonly caseRevision: number }
  | {
      readonly kind: "pending";
      readonly caseRevision: number;
      readonly retryAt: number;
      readonly reason?: string;
    };

export type CommerceCaseOutcomeResult =
  | { readonly ok: true; readonly value: CommerceCaseOutcomeDelivery }
  | { readonly ok: false; readonly error: { readonly code: string } };

export type DeliverCommerceOutcomeInput =
  | {
      readonly kind: "provider_receipt";
      readonly env: Env;
      readonly entry: ActionLedgerEntry;
      readonly receipt: CommerceProviderReceipt;
      readonly now: number;
    }
  | {
      readonly kind: "merchant_rejection";
      readonly env: Env;
      readonly entry: VariantBy<ActionLedgerEntry, "state", "rejected">;
      readonly rejection: MerchantActionRejectionEvidence;
      readonly now: number;
    }
  | {
      readonly kind: "execution_failure";
      readonly env: Env;
      readonly entry: VariantBy<ActionLedgerEntry, "state", "failed">;
      readonly now: number;
    };

type CommerceActionExecution = Readonly<{
  env: Env;
  executionScope: OrganisationExecutionScope;
  organisation: OrganisationActorStub;
  action: ActionLedgerEntry;
  actionNonce: string;
  now: number;
}>;

export type CommerceActionApprovals = Readonly<{
  parseActionPath(
    action: Pick<LedgerCanonicalAction, "verb" | "path">,
  ): Result<CommerceActionPath, CommerceActionError>;
  syncCaseApprovalWait(
    env: Env,
    input: Readonly<{
      organisationId: OrganisationId;
      caseId: CaseId;
      actionNonce: string;
      now: number;
    }>,
  ): Promise<boolean>;
  executeCommerceAction(
    input: CommerceActionExecution,
  ): Promise<Readonly<{ ok: boolean }>>;
  acceptAndDeliverCommerceOutcome(
    input: DeliverCommerceOutcomeInput,
  ): Promise<CommerceCaseOutcomeResult>;
}>;

export const commerceActionApprovals = definePort<CommerceActionApprovals>(
  "commerce_action_approvals",
);

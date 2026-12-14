import type {
  CommerceEntityRef,
  CustomCommerceRelationshipRef,
  CommerceListEntryRef,
} from "@kiji-kinetics/commerce-contracts";
import type { TrackingActionTarget } from "@kiji-kinetics/control-api";

export type CommerceBoardPresenceSelection =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "list_entry"; entryId: string; listId: string }>;

export type CommerceBoardDragPreview =
  | Readonly<{ kind: "idle" }>
  | Readonly<{
      kind: "moving";
      entryId: string;
      desiredStatusId: string | null;
    }>;

export type CommerceBoardPresenceEntry = Readonly<{
  userId: string;
  displayName: string;
  resourceKey: string;
  selection: CommerceBoardPresenceSelection;
  dragPreview: CommerceBoardDragPreview;
  observedAt: number;
}>;

export type CommerceActivityResource =
  | Readonly<{ kind: "entity"; reference: CommerceEntityRef }>
  | Readonly<{ kind: "relationship"; reference: CustomCommerceRelationshipRef }>
  | Readonly<{ kind: "list_entry"; reference: CommerceListEntryRef }>;

export type CommerceActivitySourceName =
  | "commerce_events"
  | "cases"
  | "proposals"
  | "approvals"
  | "commerce_receipts"
  | "action_ledger";

export type CommerceActionFollowUp =
  | Readonly<{ kind: "complete"; retryAt?: never; code?: never }>
  | Readonly<{ kind: "pending"; retryAt: number; code?: never }>
  | Readonly<{ kind: "unavailable"; code: string; retryAt?: never }>;

/**
 * What the Slack notice of a decided commerce action came to, as the Portal
 * shows it: `none` when no notice is due or Pantry knows of none, `waiting`
 * when Slack did not answer, `refused` with Slack's reason. A change that a
 * person proposed in the Portal keeps this state; another change reports it
 * only in the answer of its run.
 */
export type CommerceActionSlackNotice =
  | Readonly<{ state: "none" }>
  | Readonly<{ state: "sent" }>
  | Readonly<{ state: "waiting"; reason: string; retryAt: number }>
  | Readonly<{ state: "refused"; reason: string }>;

export type SupplierCreation = Readonly<{
  supplierId: string;
  displayName: string;
  legalName: string;
  countryCode: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  leadTimeDays: number;
  minimumOrderQuantity: string | null;
  minimumOrderUnit: string | null;
  purchasingNotes: string | null;
  inventoryItemIds: readonly string[];
  /**
   * The qualified-invoice registration number in its plain form, "T" and 13
   * digits (`normalizeInvoiceRegistrationNumber`), or null. A request may
   * leave it out.
   */
  invoiceRegistrationNumber: string | null;
}>;

/** The body of a change of a supplier's invoice registration number. */
export type SupplierInvoiceRegistrationChange = Readonly<{
  /** Any form that `normalizeInvoiceRegistrationNumber` takes; null clears. */
  invoiceRegistrationNumber: string | null;
}>;

export type TrackingBatchAction = Readonly<{
  kind: "attach_tracking";
  batchId: string;
}> &
  TrackingActionTarget;

export type TrackingBatchPreviewItem =
  | Readonly<{
      exceptionId: string;
      validation: Readonly<{ kind: "valid" }>;
      action: TrackingBatchAction;
    }>
  | Readonly<{
      exceptionId: string;
      validation: Readonly<{ kind: "invalid"; reason: "closed_or_changed" }>;
      action: null;
    }>;

export type TrackingBatchPreview = Readonly<{
  kind: "tracking_batch_preview";
  batchId: string;
  frozenAt: string;
  items: readonly TrackingBatchPreviewItem[];
}>;

import type {
  CommerceContextRequest,
  CommerceGraphQueryResult,
} from "@kiji-kinetics/commerce-contracts";
import type { ShopLocation } from "@kiji-kinetics/commerce-client";
import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type {
  MerchantReportName,
  MerchantReportResult,
} from "../../entity-plane/merchant-reports";
import type { OrderRefundLineRequest } from "../../order-refund-action";
import type { UnplacedCaptureResolutionRequest } from "../../unplaced-capture-action";
import type { ProviderRefundProposalRequest } from "../../actors/harness-order-review";
import type {
  OrdersNeedingReview,
  ShopDiscount,
  ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import type { PaymentsToolRead } from "../../payments-read";
import type { SalesToolRead } from "../../sales-read";
import type { BankPayoutsToolRead } from "../../bank-payouts-read";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CheckoutDesignChangeRequest } from "../../checkout-design-action";
import type {
  CheckoutPaymentRoutingRead,
  CheckoutRoutesChangeRequest,
} from "../../checkout-routes-action";
import type {
  DraftAgentEditRequest,
  DraftAgentReadArgs,
  DraftAgentSnapshot,
} from "../../actors/product-description-draft";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import type { StockActionProposal } from "./proposals";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type {
  DeliverySchedulePatch,
  ShopDeliverySchedule,
} from "../../delivery-schedule";
import type { ShopLocationPatch } from "../../shop-location";

type CommerceActionProposal = (
  request: CommerceActionRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

/** The window of a payments or sales read: two UTC instants, the start first. */
export type PaymentsReadRequest = Readonly<{ start: string; end: string }>;

type PaymentsReadTool = (
  request: PaymentsReadRequest,
) => Promise<PaymentsToolRead>;

type SalesReadTool = (request: PaymentsReadRequest) => Promise<SalesToolRead>;

/** The window of a bank payouts read: two calendar days, the start first. */
export type BankPayoutsReadRequest = Readonly<{ start: string; end: string }>;

type BankPayoutsReadTool = (
  request: BankPayoutsReadRequest,
) => Promise<BankPayoutsToolRead>;

type CafeMenuPublicationProposal = (
  request: Readonly<{ documentRevision: number }>,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type OrderRefundProposal = (
  request: Readonly<{
    orderId: string;
    expectedRevision: number;
    reason: string;
    refundLines: readonly OrderRefundLineRequest[] | null;
  }>,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type PaymentRoutesRead = () => Promise<CheckoutPaymentRoutingRead>;

type PaymentRoutesProposal = (
  request: CheckoutRoutesChangeRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type CheckoutDesignProposal = (
  request: CheckoutDesignChangeRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type CaptureResolutionProposal = (
  request: UnplacedCaptureResolutionRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type ProviderRefundProposal = (
  request: ProviderRefundProposalRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

type EntityContextRead = (
  request: CommerceContextRequest,
) => Promise<CommerceGraphQueryResult>;

/** One proposed configuration change for operator confirmation. */
export type HarnessConfigurationProposalRequest = Readonly<{
  command: unknown;
}>;

type ConfigurationPropose = (
  request: HarnessConfigurationProposalRequest,
) => Promise<unknown>;

/** One named merchant report; the agent selects a name, never a query. */
export type HarnessMerchantReportRequest = Readonly<{
  name: MerchantReportName;
}>;

type MerchantReportRead = (
  request: HarnessMerchantReportRequest,
) => Promise<MerchantReportResult>;

type ProductDescriptionDraftRead = (
  request: DraftAgentReadArgs,
) => Promise<DraftAgentSnapshot>;

type ProductDescriptionDraftEdit = (
  request: DraftAgentEditRequest,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/**
 * A description draft request that the model can correct, such as a product
 * id that names no product. Its message reaches the model.
 */
export class DescriptionDraftRequestError extends ToolRequestError {}

/** What a turn gives to the commerce tools. */
export type CommerceToolServices = {
  readonly readEntityContext: EntityContextRead;
  readonly readMerchantReport: MerchantReportRead;
  readonly readPayments: PaymentsReadTool;
  readonly readSales: SalesReadTool;
  readonly readBankPayouts: BankPayoutsReadTool;
  readonly readPaymentRoutes: PaymentRoutesRead;
  readonly readDiscounts: () => Promise<
    Readonly<{ discounts: readonly ShopDiscount[] }>
  >;
  readonly createDiscount: (
    draft: ShopDiscountDraft,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly turnOffDiscount: (
    discountId: string,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly readDeliverySchedule: () => Promise<
    Readonly<{ schedule: ShopDeliverySchedule | null }>
  >;
  readonly setDeliverySchedule: (
    patch: DeliverySchedulePatch,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly readShopLocation: () => Promise<
    Readonly<{ location: ShopLocation | null }>
  >;
  readonly changeShopLocation: (
    patch: ShopLocationPatch,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly readProductDescriptionDraft: ProductDescriptionDraftRead;
  readonly editProductDescriptionDraft: ProductDescriptionDraftEdit;
  readonly proposeCommerceAction: CommerceActionProposal;
  readonly proposeOrderRefund: OrderRefundProposal;
  readonly readOrdersNeedingReview: () => Promise<OrdersNeedingReview>;
  readonly proposeCaptureResolution: CaptureResolutionProposal;
  readonly proposeProviderRefund: ProviderRefundProposal;
  readonly proposeStockAction: StockActionProposal;
  readonly proposeCafeMenuPublication: CafeMenuPublicationProposal;
  readonly proposePaymentRoutes: PaymentRoutesProposal;
  readonly proposeCheckoutDesign: CheckoutDesignProposal;
  /**
   * The staging tool. Required on purpose: it shipped advertised to the
   * model but never wired, because an optional field lets a host omit it
   * with no error.
   */
  readonly proposeConfiguration: ConfigurationPropose;
};

/** What each tool that records a governed proposal shares, beside its effect. */
export const COMMERCE_PROPOSAL = {
  rerun: {
    kind: "script",
    reason:
      "A proposal has one identity for one assignment and one request, so a repeated call gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
} as const;

export const defineCommerceTool =
  defineToolFamily<CommerceToolServices>()("commerce");

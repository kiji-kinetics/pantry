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
import type { OrderRefundRequest } from "../../order-refund-action";
import type { UnplacedCaptureResolutionRequest } from "../../unplaced-capture-action";
import type { ProviderRefundProposalRequest } from "../../actors/harness-order-review";
import type { OrdersNeedingReview } from "@kiji-kinetics/control-api";
import type { PaymentsToolRead } from "../../payments-read";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CheckoutDesignChangeRequest } from "../../checkout-design-action";
import type {
  CheckoutPaymentRoutingRead,
  CheckoutRoutesChangeRequest,
} from "../../checkout-routes-action";
import type {
  DraftAgentReadArgs,
  DraftAgentSnapshot,
} from "../../actors/product-description-draft";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import type { ShopDeliverySchedule } from "../../delivery-schedule";

type CommerceActionProposal = (
  request: CommerceActionRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

export type PaymentsReadRequest = Readonly<{ start: string; end: string }>;

type PaymentsReadTool = (
  request: PaymentsReadRequest,
) => Promise<PaymentsToolRead>;

type OrderRefundProposal = (
  request: OrderRefundRequest &
    Readonly<{ orderId: string; expectedRevision: number; reason: string }>,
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

export type HarnessConfigurationProposalRequest = Readonly<{
  command: unknown;
}>;

type ConfigurationPropose = (
  request: HarnessConfigurationProposalRequest,
) => Promise<unknown>;

export type HarnessMerchantReportRequest = Readonly<{
  name: MerchantReportName;
}>;

type MerchantReportRead = (
  request: HarnessMerchantReportRequest,
) => Promise<MerchantReportResult>;

type ProductDescriptionDraftRead = (
  request: DraftAgentReadArgs,
) => Promise<DraftAgentSnapshot>;

export class DescriptionDraftRequestError extends ToolRequestError {}

export type CommerceToolServices = {
  readonly readEntityContext: EntityContextRead;
  readonly readMerchantReport: MerchantReportRead;
  readonly readPayments: PaymentsReadTool;
  readonly readPaymentRoutes: PaymentRoutesRead;
  readonly readDeliverySchedule: () => Promise<
    Readonly<{ schedule: ShopDeliverySchedule | null }>
  >;
  readonly readShopLocation: () => Promise<
    Readonly<{ location: ShopLocation | null }>
  >;
  readonly readProductDescriptionDraft: ProductDescriptionDraftRead;
  readonly proposeCommerceAction: CommerceActionProposal;
  readonly proposeOrderRefund: OrderRefundProposal;
  readonly readOrdersNeedingReview: () => Promise<OrdersNeedingReview>;
  readonly proposeCaptureResolution: CaptureResolutionProposal;
  readonly proposeProviderRefund: ProviderRefundProposal;
  readonly proposePaymentRoutes: PaymentRoutesProposal;
  readonly proposeCheckoutDesign: CheckoutDesignProposal;
  readonly proposeConfiguration: ConfigurationPropose;
};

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

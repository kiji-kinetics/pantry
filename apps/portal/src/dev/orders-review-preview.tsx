import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { Toaster } from "sonner";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { OrdersDisplay } from "@kiji-kinetics/area-commerce/ui/features/orders/order-time-lanes";
import { OrderPaymentsSection } from "@kiji-kinetics/area-commerce/ui/features/commerce/entity-plane/order-payments";

// Orders › Needs review and the Payment section of a konbini order (Plan 98
// Slice 3), for the browser journey `scripts/plan-98/run-browser-orders-review.py`.
// The page answers the control routes with the shapes of the Pantry Worker;
// the E2E journeys komoju-orders-review and chat-agent-orders-review prove the
// server side. `?view=review|order` picks the part, and `?role=operator`
// shows the review list with no action.
const ORGANISATION = "organisation_preview";
const ORDER = "order_preview_konbini";
const params = new URL(window.location.href).searchParams;
const view = params.get("view") ?? "review";
const role = params.get("role") ?? "owner";
const posted: unknown[] = [];
Object.assign(window, { ordersReviewPreviewPosts: posted });

const original = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    window.location.origin,
  );
  const base = `/v1/control/organisations/${ORGANISATION}/commerce`;
  if (url.pathname === `${base}/needs-review`) return reviewList();
  if (url.pathname === `${base}/orders/${ORDER}/payments`)
    return orderPayments();
  if (url.pathname === `${base}/actions` && init?.method === "POST") {
    const body: unknown = JSON.parse(String(init.body));
    posted.push(body);
    return proposed(body as Record<string, unknown>);
  }
  return original(input, init);
};

function reviewList(): Response {
  return Response.json({
    ok: true,
    captures: [
      {
        paymentAttemptId: "payment_attempt_preview_late",
        revision: 1,
        amount: { amountMinor: 2160, currency: "JPY" },
        providerPaymentReference: "pay_8f2c1d9e0a",
        reason: "checkout_expired",
        openedAt: "2026-11-30T05:12:00.000Z",
      },
      {
        paymentAttemptId: "refund_preview_unanswered",
        revision: 1,
        amount: { amountMinor: 1080, currency: "JPY" },
        providerPaymentReference: "pay_5b7a40c3d2",
        reason: "refund_unanswered",
        openedAt: "2026-11-29T02:40:00.000Z",
      },
    ],
    disputes: [
      {
        disputeId: "dispute_preview",
        orderId: "order_preview_card",
        paymentId: "payment_preview_card",
        amount: { amountMinor: 4320, currency: "JPY" },
        reason: "product_not_received",
        state: "action_required",
        observedAt: "2026-11-29T09:00:00.000Z",
        responseDueAt: "2026-12-06T09:00:00.000Z",
      },
    ],
  });
}

function orderPayments(): Response {
  return Response.json({
    ok: true,
    orderId: ORDER,
    orderRevision: 3,
    payments: [
      {
        paymentId: "payment_preview_konbini",
        method: "konbini",
        state: "partially_refunded",
        amount: { amountMinor: 2160, currency: "JPY" },
        refundedMinor: 500,
        takesProviderRefundRecord: true,
      },
    ],
    providerRefunds: [
      {
        paymentId: "payment_preview_konbini",
        reference: "ref_7d1e2b",
        amount: { amountMinor: 500, currency: "JPY" },
        refundedAt: "2026-11-30T02:00:00.000Z",
      },
    ],
  });
}

/** The waiting action, as the Worker answers a proposal. */
function proposed(body: Record<string, unknown>): Response {
  const capture = body.kind === "resolve_unplaced_capture";
  return Response.json({
    ok: true,
    action: {
      nonce: { value: "00000000-0000-4000-8000-00000000a98e" },
      caseId: "case_00000000000000000000000000000000",
      proposalId: "proposal_preview_orders",
      state: "proposed",
      verb: capture
        ? "commerce.unplaced_capture.resolve"
        : "commerce.order.record_provider_refund",
      resourceKey: capture
        ? "commerce:resolve_unplaced_capture:payment_attempt_preview_late"
        : `commerce:refund_order:${ORDER}`,
      amount: null,
      details: capture
        ? {
            kind: "resolve_unplaced_capture",
            paymentAttemptId: "payment_attempt_preview_late",
            expectedRevision: 1,
            resolution: body.resolution,
            note: body.note,
            amountMinor: 2160,
            currency: "JPY",
            providerPaymentReference: "pay_8f2c1d9e0a",
          }
        : {
            kind: "refund_order",
            orderId: ORDER,
            reason: body.reason,
            amountMinor: body.amountMinor,
            currency: "JPY",
            wholeOrder: false,
            lines: [],
            taxes: [],
            shippingMinor: 0,
            providerRefundReference: body.providerRefundReference,
          },
      commerceSystem: {
        kind: "commerce_system",
        system: "builtin_commerce",
        revision: 1,
      },
      providerResult: null,
    },
  });
}

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Orders review preview is development-only.");
document.cookie = "pantry_csrf=csrf_preview; path=/";
createRoot(root).render(
  <React.StrictMode>
    <BrowserRouter>
      <main className="orders-review-preview" style={{ padding: 16 }}>
        {view === "review" ? (
          <OrdersDisplay
            organisationId={ORGANISATION}
            orderHref={(orderId) => `/orders/${orderId}`}
            list={<p>The order list.</p>}
            canResolve={role !== "operator"}
          />
        ) : (
          <section className="portal-band commerce-panel commerce-dossier commerce-record">
            <div className="section-heading">
              <h1>Order 4821</h1>
              <p>From Kiji Checkout</p>
            </div>
            <OrderPaymentsSection
              organisationId={ORGANISATION}
              orderId={ORDER}
              canRecord={role !== "operator"}
              onActionProposed={undefined}
            />
          </section>
        )}
      </main>
      <Toaster position="bottom-right" />
    </BrowserRouter>
  </React.StrictMode>,
);

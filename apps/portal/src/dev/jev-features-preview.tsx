import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import type { AiBalance } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { AiUseView } from "@kiji-kinetics/control-api/portal/ai-use";
import type {
  BillingView,
  PaidPlanId,
} from "@kiji-kinetics/control-api/portal/billing";
import type { JevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { BillingRoute } from "@kiji-kinetics/area-billing/ui/features/billing/route";
import { JevFeaturesRoute } from "@kiji-kinetics/area-integrations/ui/features/jev-features/route";

// Settings › Jev and Settings › Billing with a stand-in Platform.
// `?case=` picks the data:
// - `pantry` (the default): Pantry's key, the owner.
// - `own`: the Organisation's own key. `missing`: a missing key.
// - `viewer`: a member who is not an admin.
// - `near`: 85 % of the free use, paid use off, the owner.
// - `used`: the free use used, paid use off, the owner.
// - `used-viewer`: the free use used, paid use off, a viewer.
// - `paid`: paid use on, $1.20 of $5.00, the owner.
// - `unpriced`: paid use is not open yet (`priced: false`).
// - `past-due`: paid use on and a failed payment, the owner.
// - `admin`: an admin who is not the owner.
// On the Billing page Kiji AI is free, but `paid` has a balance, `near` and
// `past-due` have little left and `used` has nothing left.
// `?page=billing` opens Settings › Billing; `?theme=dark` sets the dark
// appearance.
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Jev preview is development-only.");
const params = new URL(window.location.href).searchParams;
if (params.get("theme") === "dark")
  document.documentElement.dataset.portalTheme = "dark";
const previewCase = params.get("case") ?? "pantry";
const viewer = previewCase === "viewer" || previewCase === "used-viewer";
const admin = !viewer;
const owner = !viewer && previewCase !== "admin";
const used = previewCase === "used" || previewCase === "used-viewer";
// controlMutation reads the session's CSRF cookie before it sends.
document.cookie = "pantry_csrf=preview";

function usedMicrousd(): number {
  if (used) return 998_500;
  if (previewCase === "near" || previewCase === "unpriced") return 850_000;
  if (previewCase === "paid") return 1_000_000;
  return 142_000;
}

let view: JevFeaturesView = {
  funding: previewCase === "own" ? "organisation_byo" : "pantry_platform",
  keyAvailable: previewCase !== "missing",
  mailClassification: {
    enabled: previewCase !== "missing",
    mailboxes: [
      {
        integrationAccountId: "ia_orders",
        displayName: "orders@noisette.example",
        covered: true,
      },
      {
        integrationAccountId: "ia_hello",
        displayName: "hello@noisette.example",
        covered: false,
      },
    ],
  },
  relatedCases: {
    enabled: previewCase !== "own" && previewCase !== "missing",
    mode:
      previewCase !== "own" && previewCase !== "missing"
        ? "metadata_only"
        : null,
    sourceCount: 2,
  },
  screenRelevance: { enabled: false },
  allowance:
    previewCase === "own"
      ? null
      : {
          usedMicrousd: usedMicrousd(),
          limitMicrousd: 1_000_000,
          resetsAt: Date.UTC(2026, 11, 1),
          reached: used || previewCase === "paid",
        },
  paidUse: {
    enabled: previewCase === "paid" || previewCase === "past-due",
    spendingLimitMinor: 500,
    spentMinor: previewCase === "paid" ? 120 : 0,
    limitReached: false,
    highestSpendingLimitMinor: 1_000,
    priced: previewCase !== "unpriced" && previewCase !== "own",
  },
};

/** Settings › Billing reads its own view of the same numbers. */
function billingView(): BillingView {
  return {
    plan: {
      ...(previewCase === "paid" || previewCase === "past-due"
        ? { id: "growth", name: "Growth" }
        : { id: "beta", name: "Beta" }),
      freeJevUseMicrousd: 1_000_000,
      highestSpendingLimitMinor: 1_000,
      chatHistory: { listDays: 30, oldDays: 30 },
    },
    sales: salesView(),
    open: view.paidUse.priced,
    paymentState:
      previewCase === "paid"
        ? "active"
        : previewCase === "past-due"
          ? "past_due"
          : "none",
    freeUse:
      view.allowance === null
        ? null
        : {
            usedMicrousd: view.allowance.usedMicrousd,
            limitMicrousd: view.allowance.limitMicrousd,
            resetsAt: view.allowance.resetsAt,
          },
    paidUse: {
      enabled: view.paidUse.enabled,
      spentMinor: view.paidUse.spentMinor,
      spendingLimitMinor: view.paidUse.spendingLimitMinor,
      limitReached: view.paidUse.limitReached,
    },
  };
}

/**
 * `paid` has a plan in yen, `past-due` a plan that is not paid, `near` and
 * `used` can choose, and the other cases can buy nothing.
 */
function salesView(): BillingView["sales"] {
  const paid = previewCase === "paid" || previewCase === "past-due";
  if (
    !paid &&
    AI_BALANCES[previewCase] === undefined &&
    previewCase !== "admin"
  )
    return null;
  return {
    currency: paid ? "JPY" : null,
    mayBuy: owner ? "all" : "none",
    subscription: paid
      ? {
          planId: "growth",
          paymentState: previewCase === "paid" ? "active" : "past_due",
          periodEnd: Date.UTC(2027, 0, 24),
          renews: true,
          cardOfOther: previewCase === "past-due",
        }
      : null,
    plans: [
      offer("starter", [3_000, 2_500], [500, 300]),
      offer("growth", [9_800, 7_500], [2_000, 1_300]),
      offer("pro", [29_800, 20_000], [6_000, 3_800]),
    ],
    packs: [
      { id: "small", priceMinor: { JPY: 1_000, USD: 1_000 } },
      { id: "medium", priceMinor: { JPY: 3_000, USD: 2_000 } },
      { id: "large", priceMinor: { JPY: 10_000, USD: 6_000 } },
    ],
    creditDays: 180,
  };
}

function offer(
  id: PaidPlanId,
  [priceJpy, priceUsd]: readonly [number, number],
  [aiJpy, aiUsd]: readonly [number, number],
): NonNullable<BillingView["sales"]>["plans"][number] {
  return {
    id,
    priceMinor: { JPY: priceJpy, USD: priceUsd },
    includedAiMinor: { JPY: aiJpy, USD: aiUsd },
  };
}

/** Without an entry here, Kiji AI is free for the shop. */
const AI_BALANCES: Readonly<Record<string, AiBalance>> = {
  paid: balanceOf("ready", 320),
  "past-due": balanceOf("low", 80),
  near: balanceOf("low", 80),
  used: balanceOf("used_up", 0),
};

function balanceOf(state: AiBalance["state"], leftMinor: number): AiBalance {
  const paid = previewCase === "paid";
  return {
    state,
    currency: "JPY",
    leftMinor,
    totalMinor: 500,
    more: false,
    amounts:
      leftMinor === 0
        ? []
        : paid
          ? [
              {
                kind: "plan",
                leftMinor: 120,
                endsAt: "2027-01-24T00:00:00.000Z",
              },
              {
                kind: "credits",
                leftMinor: 200,
                endsAt: "2027-05-02T00:00:00.000Z",
              },
            ]
          : [{ kind: "trial", leftMinor, endsAt: null }],
  };
}

/** `?case=used` has no answer in the month. Another member sees their own. */
function aiUseView(): AiUseView {
  const answers = used ? 0 : admin ? 4 : 1;
  const amountMinor = answers * 45;
  const whole = { answers, amountMinor, sharePercent: 100 };
  const list = <Part,>(parts: readonly Part[]) => ({
    list: used ? [] : parts,
    more: false,
  });
  return {
    start: "2026-12-01T00:00:00.000Z",
    end: "2027-01-01T00:00:00.000Z",
    of: admin ? "organisation" : "you",
    currency: "JPY",
    amounts: AI_BALANCES[previewCase] === undefined ? "price" : "charged",
    answers,
    amountMinor,
    work: list(
      admin
        ? [
            {
              work: "chat" as const,
              answers: 3,
              amountMinor: 179,
              sharePercent: 100,
            },
            {
              work: "whatsapp" as const,
              answers: 1,
              amountMinor: 1,
              sharePercent: 0,
            },
          ]
        : [{ work: "chat" as const, ...whole }],
    ),
    members: list([
      { kind: "former_member" as const, personId: null, name: null, ...whole },
    ]),
    projects: list([
      {
        kind: "project" as const,
        projectId: "project_counter",
        name: "Counter",
        answers: 3,
        amountMinor: 135,
        sharePercent: 75,
      },
      {
        kind: "closed" as const,
        projectId: null,
        name: null,
        answers: 1,
        amountMinor: 45,
        sharePercent: 25,
      },
    ]),
  };
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = String(input);
  if (path.endsWith("/reads/ai_balance.read"))
    return Response.json({
      ok: true,
      view: { balance: AI_BALANCES[previewCase] ?? null },
    });
  if (path.endsWith("/reads/ai_use.read"))
    return Response.json({ ok: true, view: aiUseView() });
  if (/\/billing(\/(checkout|portal|purchase))?$/u.test(path)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (init?.method !== "POST")
      return Response.json({ ok: true, value: billingView() });
    // The stand-in opens no Stripe page: it answers as a Stripe fault does.
    return Response.json(
      { ok: false, error: "billing_provider_unavailable" },
      { status: 503 },
    );
  }
  const paidUse = path.endsWith("/jev-features/paid-use");
  if (!paidUse && !path.endsWith("/jev-features"))
    return realFetch(input, init);
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (init?.method !== "POST") return Response.json({ ok: true, value: view });
  if (paidUse) {
    // The control role check hides the owner route from other members.
    if (!owner)
      return Response.json({ ok: false, error: "not_found" }, { status: 404 });
    const body = JSON.parse(String(init.body)) as {
      enabled: boolean;
      spendingLimitMinor: number;
    };
    view = {
      ...view,
      paidUse: {
        ...view.paidUse,
        enabled: body.enabled,
        spendingLimitMinor: body.spendingLimitMinor,
      },
    };
    return Response.json({ ok: true, value: view });
  }
  if (!admin)
    return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
  const body = JSON.parse(String(init.body)) as {
    feature: "mail_classification" | "related_cases" | "screen_relevance";
    enabled: boolean;
    mode?: "shadow" | "metadata_only";
  };
  if (body.enabled && !view.keyAvailable)
    return Response.json(
      { ok: false, error: "jev_key_unavailable" },
      { status: 409 },
    );
  if (body.feature === "mail_classification")
    view = {
      ...view,
      mailClassification: {
        enabled: body.enabled,
        // Turning the switch on covers every mailbox that is connected now.
        mailboxes: view.mailClassification.mailboxes.map((mailbox) => ({
          ...mailbox,
          covered: body.enabled ? true : mailbox.covered,
        })),
      },
    };
  if (body.feature === "related_cases")
    view = {
      ...view,
      relatedCases: {
        ...view.relatedCases,
        enabled: body.enabled,
        mode: body.enabled
          ? (body.mode ?? view.relatedCases.mode ?? "metadata_only")
          : view.relatedCases.mode,
      },
    };
  if (body.feature === "screen_relevance")
    view = { ...view, screenRelevance: { enabled: body.enabled } };
  return Response.json({ ok: true, value: view });
};

function Page(props: {
  readonly title: string;
  /** Billing shows its title alone, as in the Portal. */
  readonly description?: string;
  readonly children: React.ReactNode;
}): React.ReactNode {
  return (
    <main style={{ padding: 24 }}>
      <header style={{ marginBlockEnd: 16 }}>
        <h1 style={{ margin: 0 }}>{props.title}</h1>
        {props.description === undefined ? null : (
          <p style={{ margin: "4px 0 0" }}>{props.description}</p>
        )}
      </header>
      {props.children}
    </main>
  );
}

createRoot(root).render(
  <React.StrictMode>
    <MemoryRouter
      initialEntries={[params.get("page") === "billing" ? "/billing" : "/jev"]}
    >
      <Routes>
        <Route
          path="/jev"
          element={
            <Page
              title="Jev"
              description="Choose which Kiji Pantry features may send data to TypeSafe Jev."
            >
              <JevFeaturesRoute
                organisationId="organisation_jev_preview"
                canManage={admin}
                isOwner={owner}
                integrationsHref="/integrations"
              />
            </Page>
          }
        />
        <Route
          path="/billing"
          element={
            <Page title="Billing">
              <BillingRoute
                organisationId="organisation_jev_preview"
                isOwner={owner}
                canRead={admin}
                jevHref="/jev"
                aiAccountHref="/integrations"
              />
            </Page>
          }
        />
      </Routes>
    </MemoryRouter>
  </React.StrictMode>,
);

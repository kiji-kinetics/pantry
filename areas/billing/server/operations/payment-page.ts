import { AI_CURRENCIES } from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  CREDIT_PACK_IDS,
  PAID_PLAN_IDS,
  type PaymentPage,
} from "@kiji-kinetics/control-api/portal/billing";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { memberMayBuy } from "../payments/buyer";
import { openPaymentPage, paymentPageStop } from "../payments/payment-page";

const PAGE_WORDS: Readonly<Record<PaymentPage["kind"], Words>> = {
  setup: { en: "Set up payment", ja: "支払いの設定" },
  manage: { en: "Manage payment", ja: "支払いの管理" },
  plan: { en: "Choose a plan", ja: "プランの契約" },
  credits: { en: "Buy Kiji AI credits", ja: "Kiji AI のクレジットの購入" },
};

const REFUSALS = {
  payment_owner_only: {
    status: 404,
    words: {
      en: "Only the owner can set up or manage payment.",
      ja: "支払いを設定・管理できるのはオーナーだけです。",
    },
  },
  billing_closed: {
    status: 409,
    words: {
      en: "Your shop cannot buy this yet.",
      ja: "この商品はまだ購入できません。",
    },
  },
  billing_payment_already_set_up: {
    status: 409,
    words: {
      en: "Payment is set up. Use Manage payment to change it.",
      ja: "支払いは設定済みです。変更するには「支払いを管理」を使ってください。",
    },
  },
  billing_plan_active: {
    status: 409,
    words: {
      en: "Your shop has a plan. Use Manage payment to change it.",
      ja: "すでにプランを契約しています。変更するには「支払いを管理」を使ってください。",
    },
  },
  billing_currency_fixed: {
    status: 409,
    words: {
      en: "Your shop pays in the other currency. Load the page again to see its prices.",
      ja: "お支払いの通貨が異なります。ページを再読み込みして価格を確認してください。",
    },
  },
  billing_account_missing: {
    status: 409,
    words: {
      en: "Set up payment first.",
      ja: "先に支払いを設定してください。",
    },
  },
  billing_provider_refused: {
    status: 409,
    words: {
      en: "Stripe did not open the payment page. Try again.",
      ja: "Stripe が支払いのページを開けませんでした。もう一度お試しください。",
    },
  },
  billing_provider_unavailable: {
    status: 409,
    words: {
      en: "Pantry could not reach Stripe. Try again.",
      ja: "Pantry は Stripe に接続できませんでした。もう一度お試しください。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const INPUT = Type.Object(
  {
    page: Type.Union([
      Type.Object(
        { kind: Type.Literal("setup") },
        { additionalProperties: false },
      ),
      Type.Object(
        { kind: Type.Literal("manage") },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("plan"),
          planId: oneOf(PAID_PLAN_IDS),
          currency: oneOf(AI_CURRENCIES),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("credits"),
          packId: oneOf(CREDIT_PACK_IDS),
          currency: oneOf(AI_CURRENCIES),
        },
        { additionalProperties: false },
      ),
    ]),
    returnPath: Type.String({
      pattern: "^/portal/[A-Za-z0-9/_?=&.-]{0,500}$",
    }),
  },
  { additionalProperties: false },
);

const OPENED = Type.Object(
  { url: Type.String({ pattern: "^https://[!-~]{1,4000}$" }) },
  { additionalProperties: false },
);

async function stopFor(
  { env, scope, actor, now }: OperationCardContext<Env>,
  page: PaymentPage,
): Promise<Refusal | null> {
  if (actor.kind !== "person") return "payment_owner_only";
  const allowed = await memberMayBuy(
    {
      organisationId: scope.organisationId,
      executionScope: scope,
      membership: actor.member,
    },
    page,
  );
  if (!allowed) return "payment_owner_only";
  const stop = await paymentPageStop({ env, scope, page, now });
  return stop === "billing_organisation_not_found" ? "billing_closed" : stop;
}

export const paymentPageOpen = defineOperation({
  id: "payment_page.open",
  title: { en: "Open the payment page", ja: "支払いのページを開く" },
  description:
    "Open the page of Stripe where a person sets up the payment, changes it, chooses a plan or buys credits of Kiji AI. The person pays there. Pantry keeps no card data.",
  input: INPUT,
  outcome: OPENED,
  refusals: REFUSALS,
  subject: () => ({ type: "payment_page", id: null }),
  authority: { capability: null, role: "admin", readRole: "admin" },
  humanOnly: "secret",
  content: {
    scope: "billing:payment",
    reaches: "organisation",
    readers: "asker",
  },
  level: 4,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "billing_account_read",
  card: async (
    context: OperationCardContext<Env>,
    { page },
  ): Promise<OperationCard<Refusal>> => {
    const stop = await stopFor(context, page);
    return stop === null
      ? {
          kind: "card",
          facts: [
            {
              label: { en: "Page of Stripe", ja: "Stripe のページ" },
              before: null,
              after: PAGE_WORDS[page.kind],
            },
          ],
        }
      : refused(stop);
  },
  say: {
    en: () => "The payment page is open.",
    ja: () => "支払いのページを開きました。",
  },
  run: async (
    context: OperationContext<Env>,
    { page, returnPath },
  ): Promise<OperationRun<Readonly<{ url: string }>, Refusal>> => {
    const { env, scope, actor, now } = context;
    const stop = await stopFor(context, page);
    if (stop !== null) return refused(stop);
    const origin = env.PANTRY_PUBLIC_ORIGIN.replace(/\/$/u, "");
    if (!origin.startsWith("https://")) return { kind: "unavailable" };
    const opened = await openPaymentPage({
      env,
      scope,
      page,
      userId: actor.member.userId,
      returnUrl: `${origin}${returnPath}`,
      now,
    });
    if (opened.ok) return { kind: "done", outcome: { url: opened.value.url } };
    return opened.error.code === "billing_organisation_not_found"
      ? { kind: "unavailable" }
      : refused(opened.error.code);
  },
});

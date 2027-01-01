import { resolveOrganisationCommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import { setUpBuiltinCommerce } from "../builtin-commerce-setup";

const setupOutcome = Type.Object(
  {
    changed: Type.Boolean(),
    products: orNull(Type.Integer({ minimum: 0 })),
    orders: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

type SetupOutcome = Static<typeof setupOutcome>;

const ALREADY_SET_UP: SetupOutcome = {
  changed: false,
  products: null,
  orders: null,
};

const KIJI_CHECKOUT = { en: "Kiji Checkout", ja: "Kiji Checkout" } as const;

export const builtinCommerceSetUp = defineOperation({
  id: "builtin_commerce.set_up",
  title: {
    en: "Set up Kiji Checkout with example goods",
    ja: "サンプル商品でKiji Checkoutを設定",
  },
  description:
    "Give a new shop its catalog, orders and Register with Kiji Checkout, as an admin does on the Integrations page before the shop goes live. It starts with the example products and orders of a café pâtisserie, and the shop edits them later.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: setupOutcome,
  refusals: {
    shop_setup_conflict: {
      status: 409,
      words: {
        en: "This shop has other commerce records, so the set-up did not run. Nothing changed.",
        ja: "このショップには別の販売記録があるため、設定しませんでした。変更していません。",
      },
      agent:
        "Call commerce_system_read. Tell the person that the shop has other commerce records, and do not ask again.",
    },
  },
  subject: () => ({ type: "commerce_system", id: null }),
  authority: { capability: null, role: "admin", readRole: "viewer" },
  humanOnly: "before_live",
  content: {
    scope: "shop:commerce_system",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "commerce_system_read",
  card: async ({
    scope,
  }: OperationCardContext<Env>): Promise<
    OperationCard<"shop_setup_conflict", SetupOutcome>
  > => {
    const system = await resolveOrganisationCommerceSystem({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    const facts: readonly OperationFact[] = [
      {
        label: { en: "Commerce system", ja: "販売システム" },
        before: system.ok ? KIJI_CHECKOUT : { en: "none", ja: "なし" },
        after: KIJI_CHECKOUT,
      },
      {
        label: { en: "First goods", ja: "最初の商品" },
        before: null,
        after: {
          en: "Example products and orders of a café pâtisserie",
          ja: "カフェ・パティスリーのサンプル商品と注文",
        },
      },
    ];
    return system.ok
      ? {
          kind: "unchanged",
          facts: facts.slice(0, 1),
          outcome: ALREADY_SET_UP,
        }
      : { kind: "card", facts };
  },
  run: async ({
    env,
    scope,
    actor,
    guard,
    now,
  }: OperationContext<Env>): Promise<
    OperationRun<SetupOutcome, "shop_setup_conflict">
  > => {
    const setup = await setUpBuiltinCommerce({
      env,
      scope,
      userId: actor.member.userId,
      fetcher: guard(env.COMMERCE.fetch.bind(env.COMMERCE)),
      now,
    });
    switch (setup.kind) {
      case "set_up":
        return {
          kind: "done",
          outcome: {
            changed: true,
            products: setup.products,
            orders: setup.orders,
          },
        };
      case "already_set_up":
        return { kind: "done", outcome: ALREADY_SET_UP };
      case "conflict":
        return refused("shop_setup_conflict");
      case "unavailable":
        return { kind: "unavailable" };
    }
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "Kiji Checkout is ready, with example products and orders."
        : "The shop has Kiji Checkout already.",
    ja: ({ changed }) =>
      changed
        ? "Kiji Checkoutの準備ができました。サンプルの商品と注文が入っています。"
        : "このショップにはすでにKiji Checkoutがあります。",
  },
});

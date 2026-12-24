import {
  AI_AMOUNT_KINDS,
  AI_BALANCE_STATES,
  AI_CURRENCIES,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  oneOf,
  orNull,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { aiBalanceView } from "../views/ai-balance-view";
import { readShopWallet, type ShopWalletEnv } from "../wallet/shop-wallet";

/** A shop that buys credits often has some amounts. The sums have all of them. */
const MOST_AMOUNTS = 10;

/** What the shop has left for Kiji AI. The owner and an admin see it. */
export const aiBalanceRead = defineRead({
  id: "ai_balance.read",
  title: { en: "Balance of Kiji AI", ja: "Kiji AI の残高" },
  description:
    "Read what the shop has left to pay for Kiji AI. leftMinor and totalMinor are whole yen for JPY and cents for USD. amounts has each part with something left: the free trial, the month of the plan, or credits that the shop bought, with the time when it ends. state low means that 80% is used. used_up means that Kiji AI starts no new answer, while the rest of Pantry continues. balance null means that Kiji AI is free for this shop now. Answers from the shop's own OpenAI, Anthropic or Google account take nothing from it. For who used it, and for what, call ai_use_read.",
  words: {
    en: "how much AI do we have left, Kiji AI balance, remaining AI credit, is our trial used up, when does Kiji AI stop, why did Sous Chef stop answering, do we still have AI money",
    ja: "AIの残高、Kiji AIはあとどれくらい使えますか、残りの金額、お試し分は残っていますか、Kiji AIが止まった理由、いつ使えなくなりますか",
  },
  role: "admin",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "ai_balance", id: "now" }),
  view: Type.Object({
    balance: orNull(
      Type.Object({
        state: oneOf(AI_BALANCE_STATES),
        currency: oneOf(AI_CURRENCIES),
        leftMinor: Type.Integer({ minimum: 0 }),
        totalMinor: Type.Integer({ minimum: 0 }),
        ...boundedList(
          "amounts",
          Type.Object({
            kind: oneOf(AI_AMOUNT_KINDS),
            leftMinor: Type.Integer({ minimum: 0 }),
            endsAt: orNull(ISO_TIME),
          }),
          MOST_AMOUNTS,
        ),
      }),
    ),
  }),
  run: async ({ env, scope, now }: ReadContext<ShopWalletEnv>) => {
    const wallet = await readShopWallet(env, scope, now);
    return wallet.ok
      ? { kind: "found", view: aiBalanceView(wallet.value) }
      : { kind: "unavailable" };
  },
});

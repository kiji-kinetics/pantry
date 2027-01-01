import {
  commerceActionTitle,
  formatCommerceActionAmount,
} from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { readPendingGovernedActions } from "@kiji-kinetics/control/worker/pending-governed-actions";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import {
  cardFact,
  firstCards,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";

export const commerceCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "governed_action",
    read: async (context, page) =>
      firstCards(
        roleReaches(context.member.role, "admin")
          ? ((await readPendingGovernedActions(
              context.env,
              readerOf(context),
            )) ?? [])
          : [],
        async ({ id, verb }) => {
          const path = `commerce/actions/${encodeURIComponent(id)}`;
          const action = await page(path, parseCommerceActionRecordResponse);
          if (action === null) return null;
          return {
            id,
            version: 1,
            title: {
              en: commerceActionTitle(verb, "en"),
              ja: commerceActionTitle(verb, "ja"),
            },
            facts: cardFact(
              { en: "Amount", ja: "金額" },
              action.amount === null
                ? null
                : formatCommerceActionAmount(action.amount, "en"),
            ),
            level: 4,
            heardBy: "person",
            allow: null,
            refuse: {
              path: `${path}/rejection`,
              body: { reason: "merchant_declined" },
            },
          };
        },
      ),
  },
];

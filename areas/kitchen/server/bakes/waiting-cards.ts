import type { Env } from "@kiji-kinetics/kernel/env";
import {
  allCards,
  cardFact,
  NO_CARDS,
  SAID_NO,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";

import { listBakeProposals } from "./records";
import { mayDecideBakes } from "./rules";

export const kitchenCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "bake_proposal",
    read: async ({ scope, member }) => {
      if (!mayDecideBakes(member.role)) return NO_CARDS;
      const proposals = await listBakeProposals(
        scope.database,
        scope.organisationId,
      );
      return allCards(
        proposals
          .filter(({ state }) => state === "open")
          .map(({ proposalId, productName, quantityPieces, oven }) => {
            const path = `bakes/proposals/${encodeURIComponent(proposalId)}/decision`;
            return {
              id: proposalId,
              version: 1,
              title: { en: "Start a bake", ja: "焼成を開始" },
              facts: [
                ...cardFact(
                  { en: "Product", ja: "商品" },
                  productName,
                  "written",
                ),
                ...cardFact(
                  { en: "Pieces", ja: "個数" },
                  String(quantityPieces),
                ),
                ...cardFact(
                  { en: "Oven", ja: "オーブン" },
                  oven?.name ?? null,
                  "written",
                ),
              ],
              level: 2,
              heardBy: "shop",
              allow:
                oven === null
                  ? null
                  : {
                      path,
                      body: { decision: "approve" },
                      done: {
                        en: "The bake is approved.",
                        ja: "焼成を承認しました。",
                      },
                    },
              refuse: { path, body: { decision: "reject", reason: SAID_NO } },
            };
          }),
      );
    },
  },
];

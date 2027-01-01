import {
  parseHeldOutputView,
  type HeldOutputSummary,
  type OperationWords,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import {
  cardFact,
  firstCards,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";

import {
  pendingPermissionRequests,
  readMissingPermissions,
} from "./routes/agent-permission-requests";
import { heldOutputSummaries } from "./routes/held-output-requests";

const ALLOW = { decision: "allow" } as const;
const DENY = { decision: "deny" } as const;

const REASONS: Readonly<Record<HeldOutputSummary["reason"], OperationWords>> = {
  private_source: {
    en: "it comes from a private source",
    ja: "非公開の情報を含むため",
  },
  outside_organisation: {
    en: "it goes outside the shop",
    ja: "社外に出るため",
  },
  outside_written: {
    en: "a person outside the shop wrote a part of it",
    ja: "社外の人が書いた内容を含むため",
  },
};

export const conversationCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "permission_request",
    read: async (context) => {
      const requests = await pendingPermissionRequests(readerOf(context));
      return firstCards(
        requests.filter(({ mayDecide }) => mayDecide),
        async ({ id, summary }) => {
          const missing = await readMissingPermissions(context.scope, id);
          const path = `access-control/permission-requests/${encodeURIComponent(id)}/decision`;
          return {
            id,
            version: 1,
            title: {
              en: "Give Sous Chef the rights that it asks for",
              ja: "Sous Chefが求める権限を許可",
            },
            facts: [
              ...cardFact(
                { en: "Rights", ja: "権限" },
                summary.itemLabels.join(", "),
              ),
              ...cardFact(
                { en: "For", ja: "依頼者" },
                summary.requesterName,
                "written",
              ),
            ],
            level: 3,
            heardBy: "person",
            allow:
              missing === null || missing.length > 0
                ? null
                : {
                    path,
                    body: ALLOW,
                    done: {
                      en: "Sous Chef has the rights now.",
                      ja: "Sous Chefに権限を付与しました。",
                    },
                  },
            refuse: { path, body: DENY },
          };
        },
      );
    },
  },
  {
    kind: "held_output",
    read: async (context, page) =>
      firstCards(
        await heldOutputSummaries(context.env, readerOf(context)),
        async ({ requestId, reason, destination, effect }) => {
          const path = `access-control/held-outputs/${encodeURIComponent(requestId)}`;
          const view = await page(path, parseHeldOutputView);
          if (view === null) return null;
          return {
            id: requestId,
            version: 1,
            title:
              effect === null
                ? {
                    en: "Send an answer that Pantry held back",
                    ja: "保留中の回答を送信",
                  }
                : {
                    en: "Do a step that Pantry held back",
                    ja: "保留中の操作を実行",
                  },
            facts: [
              ...cardFact({ en: "Step", ja: "操作" }, effect),
              ...cardFact({ en: "To", ja: "送信先" }, destination),
              ...cardFact(
                { en: "Held because", ja: "保留の理由" },
                REASONS[reason],
              ),
              ...cardFact({ en: "Text", ja: "内容" }, view.answer),
            ],
            level: 3,
            heardBy: "person",
            allow:
              view.answer === null
                ? null
                : {
                    path: `${path}/decision`,
                    body: ALLOW,
                    done: {
                      en: "Pantry sends the answer now.",
                      ja: "回答を送信します。",
                    },
                  },
            refuse: { path: `${path}/decision`, body: DENY },
          };
        },
      ),
  },
];

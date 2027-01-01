import {
  parseEmailOperationalPreviewResponse,
  parseEmailReplyPreviewResponse,
} from "@kiji-kinetics/control-api/portal/email-review";
import { parseWhatsAppReplyPreview } from "@kiji-kinetics/control-api/portal/whatsapp";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import {
  cardFact,
  firstCards,
  NO_CARDS,
  type WaitingCard,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";

import { isRecord } from "@kiji-kinetics/std";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";

import { listWhatsAppReplyProposalProjections } from "../data/whatsapp";
import { pendingEmailReviews } from "./pending-email-reviews";

const TO = { en: "To", ja: "宛先" } as const;
const TEXT = { en: "Text", ja: "本文" } as const;
const WHATSAPP_READ_LIMIT = 50;

const SENT = {
  en: "The message is sent.",
  ja: "メッセージを送信しました。",
} as const;

function messageCard(
  path: string,
  card: Pick<WaitingCard, "id" | "version" | "title" | "facts">,
  approval: Readonly<Record<string, unknown>>,
  sentOf: (answer: Readonly<Record<string, unknown>>) => unknown,
): WaitingCard {
  return {
    ...card,
    level: 3,
    heardBy: "person",
    allow: {
      path: `${path}/approve`,
      body: approval,
      done: SENT,
      isDone: (answer) => sentOf(answer) === "sent",
    },
    refuse: { path: `${path}/reject`, body: {} },
  };
}

export const inboxCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "email_review",
    read: async (context, page) =>
      firstCards(
        roleReaches(context.member.role, "admin")
          ? await pendingEmailReviews(readerOf(context))
          : [],
        async ({ id, message }) => {
          const reply = message === "gmail_reply";
          const path = `${reply ? "email-replies" : "email-operational"}/${encodeURIComponent(id)}`;
          const preview = reply
            ? await page(path, parseEmailReplyPreviewResponse)
            : await page(path, parseEmailOperationalPreviewResponse);
          if (preview?.kind !== "current") return null;
          const { to, subject, body, version, snapshotDigest } =
            preview.proposal;
          const card = messageCard(
            path,
            {
              id,
              version,
              title: reply
                ? { en: "Send an email reply", ja: "メールの返信を送信" }
                : { en: "Send a new email", ja: "新しいメールを送信" },
              facts: [
                ...cardFact(TO, to),
                ...cardFact({ en: "Subject", ja: "件名" }, subject, "written"),
                ...cardFact(TEXT, body),
              ],
            },
            { version, snapshotDigest, challenge: preview.challenge },
            (answer) => answer.kind,
          );
          return "target" in preview.proposal &&
            preview.proposal.target.kind === "self_test"
            ? { ...card, allow: null }
            : card;
        },
      ),
  },
  {
    kind: "whatsapp_reply",
    read: async ({ scope, member }, page) => {
      if (!roleReaches(member.role, "admin")) return NO_CARDS;
      const proposals = await listWhatsAppReplyProposalProjections({
        db: scope.database,
        organisationId: scope.organisationId,
        limit: WHATSAPP_READ_LIMIT,
      });
      return firstCards(
        proposals.filter(
          ({ lifecycleKind }) => lifecycleKind === "awaiting_approval",
        ),
        async ({ proposalId }) => {
          const path = `whatsapp-replies/${encodeURIComponent(proposalId)}`;
          const preview = await page(path, parseWhatsAppReplyPreview);
          if (preview?.kind !== "current") return null;
          const { customerWaId, body, version, bodyDigest } = preview.proposal;
          return messageCard(
            path,
            {
              id: proposalId,
              version,
              title: {
                en: "Send a WhatsApp reply",
                ja: "WhatsAppの返信を送信",
              },
              facts: [
                ...cardFact(TO, `+${customerWaId}`),
                ...cardFact(TEXT, body),
              ],
            },
            { version, bodyDigest },
            ({ result }) => (isRecord(result) ? result.kind : null),
          );
        },
      );
    },
  },
];

import type {
  InboxWhatsAppConversation,
  MailInboxMessage,
  MailInboxThreadMessage,
} from "@kiji-kinetics/control-api";
import { whatsappConversationTab } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  isRead,
  NOT_SAVED,
  ok,
  operationInput,
  refused,
  type DemoArea,
} from "./answers";
import { supplierName } from "./catalogue";
import { DAY, HOUR, MINUTE } from "./clock";
import { demoText } from "./language";

/*
 * The Inbox of the demo shop: one mailbox and one WhatsApp number. Each
 * address is an `.example` address, which nobody can own.
 */
const MAILBOX = "account_demo_gmail";
const SHOP_ADDRESS = "Demo Pâtisserie <hello@demo.example>";
const WHATSAPP = "account_demo_whatsapp";

type Thread = Readonly<{
  id: string;
  sender: string;
  address: string;
  subject: string;
  minutesAgo: number;
  unread: boolean;
  body: string;
  /** The reply that the agent drafted; a person sends it. */
  draft: string | null;
  answered: string | null;
}>;

const TEXT = demoText(
  defineMessages({
    en: {
      noMail: "There is no such mail.",
      noReply: "There is no such reply.",
      model: "Workspace model",
    },
    ja: {
      noMail: "このメールはありません。",
      noReply: "この返信はありません。",
      model: "ワークスペースのモデル",
    },
  }),
);

/** The mail of each thread, by the thread's ID. */
const MAIL = demoText(
  defineMessages({
    en: {
      thread_cups: {
        subject: "Cup delivery delayed to Friday",
        body: "Hello,\n\nThe 12 oz cups and lids will arrive on Friday morning and not on Thursday. Can you confirm that Friday works for you?\n\nOrizuru Packaging order desk",
        draft:
          "Hello,\n\nThank you for telling us. Friday morning works if the cups arrive before 10:00, because we have about two days of cups left. Please confirm the time and the quantity of 12 oz cups.\n\nDemo Pâtisserie",
      },
      thread_catering: {
        sender: "Office catering",
        subject: "60 financiers for Saturday",
        body: "Good morning,\n\nWe would like 60 financiers for a meeting on Saturday at 11:00: 30 houjicha and 30 matcha. Can you do it, and what is the price?\n\nOffice catering team",
        draft:
          "Good morning,\n\nYes, we can have 30 houjicha and 30 matcha financiers ready on Saturday at 10:30. The price is ¥18,600 with tax. We put them in six gift boxes and add a handwritten card.\n\nDemo Pâtisserie",
      },
      thread_matcha: {
        subject: "New price list for matcha from January",
        body: "Dear customer,\n\nFrom January the 500 g tin of ceremonial matcha costs ¥12,900 (now ¥12,200). Orders before 20 December keep the current price.\n\nAsagiri Tea",
      },
      thread_milk: {
        subject: "Order confirmation: milk and butter",
        body: "Your order is confirmed: 36 L whole milk and 10 kg cultured butter. Delivery tomorrow between 06:00 and 07:00.",
        answered:
          "Thank you. Please leave the delivery at the kitchen door.\n\nDemo Pâtisserie",
      },
      thread_gift: {
        sender: "Online customer",
        subject: "Gift box with a card",
        body: "Hi, can you add a birthday card to my order for Sunday?",
        answered:
          "Of course. We write the card by hand and put it in the box.\n\nDemo Pâtisserie",
      },
      thread_flour: {
        subject: "Invoice for November",
        body: "Please find the invoice for November: French T55 flour, almond flour and beet sugar. Payment is due in 30 days.",
      },
    },
    ja: {
      thread_cups: {
        subject: "カップの納品が金曜日に遅れます",
        body: "お世話になっております。\n\n12 oz のカップとふたは、木曜日ではなく金曜日の午前のお届けになります。金曜日で問題ないか、ご確認いただけますか。\n\n折鶴パッケージ 受注担当",
        draft:
          "お世話になっております。\n\nご連絡ありがとうございます。カップの残りが2日分ほどのため、10:00までに届くのであれば金曜日の午前で問題ありません。お届けの時間と、12 oz カップの数量をご確認ください。\n\nDemo Pâtisserie",
      },
      thread_catering: {
        sender: "オフィスケータリング",
        subject: "土曜日にフィナンシェ60個",
        body: "おはようございます。\n\n土曜日11:00の会議用に、フィナンシェを60個（ほうじ茶30個、抹茶30個）お願いしたいです。ご対応いただけますか。また、お値段はいくらでしょうか。\n\nオフィスケータリング担当",
        draft:
          "おはようございます。\n\nはい、ほうじ茶フィナンシェ30個と抹茶フィナンシェ30個を、土曜日の10:30までにご用意できます。お値段は税込¥18,600です。6つのギフト箱に詰めて、手書きのカードを添えます。\n\nDemo Pâtisserie",
      },
      thread_matcha: {
        subject: "1月からの抹茶の新しい価格表",
        body: "いつもご利用ありがとうございます。\n\n1月より、抹茶500 g缶の価格は¥12,900（現在¥12,200）になります。12月20日までのご注文は現在の価格のままです。\n\n朝霧製茶",
      },
      thread_milk: {
        subject: "ご注文の確認：牛乳とバター",
        body: "ご注文を承りました。牛乳36 Lと発酵バター10 kgです。明日の06:00から07:00の間にお届けします。",
        answered:
          "ありがとうございます。厨房の扉の前に置いてください。\n\nDemo Pâtisserie",
      },
      thread_gift: {
        sender: "オンラインのお客様",
        subject: "カード付きのギフト箱",
        body: "こんにちは。日曜日の注文に、誕生日のカードを付けていただけますか。",
        answered:
          "もちろんです。カードを手書きして、箱に入れてお渡しします。\n\nDemo Pâtisserie",
      },
      thread_flour: {
        subject: "11月分の請求書",
        body: "11月分の請求書をお送りします。フランス産T55小麦粉、アーモンドプードル、てんさい糖です。お支払い期限は30日後です。",
      },
    },
  }),
);

const THREADS: readonly Thread[] = [
  {
    id: "thread_cups",
    sender: supplierName("orizuru_packaging"),
    address: "orders@orizuru-packaging.example",
    subject: MAIL.thread_cups.subject,
    minutesAgo: 22,
    unread: true,
    body: MAIL.thread_cups.body,
    draft: MAIL.thread_cups.draft,
    answered: null,
  },
  {
    id: "thread_catering",
    sender: MAIL.thread_catering.sender,
    address: "events@office.example",
    subject: MAIL.thread_catering.subject,
    minutesAgo: 74,
    unread: true,
    body: MAIL.thread_catering.body,
    draft: MAIL.thread_catering.draft,
    answered: null,
  },
  {
    id: "thread_matcha",
    sender: supplierName("asagiri_tea"),
    address: "sales@asagiri-tea.example",
    subject: MAIL.thread_matcha.subject,
    minutesAgo: 190,
    unread: true,
    body: MAIL.thread_matcha.body,
    draft: null,
    answered: null,
  },
  {
    id: "thread_milk",
    sender: supplierName("hinata_dairy"),
    address: "orders@hinata-dairy.example",
    subject: MAIL.thread_milk.subject,
    minutesAgo: 320,
    unread: false,
    body: MAIL.thread_milk.body,
    draft: null,
    answered: MAIL.thread_milk.answered,
  },
  {
    id: "thread_gift",
    sender: MAIL.thread_gift.sender,
    address: "customer@mail.example",
    subject: MAIL.thread_gift.subject,
    minutesAgo: 1_510,
    unread: false,
    body: MAIL.thread_gift.body,
    draft: null,
    answered: MAIL.thread_gift.answered,
  },
  {
    id: "thread_flour",
    sender: supplierName("komorebi_mills"),
    address: "invoices@komorebi-mills.example",
    subject: MAIL.thread_flour.subject,
    minutesAgo: 2_980,
    unread: false,
    body: MAIL.thread_flour.body,
    draft: null,
    answered: null,
  },
];

/** What a person decided about a draft in this tab. */
const decided = new Map<string, "sent" | "rejected">();

function at(thread: Thread): number {
  return Date.now() - thread.minutesAgo * MINUTE;
}

function proposalOf(thread: Thread): string {
  return `proposal_${thread.id}`;
}

function caseOf(thread: Thread): string {
  return `case_${thread.id}`;
}

function message(thread: Thread): MailInboxMessage {
  return {
    messageId: `message_${thread.id}`,
    threadId: thread.id,
    from: `${thread.sender} <${thread.address}>`,
    subject: thread.subject,
    receivedAt: at(thread),
    unread: thread.unread,
  };
}

function threadMessages(thread: Thread): readonly MailInboxThreadMessage[] {
  const received = {
    ...message(thread),
    body: thread.body,
    attachmentNames: [],
  };
  const reply =
    thread.answered ??
    (decided.get(thread.id) === "rejected" ? null : thread.draft);
  return reply === null
    ? [received]
    : [
        received,
        {
          ...received,
          messageId: `reply_${thread.id}`,
          from: SHOP_ADDRESS,
          subject: `Re: ${thread.subject}`,
          receivedAt: at(thread) + 4 * MINUTE,
          unread: false,
          body: reply,
        },
      ];
}

function lifecycle(thread: Thread): "awaiting_approval" | "sent" | "rejected" {
  return decided.get(thread.id) ?? "awaiting_approval";
}

/** What the Needs you tab of the Inbox holds: emails to review, and chats. */
export function inboxWaiting(): Readonly<{ emails: number; chats: number }> {
  return {
    emails: THREADS.filter(
      (thread) =>
        thread.draft !== null && lifecycle(thread) === "awaiting_approval",
    ).length,
    chats: CHATS.filter(
      ({ state }) => whatsappConversationTab(state) === "needs",
    ).length,
  };
}

function reviews(): readonly object[] {
  return THREADS.filter((thread) => thread.draft !== null).map((thread) => ({
    kind: "gmail_reply",
    proposal_id: proposalOf(thread),
    integration_account_id: MAILBOX,
    case_id: caseOf(thread),
    version: 1,
    lifecycle_kind: lifecycle(thread),
    created_at: at(thread) + MINUTE,
    updated_at: at(thread) + MINUTE,
    backing: { kind: "gmail_draft", gmail_thread_id: thread.id },
    headline:
      lifecycle(thread) === "awaiting_approval"
        ? {
            sender_name: thread.sender,
            subject: thread.subject,
            received_at: at(thread),
          }
        : null,
  }));
}

function work(thread: Thread): object {
  if (thread.draft === null) return { kind: "unlinked" };
  const state = lifecycle(thread);
  return {
    kind: "linked",
    caseId: caseOf(thread),
    revision: 1,
    state: { kind: "waiting", reason: "approval" },
    assignments: [],
    replies: [
      {
        proposalId: proposalOf(thread),
        version: 1,
        createdAt: at(thread) + MINUTE,
        expiresAt: Date.now() + DAY,
        state:
          state === "sent"
            ? {
                kind: "sent",
                providerMessageId: `gmail_${thread.id}`,
                sentAt: Date.now(),
              }
            : { kind: state },
      },
    ],
    moreAssignments: false,
    moreReplies: false,
  };
}

function command(body: unknown): object | null {
  if (!isRecord(body)) return null;
  const found = THREADS.find((thread) => thread.id === body.threadId);
  switch (body.kind) {
    case "page": {
      const query = String(body.query ?? "").toLowerCase();
      return {
        kind: "page",
        messages: THREADS.filter((thread) =>
          `${thread.sender} ${thread.subject}`.toLowerCase().includes(query),
        ).map(message),
        nextCursor: null,
      };
    }
    case "spamPage":
    case "classifiedPage":
      return { kind: "page", messages: [], nextCursor: null };
    case "thread":
      return found === undefined
        ? null
        : {
            kind: "thread",
            threadId: found.id,
            messages: threadMessages(found),
          };
    case "work":
      return found === undefined
        ? null
        : { kind: "work", threadId: found.id, work: work(found) };
    default:
      return null;
  }
}

function reply(thread: Thread): object {
  return {
    kind: "current",
    proposal: {
      proposal_id: proposalOf(thread),
      version: 1,
      body_edited: false,
      to: thread.address,
      subject: `Re: ${thread.subject}`,
      gmail_thread_id: thread.id,
      body: thread.draft,
      snapshot_digest: "e".repeat(64),
      expires_at: Date.now() + DAY,
    },
    challenge: "demo-review-challenge",
    memory: [],
    sources: [],
  };
}

type Chat = Readonly<{
  caseId: string;
  customer: string;
  state: InboxWhatsAppConversation["state"];
  minutesAgo: number;
  messages: readonly (readonly ["inbound" | "outbound", string])[];
}>;

const CHAT = demoText(
  defineMessages({
    en: {
      pickup: {
        asked: "Hi! Is the hotcake financier still available today?",
        answer:
          "Yes, six are on the counter now. Shall we keep one for you until 18:00?",
        time: "Yes please, for 17:30.",
        done: "Done. Your pickup code is H-208. See you at 17:30.",
      },
      allergy: "Do the matcha financiers contain hazelnut?",
    },
    ja: {
      pickup: {
        asked: "こんにちは！ホットケーキフィナンシェは今日まだありますか？",
        answer:
          "はい、いま店頭に6個あります。18:00までお取り置きしましょうか？",
        time: "はい、17:30にお願いします。",
        done: "承りました。受け取り番号はH-208です。17:30にお待ちしています。",
      },
      allergy: "抹茶フィナンシェにヘーゼルナッツは入っていますか？",
    },
  }),
);

const CHATS: readonly Chat[] = [
  {
    caseId: "case_wa_pickup",
    customer: "810000000001",
    state: "agent_handled",
    minutesAgo: 12,
    messages: [
      ["inbound", CHAT.pickup.asked],
      ["outbound", CHAT.pickup.answer],
      ["inbound", CHAT.pickup.time],
      ["outbound", CHAT.pickup.done],
    ],
  },
  {
    caseId: "case_wa_allergy",
    customer: "810000000002",
    state: "no_reply_yet",
    minutesAgo: 31,
    messages: [["inbound", CHAT.allergy]],
  },
];

function conversation(chat: Chat): InboxWhatsAppConversation {
  return {
    integrationAccountId: WHATSAPP,
    caseId: chat.caseId,
    customerWaId: chat.customer,
    proposalId: null,
    preview: chat.messages.at(-1)?.[1] ?? null,
    ownership: "agent_active",
    state: chat.state,
    waitingSince: Date.now() - chat.minutesAgo * MINUTE,
    serviceWindowExpiresAt: Date.now() + 20 * HOUR,
  };
}

function whatsappCase(chat: Chat): object {
  return {
    case: {
      caseId: chat.caseId,
      integrationAccountId: WHATSAPP,
      customerWaId: chat.customer,
      ownership: { kind: "agent_active" },
      serviceWindowExpiresAt: Date.now() + 20 * HOUR,
      messages: chat.messages.map(([direction, text], index) => ({
        direction,
        occurredAt:
          Date.now() -
          (chat.minutesAgo + (chat.messages.length - index) * 2) * MINUTE,
        providerMessageId: `wamid.${chat.caseId}.${String(index)}`,
        text,
      })),
    },
  };
}

function mailboxAgent(): object {
  return {
    mailbox: {
      integration_account_id: MAILBOX,
      observed_address: "hello@demo.example",
      connection_lifecycle: "active",
      authorization: null,
      binding: {
        mailbox_binding_id: "binding_demo",
        current_revision: 1,
        installation_id: "installation_agent_purchasing",
        response_policy: "cue_routed",
      },
      policy: {
        kind: "enabled",
        policyVersion: 1,
        maxActiveCases: 5,
        maxMessagesPerHour: 30,
        dailyTokenBudget: 200_000,
        maxMessageBytes: 1_000_000,
        maxAttachmentBytes: 5_000_000,
      },
      runtime: {
        policy_version: 1,
        processing: { kind: "waiting" },
        accepted_history_id: "1001",
        watch_expires_at: null,
        usage: {
          active_cases: 2,
          admitted_last_hour: 1,
          tokens_reserved: 0,
          tokens_consumed: 0,
          next_evaluation_at: null,
        },
      },
    },
  };
}

export const inboxArea: DemoArea = (request) => {
  const { path, body } = request;
  if (path === "/mail-inbox") {
    if (isRead(request))
      return {
        status: 200,
        body: {
          kind: "accounts",
          accounts: [
            {
              integrationAccountId: MAILBOX,
              displayName: "hello@demo.example",
              access: "readable",
            },
          ],
        },
      };
    const result = command(body);
    return result === null
      ? refused("mail_inbox_not_found", TEXT.noMail, 404)
      : { status: 200, body: result };
  }
  const replyOf = /^\/email-replies\/([^/]+)(?:\/([a-z-]+))?$/u.exec(path);
  if (replyOf !== null) {
    const thread = THREADS.find(
      (found) => proposalOf(found) === decodeURIComponent(replyOf[1] ?? ""),
    );
    if (thread === undefined)
      return refused("email_reply_not_found", TEXT.noReply, 404);
    if (isRead(request)) return ok(reply(thread));
    if (replyOf[2] !== "approve" && replyOf[2] !== "reject") return NOT_SAVED;
    decided.set(thread.id, replyOf[2] === "approve" ? "sent" : "rejected");
    return ok({ kind: lifecycle(thread) });
  }
  if (/^\/agent-mailboxes\/[^/]+\/sender-links\/read$/u.test(path))
    return ok({ link: { supplier: null, revision: 0 } });
  // Check now is an operation (FND-12): the example mailbox has no new mail.
  const checked = operationInput(request, "agent_mailbox.check");
  if (checked !== null)
    return ok({
      outcome: { accountId: checked.accountId, result: "observed", at: null },
    });
  if (!isRead(request)) return null;
  if (path === "/inbox-conversations")
    return ok({
      email: { kind: "read", reviews: reviews(), unanswered: [] },
      whatsapp: {
        kind: "read",
        conversations: CHATS.map(conversation),
        truncated: false,
        refused: null,
      },
    });
  if (path === "/email-reviews") return ok({ reviews: reviews() });
  if (/^\/mail-inbox\/[^/]+\/organization$/u.test(path))
    return {
      status: 200,
      body: {
        rules: { kind: "empty", revision: 0, rules: [] },
        readiness: "ready",
        pending: 0,
        failed: 0,
        budgetPaused: 0,
        classifications: [],
      },
    };
  if (/^\/mail-inbox\/[^/]+\/assistant$/u.test(path))
    return {
      status: 200,
      body: {
        kind: "ready",
        model: TEXT.model,
        recipient: "openrouter",
        modelRouteDigest: "0".repeat(64),
      },
    };
  if (/^\/agent-mailboxes\/[^/]+$/u.test(path)) return ok(mailboxAgent());
  if (path === "/whatsapp-accounts")
    return ok({ application_configured: true, accounts: [] });
  const chat = CHATS.find(
    (found) => path === `/whatsapp-cases/${found.caseId}`,
  );
  return chat === undefined ? null : ok(whatsappCase(chat));
};

import { defineMessages } from "@kiji-kinetics/std/language";

/**
 * The labels of an email reply decision, one look in every place: the
 * mailbox page, the Inbox conversation and the draft card in a chat. A place
 * that can edit the draft shows Edit between them. This file is a public file
 * of the inbox area, so the chat surface can import it. A caller passes the
 * Portal's language: a contract reads no Portal state.
 */
export const EMAIL_REPLY_DECISION_TEXT = defineMessages({
  en: {
    decision: { sendLabel: "Approve and send", discardLabel: "Reject" },
    /** A self-test goes to the address of the person who approves it. */
    selfTestSendLabel: "Confirm this is my address and send self-test",
  },
  ja: {
    decision: { sendLabel: "承認して送信", discardLabel: "却下" },
    selfTestSendLabel: "自分のアドレスであることを確認してテストを送信",
  },
});

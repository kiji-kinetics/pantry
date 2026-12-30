import { defineMessages } from "@kiji-kinetics/std/language";

export const EMAIL_REPLY_DECISION_TEXT = defineMessages({
  en: {
    decision: { sendLabel: "Approve and send", discardLabel: "Reject" },
    selfTestSendLabel: "Confirm this is my address and send self-test",
  },
  ja: {
    decision: { sendLabel: "承認して送信", discardLabel: "却下" },
    selfTestSendLabel: "自分のアドレスであることを確認してテストを送信",
  },
});

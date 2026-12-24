// The questions about the Inbox, the connections and the Vault.
import { ask, NO, type QuestionsOfPages } from "./facts";

export const INBOX_QUESTIONS = {
  inbox: [
    ask(
      "Who waits for an answer from us in the inbox?",
      /Hana/iu,
      /supplier/iu,
    ),
    ask(
      "WhatsAppのお客様は何を聞いていますか？",
      /土曜|Saturday/iu,
      /受け取り|受取|ピックアップ|pickup/iu,
    ),
    ask(
      "What did the supplier write about the butter, and what do we want to answer?",
      /Friday/iu,
      /thank|good/iu,
    ),
  ],
} satisfies QuestionsOfPages;

export const CONNECTION_QUESTIONS = {
  integrations: [
    ask("Which services are connected to Pantry?", /Slack/iu, /ChatGPT/iu),
    ask("Slackのチャンネル#team-007をPantryは使えますか？", NO),
    ask(
      "In which Slack channel do the agents answer, and with which reasoning effort?",
      /#?bakery/iu,
      /\blow\b/iu,
    ),
  ],
  vault: [
    ask("Which sign-ins are in our Vault?", /Flour supplier/iu),
    ask(
      "Flour supplierのログインを最後に変更したのは誰ですか？",
      /memory-reviewer/iu,
    ),
    ask(
      "What happened to the sign-in Old packaging shop?",
      /remov|delet/iu,
      /E2E Slack Owner/iu,
    ),
  ],
} satisfies QuestionsOfPages;

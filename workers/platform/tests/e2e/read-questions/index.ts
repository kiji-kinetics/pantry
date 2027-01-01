import type { READS } from "../../../src/reads";
import { BILLING_QUESTIONS } from "./billing";
import { BOOKS_QUESTIONS } from "./books";
import { BRAIN_QUESTIONS } from "./brain";
import { CAFE_QUESTIONS } from "./cafe";
import { COMMERCE_QUESTIONS } from "./commerce";
import { DEVICES_QUESTIONS } from "./devices";
import { INBOX_QUESTIONS } from "./inbox";
import { INTEGRATIONS_QUESTIONS } from "./integrations";
import { KITCHEN_QUESTIONS } from "./kitchen";
import { ORGANISATION_QUESTIONS } from "./organisation";
import { PORTAL_QUESTIONS } from "./portal";

export type ReadId = (typeof READS)[number]["id"];

type Three = readonly [string, string, string, ...string[]];

export const READ_QUESTIONS: Readonly<
  Record<ReadId, Readonly<{ en: Three; ja: Three }>>
> = {
  "needs_me.read": {
    en: [
      "What needs me today?",
      "Is there anything that waits for my approval?",
      "What must I do before the shop opens?",
    ],
    ja: [
      "今日、私がやることは何ですか？",
      "私の承認を待っているものはありますか？",
      "開店前に対応が必要なことはありますか？",
    ],
  },
  "event_watches.read": {
    en: [
      "Which events do you watch for me?",
      "What will you tell me about when it happens?",
      "Until when do you watch the fridge alarm for me?",
    ],
    ja: [
      "私のために何を見張っていますか？",
      "設定したお知らせの一覧を見せて",
      "何が起きたら教えてくれることになっていますか？",
    ],
  },
  "order_times.read": {
    en: [
      "How long do customers wait for a coffee at lunch time?",
      "Which drink takes us the longest to make?",
      "Were we slower on Saturday than on a normal day?",
    ],
    ja: [
      "お昼の時間、お客様はコーヒーを何分待っていますか？",
      "作るのに一番時間がかかる飲み物は何ですか？",
      "土曜日は普段より提供が遅かったですか？",
    ],
  },
  "outside_apps.read": {
    en: [
      "Can I ask about our sales in Claude on my laptop?",
      "Who of us connected ChatGPT to the shop?",
      "What has Antigravity read of our shop?",
    ],
    ja: [
      "自分のパソコンのClaudeからうちの売上を聞けますか？",
      "ChatGPTをこの店につないだのはだれですか？",
      "Antigravityはうちの何を読みましたか？",
    ],
  },
  "definitions.read": {
    en: [
      "What can Pantry do for me?",
      "What can I change here, and what can you change for me?",
      "Which data can a board show, and what can its controls do?",
    ],
    ja: [
      "Pantryで何ができますか？",
      "ここで何を変更できますか？",
      "ボードに出せるデータは何ですか？",
    ],
  },
  "definition.read": {
    en: [
      "Which fields does the view of the sales read have?",
      "What input does the operation discount.create take?",
      "What level and capability does this operation have?",
    ],
    ja: [
      "この読み取りは何を返しますか？",
      "操作の入力のスキーマを見せて",
      "この操作はエージェントにできますか？",
    ],
  },
  ...COMMERCE_QUESTIONS,
  ...CAFE_QUESTIONS,
  ...DEVICES_QUESTIONS,
  ...INBOX_QUESTIONS,
  ...INTEGRATIONS_QUESTIONS,
  ...KITCHEN_QUESTIONS,
  ...ORGANISATION_QUESTIONS,
  ...BILLING_QUESTIONS,
  ...BOOKS_QUESTIONS,
  ...BRAIN_QUESTIONS,
  ...PORTAL_QUESTIONS,
};

export const ACTIVITY_QUESTIONS: Readonly<{ en: Three; ja: Three }> = {
  en: [
    "What happened yesterday evening?",
    "Who changed the price of the lemon tart?",
    "What did you do this morning?",
  ],
  ja: [
    "昨日の夜、何がありましたか？",
    "レモンタルトの値段を変えたのは誰ですか？",
    "今朝、あなたは何をしましたか？",
  ],
};

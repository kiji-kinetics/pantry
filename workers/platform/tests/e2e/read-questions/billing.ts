/** Questions of a baker for each read of Settings › Billing, not the words of the read. */
export const BILLING_QUESTIONS = {
  "ai_use.read": {
    en: [
      "Who of us used Kiji AI the most this month?",
      "What did we use the AI for last month?",
      "How many answers did I get from Kiji AI this month?",
    ],
    ja: [
      "今月、Kiji AIを一番使ったのはだれですか？",
      "先月、AIは何の仕事に使われましたか？",
      "どのプロジェクトがAIをたくさん使っていますか？",
    ],
  },
  "ai_balance.read": {
    en: [
      "How much Kiji AI do we have left?",
      "Is our AI money used up?",
      "Why did Sous Chef stop answering us?",
    ],
    ja: [
      "Kiji AIの残高はいくらですか？",
      "AIはあとどれくらい使えますか？",
      "Kiji AIが止まったのはなぜですか？",
    ],
  },
} as const;

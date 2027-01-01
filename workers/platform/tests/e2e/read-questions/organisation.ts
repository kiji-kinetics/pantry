export const ORGANISATION_QUESTIONS = {
  "organisation.read": {
    en: [
      "What do we still have to set up before we can start?",
      "Which Pantry plan does our organisation have?",
      "Is our organisation live or only a test?",
    ],
    ja: [
      "始める前に、まだ設定が必要なことは何ですか？",
      "うちの組織はどのプランを契約していますか？",
      "組織の初期設定はどこまで進んでいますか？",
    ],
  },
  "members.read": {
    en: [
      "Who is on our team in Pantry?",
      "Has Kenta accepted the invitation yet?",
      "Who is the owner here?",
    ],
    ja: [
      "Pantryを使っているスタッフはだれですか？",
      "健太さんへの招待はもう承認されましたか？",
      "この店のオーナーはだれですか？",
    ],
  },
  "access.read": {
    en: [
      "Who of us is allowed to approve a payout to a supplier?",
      "What is Mika allowed to do in Pantry?",
      "Which roles may change the menu?",
    ],
    ja: [
      "仕入先への支払いを承認する権限があるのはだれですか？",
      "美香さんはPantryで何ができますか？",
      "メニューを変える権限はどの役割にありますか？",
    ],
  },
  "access_reason.read": {
    en: [
      "Why may I not publish the menu?",
      "It says permission required. What do I need, and who can give it to me?",
      "Why was Mika refused at the payment to the supplier?",
    ],
    ja: [
      "なぜ私はメニューを公開できないのですか？",
      "権限が必要と出ました。だれに頼めばいいですか？",
      "美香さんが仕入先に支払おうとして拒否されたのはなぜですか？",
    ],
  },
  "ai_budget.read": {
    en: [
      "How many tokens may one run of the agent use?",
      "Is there a limit on how long an agent works on one job?",
      "Why did the agent stop in the middle because of a limit?",
    ],
    ja: [
      "エージェントは1回の実行で何トークンまで使えますか？",
      "エージェントの作業時間に上限はありますか？",
      "上限のためにエージェントが途中で止まったのはなぜですか？",
    ],
  },
  "agents.read": {
    en: [
      "Which agents work for our shop?",
      "Which agent starts by itself at five in the morning?",
      "Did somebody pause the purchasing agent?",
    ],
    ja: [
      "うちの店ではどのエージェントが働いていますか？",
      "朝5時に自動で始まるエージェントはどれですか？",
      "仕入れのエージェントは止められていますか？",
    ],
  },
  "agent.read": {
    en: [
      "What are the instructions of the purchasing agent?",
      "Who rewrote the instructions of the morning agent, and when?",
      "What did the old version of this agent say?",
    ],
    ja: [
      "仕入れのエージェントにはどんな指示を書いてありますか？",
      "朝のエージェントの指示を書き直したのはだれですか？",
      "このエージェントの前のバージョンの指示は何でしたか？",
    ],
  },
  "agent_skill.read": {
    en: [
      "What does the skill for the stock count tell the agents to do?",
      "Which of our agents use the delivery checklist?",
      "Read me the text of the purchasing playbook of the agents.",
    ],
    ja: [
      "在庫を数えるスキルには何と書いてありますか？",
      "配達チェックリストのスキルを使っているエージェントはどれですか？",
      "仕入れのスキルの全文を見せてください。",
    ],
  },
  "preferences.read": {
    en: [
      "Is my Pantry set to dark mode?",
      "Which language did I choose for Pantry?",
      "Do my recipes show the method?",
    ],
    ja: [
      "私のPantryはダークモードですか？",
      "私はどの言語を選んでいますか？",
      "画面の色の設定はどうなっていますか？",
    ],
  },
  "support_reference.read": {
    en: [
      "The page shows the number PANTRY-3f0c. What does it mean?",
      "I have a support reference from the failed Square connection. What went wrong?",
      "Can I try again, or must I call the support with this reference?",
    ],
    ja: [
      "画面にPANTRY-で始まる番号が出ました。これは何ですか？",
      "サポート用の参照番号があります。何が起きたのですか？",
      "Squareの接続に失敗して番号が出ました。もう一度試せますか？",
    ],
  },
} as const;

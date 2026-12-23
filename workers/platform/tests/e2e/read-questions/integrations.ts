/** Questions of a baker for each read of Integrations, not the words of the read. */
export const INTEGRATIONS_QUESTIONS = {
  "ai_models.read": {
    en: [
      "Is our ChatGPT account still signed in?",
      "Do you run on Claude or on ChatGPT here?",
      "How much of our ChatGPT plan have we used?",
    ],
    ja: [
      "ChatGPTのアカウントはまだサインインしていますか？",
      "ここではClaudeとChatGPTのどちらのAIを使っていますか？",
      "ChatGPTのプランはどのくらい使いましたか？",
    ],
  },
  "slack_routing.read": {
    en: [
      "In which Slack channels do you answer us?",
      "Who put you in the #kitchen channel?",
      "Is our Slack workspace shared with another shop?",
    ],
    ja: [
      "Slackのどのチャンネルで答えてくれますか？",
      "厨房のSlackチャンネルに追加したのはだれですか？",
      "Slackのワークスペースは他の店と共有ですか？",
    ],
  },
  "account_resources.read": {
    en: [
      "Which Square locations did Pantry find?",
      "Can the Slack app see the #orders channel?",
      "Which card readers belong to our Square account?",
    ],
    ja: [
      "Squareのアカウントにはどの店舗がありますか？",
      "Slackのアプリは注文のチャンネルを使えますか？",
      "Squareのカードリーダーは何台見つかりましたか？",
    ],
  },
  "vault_items.read": {
    en: [
      "Do we have a saved login for the flour supplier's website?",
      "When was the password of the packaging shop last changed?",
      "Do we keep our logins in 1Password or in Pantry?",
    ],
    ja: [
      "小麦粉の仕入先のサイトのログインは保存してありますか？",
      "包材店のパスワードを最後に変えたのはいつですか？",
      "ログイン情報は1PasswordとPantryのどちらに保存していますか？",
    ],
  },
  "vault_events.read": {
    en: [
      "Who removed the old login of the butter supplier from the vault?",
      "Did somebody change the vault this week?",
      "Who saved the new password for the flour mill?",
    ],
    ja: [
      "Vaultからバターの仕入先のログインを消したのはだれですか？",
      "今週、Vaultを変更した人はいますか？",
      "製粉所の新しいパスワードを保存したのはだれですか？",
    ],
  },
} as const;

/** Questions of a baker for each read of Inbox, not the words of the read. */
export const INBOX_QUESTIONS = {
  "inbox_conversations.read": {
    en: [
      "Which customers have we not replied to yet?",
      "Is there an email that still waits for our reply?",
      "Did the agent write a draft reply to somebody on WhatsApp?",
    ],
    ja: [
      "まだ返事をしていないお客様はいますか？",
      "返信を待っているメールはありますか？",
      "WhatsAppのお客様への返信の下書きはできていますか？",
    ],
  },
  "mailboxes.read": {
    en: [
      "Does the agent answer the mail of orders@ at the moment?",
      "Why has nobody answered new mail in our mailbox since yesterday?",
      "Which Gmail addresses are connected to the shop?",
    ],
    ja: [
      "今、注文用のメールボックスはエージェントが返信していますか？",
      "昨日から新しいメールに返信がないのはなぜですか？",
      "店につながっているGmailのアドレスはどれですか？",
    ],
  },
  "mail_rules.read": {
    en: [
      "Which labels does the agent put on our mail?",
      "What rules sort the incoming mail?",
      "Is the newsletter mail archived by a rule?",
    ],
    ja: [
      "エージェントはメールにどのラベルを付けていますか？",
      "届いたメールはどんなルールで整理されていますか？",
      "広告のメールは自動でアーカイブされますか？",
    ],
  },
  "mail_sender_supplier.read": {
    en: [
      "Is the address sales@flour-mill.example linked to one of our suppliers?",
      "Which supplier does this email sender belong to?",
      "Do we know the supplier behind this email address?",
    ],
    ja: [
      "このメールアドレスはどの仕入先のものですか？",
      "この送信者は仕入先に登録されていますか？",
      "sales@flour-mill.example は仕入先とつながっていますか？",
    ],
  },
  "whatsapp_accounts.read": {
    en: [
      "Does the agent answer our WhatsApp customers without me?",
      "On WhatsApp, which questions always wait for one of us?",
      "Which phone number do we use for WhatsApp?",
    ],
    ja: [
      "WhatsAppのお客様にはエージェントが自動で答えますか？",
      "WhatsAppで必ず人が答える質問は何ですか？",
      "WhatsAppで使っている電話番号はどれですか？",
    ],
  },
  "outgoing_emails.read": {
    en: [
      "Is there an email to a supplier that I must approve before it goes out?",
      "Was the email to the flour mill sent?",
      "Which emails did the agent write that still wait for a yes?",
    ],
    ja: [
      "送る前に私の承認が必要なメールはありますか？",
      "製粉所へのメールはもう送信されましたか？",
      "エージェントが書いて、まだ送っていないメールはどれですか？",
    ],
  },
} as const;

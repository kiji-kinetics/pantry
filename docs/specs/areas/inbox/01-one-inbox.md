# INB-01 — One Inbox

The Inbox of Kiji Pantry is one Portal page for customer conversations by email
(Gmail) and WhatsApp. A list stands on the left and one conversation on the right. Each
channel has an optional agent: no agent, an agent that drafts, or (on WhatsApp only) an
agent that answers. The mailbox agent drafts Gmail replies as reply proposals. A person
edits a proposal in a shared reply draft and approves the exact version that they see.
Each source is read under its own authority, with the person's live grants, and the page
stores nothing of a WhatsApp message. Pantry never sends an unconfirmed reply again.

## What it does

### The page

- The page has two panes. The list is 348 px wide (`--mail-list-width`) and the
  conversation takes the rest. Below 1159 px, the page shows the list or the
  conversation, one at a time. This layout is the one exception to the Portal rule of
  one list and a side drawer.
- The list head holds the search, the mailbox status menu, the agent setting (owner and
  admin only) and the processing menu. The channel filter (**All channels**, email,
  WhatsApp) shows only when a WhatsApp number is connected. The filter works in the
  Portal; the server always returns both sources.
- One list has three sections, each always open:
  - **Waiting for you**: email drafts that wait for approval, mail with no reply from a
    mailbox with no agent, and WhatsApp conversations that need a person. The longest
    wait is first.
  - **The agent answered**: WhatsApp conversations that the agent owns. It shows only
    when it has rows.
  - **Other mail**: the newest mail of the open mailbox that waits for nobody, one row
    for each thread. A thread that waits, or a thread with a decided draft and no newer
    mail, does not show again here.
- **Done**, **All mail** and **Spam** are views below the sections. Done lists the
  decided email drafts and the closed or person-answered WhatsApp conversations. All
  mail and Spam are pages of Gmail's own folders; a search shows its results in All
  mail. The agent reads nothing in Spam.
- The summary line counts what waits: "3 decisions need you. The oldest has waited …".
  A member who is not an owner or admin reads "3 conversations wait for an owner or an
  admin." Both counts hold the drafts, the waiting WhatsApp conversations and the mail
  with no reply.
- A row shows the sender, the wait time, one line of text, the channel and one state. An
  email row with no headline shows the thread's message from the loaded page, or "Reply
  draft".
- In a message, a web address shows as a short link: its host, with the whole address as
  the link's title (`linkedText` in `thread.tsx`).
- If one source fails, the list shows the other and one line: "Email could not load.
  Other channels still show here." The WhatsApp line is the same. If more WhatsApp
  conversations exist than the list shows, a line says so.
- After a send, the next conversation that waits for a person opens. Its decision buttons
  wait one second after its draft shows, so a second press on the same place sends no
  reply that nobody read (`openedByDecision` in `conversation.tsx`).

### An email conversation

- The pane shows the messages as bubbles, the "Sources" of a current draft,
  "Conversation details" and the reply box at the bottom. These sections are always
  open.
- A waiting draft fills the reply box as "Suggested reply", with the recipient. The
  actions are **Approve and send**, **Edit** and **Reject**. **Edit** opens the shared
  reply draft in the box, and **Save draft** makes the next proposal version.
- The claim trace marks each run of words that a record supports, with the numbers of
  its sources (`draftClaims` in `claim-trace.tsx`). Other words of a sentence that state
  a detail, such as a number, a day, a price or "free", show as unsourced.
- An owner or admin can select **Correct purchasing link** under a waiting draft. The
  `relationship` action previews a supplier or a purchase request, and `correct` links
  the draft to it as a new version.
- With no draft, an owner or admin writes the reply in a composer with a formatting
  toolbar and files. A sender such as `noreply@` gets the line "This sender does not
  take replies." in place of the reply box (`takesNoReplies`).
- If Gmail does not confirm a send, the pane says "Send not confirmed" and "Kiji Pantry
  does not retry it". An owner or admin can select **Check send state in Gmail**.
- When Google refuses the mailbox's sign-in, Other mail shows "Google refused the Gmail
  sign-in for …". An owner or admin gets a **Reconnect Gmail** link to Integrations.
  Another member is told to ask an owner or an admin.

### A WhatsApp conversation

- The pane reads the Case panel with its text. It shows the 24-hour window ("You can
  reply until the window closes …").
- A waiting proposal has **Approve and send**, **Edit** and **Reject**. **Edit** shows
  the body in a box with **Save draft** and **Close**.
- An owner or admin writes a reply when the Case is `human_owned`, `no_reply_yet` or
  `handoff_requested`, and no draft waits. One select asks for the operation
  `whatsapp_case.take_over` when the Case
  is not `human_owned`, and then `human-reply`.
- On an open conversation, an owner or admin has the menu "Conversation options":
  **Take over** (or **Return to agent** when the Case is `human_owned`) and **Close
  Case**.
- After a handoff, the pane says "The agent asked for a person: …" with the agent's
  reason. An open conversation shows "Kiji keeps WhatsApp text for up to 24 hours."
- When the window ends, the composer goes and the pane says "The 24-hour window has
  ended. WhatsApp does not allow a free reply now."
- A closed conversation shows the number and the times, with no text: "This
  conversation is closed. Kiji deleted its text. WhatsApp keeps the full history."
- If another person owns the Case, the send fails with `whatsapp_case_not_owned`, and
  the pane says "Another person owns this conversation. Ask them to return it."
- A send that Pantry stops says why (`notSentText`): Meta did not confirm it, the draft
  changed or expired, the 24-hour window ended, the conversation changed owner or
  closed, or the setup of the number changed. Only a send that can still work says
  "Try again".
- If the person cannot read a number, the list says "You cannot read this WhatsApp
  number yet." with **Request access**. That opens the access prompt in the page.

The state of a WhatsApp row comes from `whatsappConversationState`, in this order:

| State               | When                                                                                           | Section            |
| ------------------- | ---------------------------------------------------------------------------------------------- | ------------------ |
| `closed`            | The Case closed, or its window ended                                                           | Done               |
| `send_uncertain`    | The proposal is `send_indeterminate`                                                           | Waiting for you    |
| `reply_waiting`     | A proposal is `awaiting_approval` or `approved`                                                | Waiting for you    |
| `handoff_requested` | The agent asked for a person                                                                   | Waiting for you    |
| `person_replied`    | `human_owned`, and the business wrote last                                                     | Done               |
| `no_reply_yet`      | `human_owned` and the customer wrote last; or the customer wrote last and no agent reply comes | Waiting for you    |
| `agent_handled`     | Any other open Case                                                                            | The agent answered |

No agent reply comes when the mode is not `answer`, or when no agent turn is due. A turn
is due when the number is not paused and the Case waits for its next turn, or the turn
runs now (`agentWorks` of `readWhatsAppConversationHeads`). So a customer whose agent
turns ran out, or whose number paused, waits for a person.

### The agent setting

An owner or admin opens the sheet "How should the agent help?" from the list head.

| Setting       | Email                                                                                                  | WhatsApp                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| No agent      | The mailbox agent is off (`disable`). A person writes each reply.                                      | `off`: no agent turn. The fixed acknowledgement still goes.                                                 |
| Agent drafts  | The mailbox agent is on. Each reply is a draft for approval, with one exception (direct reply, below). | `draft`: an agent turn for each message. The reply stops at `awaiting_approval`. No acknowledgement goes.   |
| Agent answers | Not offered for email.                                                                                 | `answer`: a topic match starts a turn, and its reply goes at once. With no match, the acknowledgement goes. |

- In `answer`, the topics that always wait (`always_wait_topics`) are checked first. A
  match holds the reply for a person, as in `draft`. The default list is
  `WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS`: "allergy, allergies, allergic, allergen, nut,
  nuts, gluten". The list is at most 2,000 characters.
- The topic match (`decideWhatsAppCustomerMessage` in `whatsapp-case-processing.ts`)
  uses only the newest customer message, after normalization. First, each topic
  matches as a part of the text, so "nut" matches "minute". Then each topic word of 3
  or more letters that is not a stop word matches a whole word. It is not a meaning
  check. The always-wait check (`messageNamesTopic`) matches a one-word topic only as a
  whole word.
- In `draft` and in a held `answer` turn, the agent's instructions say that a person
  approves the reply.
- A number needs its agent turned on in Integrations first. The sheet changes the
  setting of a number that is on, with the operation `whatsapp_account.settings_set`.
- To turn the mailbox agent on from "No agent", the sheet opens the Turn on flow. That
  flow sends one operation, `agent_mailbox.turn_on`, with the terms that the person
  accepted.

### The mailbox agent

- Admitted Gmail mail starts a mailbox turn for its email Case
  (`processEmailThreadTurn`). The turn answers the newest admitted message, and a later
  message starts a later turn. The agent reads the Case and its text attachments.
  Before it chooses its outcome, it can put a supplier's bill in the books:
  `stage_supplier_bill` names an attachment of an admitted message of the turn's own
  mail (`mail-inbox/supplier-bills.ts`). A sender that the Inbox binds to a supplier
  (the sender link below, read with `readVerifiedMessageSender`) gives a bill of that
  supplier. For a sender with no link, the agent gives the supplier that the bill names
  (`supplier`: its T-number or its name), and Books finds it in the Supplier Directory;
  the row then says that the sender, with its address, is not linked to the supplier,
  and a person checks the supplier before the confirm. A bill that names no known
  supplier stages nothing, and the agent hears that a person can link the sender. A
  sender whose verification cannot be read stages nothing. The file must be a PDF or a
  JPEG, PNG or WebP image of at most 10 MB. The mailbox's content must reach the
  books: the label of the mailbox (from the grants that let people read it) must let
  the owner and the admins read it, as they read the books. The Inbox reads the file
  live from Gmail and gives it to Books through the port `booksInboxBills` of the Books
  contract; Books keeps the file as the document of a row that waits for a person
  (BKS-01, "A bill from the Inbox"). An eval turn and a turn with evidence of other
  mail stage nothing. A photo gets the one-time read of Books when the Organisation's
  model route has a review in `GMAIL_MODEL_REVIEWS`. The stage runs only inside a turn
  that the mailbox runs: no cron, alarm, poll or queue. It ends the turn with one
  outcome:
  - `email_reply_for_approval`: Pantry saves a Gmail draft and sends the fixed
    acknowledgement `HUMAN_REVIEW_ACKNOWLEDGEMENT`.
  - `email_reply_now`: a direct reply. It goes only when the sender is a verified
    contact and the turn read no commerce record and no evidence of another thread
    (`mailboxReplyDisposition` in `mail-inbox/direct-reply.ts`). Any other choice
    becomes a draft for approval, with the acknowledgement.
  - `email_no_reply`: for mail that needs no answer.
- Only a supplier contact of the same mailbox counts as verified (`verified-sender.ts`).
  So each reply to a customer waits for a person. An owner or admin links a sender to a
  supplier with **Link sender to a supplier** (`mail_sender_supplier.set`).
- Gmail reports new mail by a Pub/Sub push. **Refresh** also asks for the operation
  `agent_mailbox.check`, which reads the mailbox's history id and admits it as a push.
  Only an `enabled` mailbox accepts a check.
- A `draft_only` turn saves the draft with no acknowledgement. A `correction_learning`
  turn proposes a Memory from a person's correction (`propose_memory`, `no_memory`).
- Mailbox rules are Jev classifications (`mail-inbox/jev.ts`, model `jev-1.13.0`). The
  menu calls them "Review Inbox rules". The mail assistant proposes a rule or explains a
  saved classification. It has no tools.

### The steps that stop or repair an agent

Five steps are operations (FND-12, `server/operations/channel-agents.ts`). The Inbox and
the Integrations page send them with `requestOperation`, and the chat agent has each one
as a tool. An admin or the owner asks, and a person without that role is refused by the
gate (`organisation_role_insufficient`, 404). The capability is
`inbox.channel_agent.control`. When the agent asks, the person who asked answers one
card, which names the mailbox or the number in a value.

| Operation                   | Level | What it does                                                              |
| --------------------------- | ----: | ------------------------------------------------------------------------- |
| `agent_mailbox.turn_off`    |     2 | The agent of the mailbox reads no new mail and writes no reply            |
| `agent_mailbox.resume`      |     2 | A paused agent works again. It can skip the one message that is too large |
| `agent_mailbox.check`       |     2 | Asks Gmail for new mail now, and admits it as a push                      |
| `agent_mailbox.reconnect`   |     2 | Starts the mailbox again after its connection to Gmail broke              |
| `whatsapp_account.turn_off` |     2 | The agent of the number answers no customer and drafts no reply           |

- **None of these five gives an agent more to read or to send.** The steps that do are
  in the next section. The removal of a mailbox and of a number is not an operation: it
  also takes the access back at Google or at Meta, and it reports what is left there.
- **Turn off** stops the Connector first and then saves the policy
  `disabled_by_operator`, so the agent never works under a policy that says off. A
  second run finds the agent off and writes nothing. For a mailbox it also ends each
  acceptance of the model terms when no mailbox is on ("The model gate for Gmail").
- **Resume** needs a paused agent. `skipMessageId` is the message at which the agent
  paused because it or an attachment is too large (`pausedMessageId` of
  `mailboxes_read`); the Connector accepts no other message. The skipped message stays
  in Gmail. A second run finds the agent at work and answers that nothing changed.
- **Check** takes the id of its notification from the key of the call, so a second run
  of one call is the same check. The answer is `scheduled` with the time of the
  evaluation, or `observed`.
- **Reconnect** changes no setting and no limit. It keeps the cursor, so the next
  evaluation reads the mail of the outage. When Gmail can no longer give that mail
  (`gmail_history_expired`), the agent takes a new floor: the account is made active
  first, because the Connector gets the credential only for an active account, and it is
  as before when the Connector refuses. The sign-in at Google is a step of a person.
- A step whose Connector did not answer changed nothing and answers `unavailable`.

### The steps that put an agent to work

Six more steps are operations (`server/operations/mailbox-setup.ts`,
`whatsapp-setup.ts` and `sender-supplier.ts`). They have the same capability, the same
role and the same callers as the five above. A level 4 step needs a strong sign-in: the
passkey of the person (FND-06).

| Operation                       | Level | What it does                                                                       |
| ------------------------------- | ----: | ---------------------------------------------------------------------------------- |
| `agent_mailbox.turn_on`         |     4 | The agent, its rights, the accepted terms of the model and the policy, in one step |
| `agent_mailbox.limits_set`      |     4 | The five limits of a mailbox that is on. Null keeps a limit                        |
| `mail_sender_supplier.set`      |     2 | Links one mail address to a supplier, or removes the link                          |
| `whatsapp_account.turn_on`      |     4 | The number comes into use, with its agent and its settings, in one step            |
| `whatsapp_account.settings_set` |     4 | The agent, what it does, the topics, the first text and the limits. Null keeps     |
| `whatsapp_account.resume`       |     2 | A paused agent works again. It can skip the one message at which it paused         |

- **The card of a turn on shows each step**: the mailbox or the number, the agent, each
  permission that the shop allows now, the model with the recipients and the terms, and
  each limit that changes. The plan of the page (`GET …/setup`) and the card come from
  one function (`readMailboxSetup`, `mail-inbox/mailbox-setup.ts`).
- **The agent of a mailbox.** `agent` is null for the agent that the mailbox has, or
  else the first one of the shop. A shop with no agent gets a mail agent. A name or an
  id of `agents_read` or `mailboxes_read` chooses another one (`channel-agent.ts`).
- **The terms.** `acceptedModel` names the key source, the provider, the model and the
  address of the terms that the person accepted. The step refuses before any change when
  the shop must accept terms and the input has none (`mailbox_model_terms_needed`), or
  when they are not the terms of now. The chat agent tells the person the terms of
  `termsToAccept` and asks first, and the card names them again.
- **A turn on of a mailbox that is on** completes its setup, changes its agent or accepts
  the terms of a new model. With nothing to change it writes nothing.
- **The limits and the settings stay.** A turn on starts from the last limits of the
  mailbox and from the last settings of the number, not from the defaults. The defaults
  are for a mailbox or a number that had none.
- **The limits** have no form in the Portal. A person asks the chat agent for a change.
- **A sender link** is for a mailbox that the person may read (`authorizeMailSource`). It
  applies to new mail, and its undo gives the supplier of before. Another contact record
  that already verifies the address refuses the step.
- **The settings of a number** change only when the agent of the number is on
  (`whatsapp_account_off`). Each field that is null keeps its value, so a change of the
  limits keeps the mode and the topics. The undo gives the values of before, but not
  after a change of a text, because the record of the step holds no text.
- **The undo of a turn on is the turn off.** A turn off is final: a new turn on needs the
  sign-in of a person.

### The reply of a person, as an operation

The reply that a person writes to a mail thread is the operation `mail_reply.send`
(FND-12, `server/operations/mail-reply.ts`). The Inbox sends it with `requestOperation`,
and the chat agent has it as a tool.

| Part            | Rule                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------- |
| Who asks        | An admin or the owner, who may read the mailbox (`authorizeMailSource`). Level 2                    |
| Capability      | `inbox.mail_reply.send` for the step, and `email.reply.propose` for that one mailbox in the turn    |
| The recipient   | The newest message of the thread that the mailbox did not send. The caller gives no address         |
| A waiting draft | A reply draft that waits for review on the thread refuses the step (`mail_reply_draft_waits`)       |
| One message     | The Message-ID comes from the key of the call. A second run finds the first reply and sends nothing |

- **In the Inbox**, the press on Send is the decision, as before.
- **Through the agent**, nothing leaves before the person who asked reads the whole
  reply on one card and confirms it. The card shows the mailbox, the recipient, the
  subject and the reply, each as a value. The answer to the agent holds ids and a state,
  and no word of the reply or of the thread.
- **Only the person who asked gets the card.** It shows content of one mailbox, and
  another admin possibly may not read that mailbox. So a run with no person cannot ask
  for the step, and neither can a turn in an Organisation whose rule wants the approval
  of other people for it. For a reply that another person reviews, the agent saves a
  draft with `email_reply_propose`.
- **The exit check names the mailbox** (FND-12, "A step that sends"). A turn asks for
  the step only when its authority holds `email.reply.propose` for that mailbox. After
  the allow, the step runs with the mailbox rights of the person, as on the page: a
  mailbox that the person may not read answers as one that does not exist
  (`mail_reply_mailbox_missing`).
- **A send that Gmail does not confirm** is looked up by its Message-ID. If Gmail does
  not show it, the answer is the state `not_confirmed`. The receipt keeps that answer for
  the key, so the same call never sends a second time.
- Not operations: the WhatsApp reply of a person and the edit of a reply draft. The
  page route and the Slack tool of the WhatsApp reply have different rules for the role,
  for who owns the Case and for the words of the body, and one operation has one rule.
  The edit of a reply draft reads what the Session of its chat read, and a step that
  runs after an allow has no Session.

### The rules of a mailbox and the conversations, as operations

Six more steps of the Inbox are operations (FND-12, `server/operations/mail-rules.ts`
and `whatsapp-cases.ts`). The Inbox sends them with `requestOperation`, and the chat
agent has each one as a tool. An admin or the owner asks, and a person without that role
is refused by the gate (`organisation_role_insufficient`, 404). The capability is
`inbox.conversation.handle`. When the agent asks, the person who asked answers one card.

| Operation                       | Level | What it does                                                           |
| ------------------------------- | ----: | ---------------------------------------------------------------------- |
| `mail_rules.pause`              |     2 | The rules of the mailbox sort no new mail. Each saved result stays     |
| `mail_rules.resume`             |     2 | The rules that a person published sort new mail again                  |
| `mail_classification.correct`   |     2 | Sets the result of one rule for one message, with a person as source   |
| `whatsapp_case.take_over`       |     2 | The person who asks answers the conversation. The agent writes nothing |
| `whatsapp_case.return_to_agent` |     2 | The agent of the number answers the conversation again                 |
| `whatsapp_case.close`           |     2 | Closes the conversation. Kiji Pantry deletes its text                  |

- **The Connector makes each change**, as before: `manageMailOrganization` for the rules,
  and `takeOverWhatsAppCase`, `returnWhatsAppCaseToAgent` and `closeWhatsAppCase` for a
  conversation. An operation and its route never have two copies of a rule.
- **Only a person who may read the mailbox** gets a card or a change for its rules. The
  operation asks `authorizeMailSource` for the person who asks, and the Connector asks it
  again. A mailbox that the person may not read answers as one that does not exist
  (`mail_rules_mailbox_missing`).
- **The revision.** The page gives the revision of the rules that it showed
  (`expectedRevision`), and a change in between refuses the step (`mail_rules_changed`,
  409). The agent gives null, and the server takes the revision of now.
- **A pause and a resume** name the state after the step, so a second run writes nothing.
  A resume publishes no rule: it runs the rules that a person published with the consent
  of the page, and the Connector refuses it when the connection of the mailbox changed
  since then (`mail_rules_republish_required`) or the classifier is not ready
  (`mail_rules_classifier_not_ready`). Mail that came during the pause is not sorted.
- **A correction** answers with the result of before, so the same operation with that
  result takes it back. Its card names the rule by the words of the person who wrote it,
  in a value, and holds no word of the mail.
- **No step of a conversation sends a message.** A take over withdraws a reply draft of
  the agent that waits, and the person then writes in the Inbox. After a return, the agent
  answers as the setting of the number says. A close cannot be taken back. The card names
  the number of the shop and who answers before and after. It holds no word and no number
  of the customer.
- **What keeps its route:** the publication of rules and its preview (the consent of the
  page goes with them), the request to sort chosen mail, the mail assistant (it asks a
  model and saves nothing), the reply of a person by mail and by WhatsApp, and each
  approval of a reply.

### The model gate for Gmail

- Every connected shop provider can handle Gmail (`GMAIL_MODEL_REVIEWS`). Each entry
  names the route, the provider terms link, the recipients, the purpose
  `email_processing`, `reviewedAt` and `reviewExpiresAt`. Choice of provider and its
  terms belong to the shop.
- The list covers all connected shop routes plus Kiji AI:

  | Route                                                        | Recipients                                   |
  | ------------------------------------------------------------ | -------------------------------------------- |
  | Kiji AI, `google/gemini-4-hydrogen` and `moonshotai/kimi-k3` | OpenRouter and Google Vertex AI / OpenRouter |
  | OpenAI API key, `gpt-5.6-luna`                               | OpenAI                                       |
  | ChatGPT sign-in, `gpt-5.6-luna`                              | OpenAI                                       |
  | Anthropic API key, `claude-sonnet-5-5`                       | Anthropic                                    |
  | Claude sign-in, `claude-sonnet-5-5`                          | Anthropic                                    |
  | Gemini API key, `gemini-4-hydrogen`                          | Google                                       |

  A shop's own account runs mail on the default model of its chosen source.

- An owner or admin confirms sending new mail to the selected model with one checkbox
  above **Turn on**. It names the model, the recipients and the provider terms link. The
  acceptance is a part of `agent_mailbox.turn_on` and a row of `gmail_inference_eligibility`
  (`consent_reference`, `consented_at`, `consented_by_user_id`).
- Each mail turn reads the row against the list (`readGmailInferenceEligibility`). A new
  model, new terms, a route that leaves the list, an ended review or a withdrawn
  acceptance stops new mail (`gmail_inference_route_blocked`). The mailbox setup then
  asks for the terms of the present model. A reply turn that comes due meanwhile asks no
  model and tries again after 30 seconds, 2 minutes, 10 minutes, 1 hour and 6 hours;
  after that it stops, and the email stays in the Inbox for a person. A turn after the
  acceptance runs on the new model (`mailbox-model-change.test.ts`).
- People learn of the wait in two places. The mailbox read (`GET …/agent-mailboxes/:id`)
  carries `model`, and the Inbox agent line says **Waiting**: an owner or admin gets a
  **Mailbox settings** link to the acceptance, and other members read who must accept
  (`MailAgentState` `held`). The first reply turn that waits posts one card in the
  operations channel (`mail-model-notice.ts`): it names the mailbox address and the
  model, holds no mail content, and its button opens the mailbox settings. The email
  Connector records each card (`connector_email_model_notice`), so the channel hears of
  each wait once; a new model or a new review is a new wait. A shop with no operations
  channel sees the Inbox line only.
- An acceptance wakes each mailbox that is on (`wakeEmailReplyTurns`): its waiting
  reply turns run at once, not at their retry times. The first reply turn that may go
  to the model changes each open card of its mailbox to say that mail gets agent
  replies again, with no button. That is also true when the workspace went back to a
  model whose terms are accepted. With no waiting turn, the next mail changes the card.
- **Turn off** and **Remove** set `revoked_at` on each acceptance when no mailbox of
  the Organisation stays on.

### What an agent reads of the Inbox

An agent reads the Inbox for the person who asks (FND-12). Each read is open to a viewer,
keeps the check of its page, and gives its answer only to that person. The texts of a
sender are marked as written outside the shop. No read makes a Connector, sends a message
or opens an approval.

- `inbox_conversations_read` gives the conversations of the list read, over the mailboxes
  and the WhatsApp numbers that the person may open: who wrote, the state, the drafted
  reply and the wait. For each channel it says if a part is closed or did not answer. The
  page and the read use `mail-inbox/conversations.ts` and `whatsapp/conversations.ts`.
- `mailboxes_read` gives each mailbox with its agent, its limits, its use and why it
  paused, with the id of the message that is too large when that is the reason. A
  mailbox where no agent ever worked answers `none`. `termsToAccept` has the terms of
  the model that a person must accept first. It gives no mail.
- `mail_rules_read` gives the rules of one mailbox and how much mail waits for them.
- `mail_sender_supplier_read` gives the id of the supplier that an address is linked to.
- `whatsapp_accounts_read` gives each number with its agent, its mode, its topics, its
  limits, what the agent does now and why it paused. It gives no chat.
- `outgoing_emails_read` gives the emails that an agent wrote to a supplier or a customer:
  the record of the recipient, the state (for example `awaiting_approval` or `sent`) and
  the version. It leaves out the subject and the text, which a person reads in the Inbox.
- A mailbox or an email that the person may not open answers as one that does not exist.

## Contracts

- `packages/control-api/src/inbox.ts`: `inboxConversationsSchema` and
  `parseInboxConversations`, `whatsappConversationState`, `whatsappConversationTab`,
  `takesNoReplies`, `WhatsAppAgentMode`, `INBOX_PREVIEW_MAX` (200) and
  `WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS`. Email rows keep the wire items of
  `GET …/email-reviews`. `refused` is the permission prompt of the first unreadable
  number, typed as unknown.
- Other shapes in `packages/control-api/src/`: `mail-inbox.ts` (accounts, with access
  `readable` or `reconnect_required`), `email-review.ts`, `mail-reply.ts`,
  `mail-reply-document.ts`, `mail-organization.ts`, `mail-assistant.ts` and
  `portal/mail-agent.ts` (`MailAgentState`: `on`, `paused`, `off`).
- `packages/mail-reply-crdt` (protocol `mail_reply_sync.v1`) and
  `packages/inbox-control-api` (Portal frame parsers). `packages/email-draft-crdt` is
  the separate marketing email draft of a Slack thread.
- The agent changes that email draft with two operations (FND-12,
  `server/operations/email-draft.ts`). `email_draft.edit` replaces 1 to 20 exact
  passages of the subject, the preview text and the body in one call: either each
  change is made, or none. `email_draft.edit_undo` takes one such call back, and each
  later text of a person stays (FND-10). In a private chat and in a Slack thread, the
  person who asked allows one card for each call. The tool `email_draft_read` stays, and
  it reads the draft only in the Slack thread that an owner or an admin connected.
- The Portal: `areas/inbox/ui/features/mail-inbox/` (`route.tsx`, `conversation.tsx`,
  `whatsapp-conversation.tsx`, `reply-draft-editor.tsx`, `reply-composer.tsx`,
  `agent-sheet.tsx`, `turn-on-sheet.tsx`). `draft-sources.tsx` and `claim-trace.tsx`
  are in `areas/inbox/contract/ui/features/mail-inbox/`, because the chat draft cards
  show them too.
  `areas/integrations/ui/pages/whatsapp.tsx` keeps the number's connection, its agent, its
  settings and reconnect. It says that conversations and replies are in the Inbox.

Control routes under `/v1/control/organisations/:id/`:

| Route                                                                                               | Role                                         | Purpose                                                                                 |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `GET inbox-conversations`                                                                           | Viewer, then each source's grant             | The list (`mail-inbox/conversations.ts`)                                                |
| `GET mail-inbox`                                                                                    | Viewer; the grant sets each mailbox's access | The mailboxes                                                                           |
| `POST mail-inbox`                                                                                   | Viewer and the mailbox grant                 | A command: `work`, `reply`, `page` (a Gmail page), `decision` or `classifiedPage` (Jev) |
| `GET mail-inbox/:account/organization`, `GET`, `POST …/assistant`                                   | Viewer and the mailbox grant                 | Rules; the mail assistant                                                               |
| `POST mail-inbox/:account/organization`                                                             | Admin and the mailbox grant                  | Publish rules, preview them, sort chosen mail                                           |
| `GET email-reviews`                                                                                 | Viewer                                       | The draft queue; headlines only for readable mailboxes                                  |
| `GET email-replies/:id`                                                                             | Viewer and the mailbox grant                 | One draft, its sources and an approval challenge                                        |
| `POST email-replies/:id/{approve,reject,resolve,edit,relationship,correct,draft-save,draft-reload}` | Admin and the mailbox grant                  | Decide or change a draft                                                                |
| `GET email-replies/:id/draft/socket`                                                                | Viewer; the room checks the grant            | The shared reply draft                                                                  |
| `GET agent-mailboxes/:account`                                                                      | Viewer                                       | The mailbox agent state                                                                 |
| `GET agent-mailboxes/:account/setup`                                                                | Admin                                        | The setup plan                                                                          |
| `POST agent-mailboxes/:account/revoke`                                                              | Admin                                        | Remove the mailbox. Each other step is an operation                                     |
| `POST agent-mailboxes/:account/sender-links/read`                                                   | Viewer and the mailbox grant                 | The supplier of a sender                                                                |
| `GET email-operational/:id`                                                                         | Admin, or viewer and the mailbox grant       | One outbound mail that the agent proposes, and an approval challenge                    |
| `POST email-operational/:id/{approve,reject,edit,attest-present,attest-absent}`                     | Admin                                        | Decide or change the proposed mail                                                      |
| `GET whatsapp-cases/:id`, `GET whatsapp-replies/:id`                                                | Viewer and `whatsapp.support.read`           | The Case panel; one proposal                                                            |
| `POST whatsapp-cases/:id/human-reply`                                                               | Admin                                        | A person's reply. Take over, return and close are operations                            |
| `POST whatsapp-replies/:id/{approve,reject,edit,resolve}`                                           | Admin                                        | Decide a proposal                                                                       |
| `POST whatsapp-accounts/:account/revoke`                                                            | Admin                                        | Remove the connection. Each other step is an operation                                  |

The preview of an operational draft shows the recipient, the subject and the body
(`mayReadOperationalEmailDraft`). An owner or an admin reads it, because they decide
it. Another member needs a grant for the mailbox: on a full mailbox the read of a reply
draft (`authorizeMailSource`), on a send-only mailbox `email.operational.propose` on
that exact account. Any other member gets `email_operational_not_found` (404), as for
an unknown id. The chat approval card reads the same route.

The email reply actions (except `relationship`) and the WhatsApp actions replay their
receipt for the same `Idempotency-Key`. The person reply is an operation, and the gate
keeps its receipt.

**The list read.** `GET inbox-conversations` reads both sources at the same time and
returns `no-store` JSON.

- Email: up to 100 reviews (`EMAIL_REVIEW_LIMIT`), kept only for mailboxes that pass
  `authorizeMailSource`. Headlines come from Gmail for at most 10 waiting threads
  (`EMAIL_REPLY_HEADLINE_LIMIT`). For each mailbox with no agent, it reads the Gmail
  `INBOX` and lists up to 10 threads (`UNANSWERED_THREAD_LIMIT`). A thread lists when
  its newest message is not from the mailbox and its sender takes replies.
- WhatsApp: `{kind: "none"}` with no selected number. For each readable number, up to
  50 windows (`WHATSAPP_WINDOW_LIMIT`), open ones first, and `truncated` when more
  exist. `readWhatsAppConversationHeads` on the `ConnectorActor` decrypts the newest
  customer text of the open Cases (at most 200 characters, `WHATSAPP_PREVIEW_MAX`).
  The response is the only place that holds it. The read takes only the 100 newest
  WhatsApp reply proposals of the Organisation (`WHATSAPP_PROPOSAL_LIMIT`). A Case whose
  open proposal is older than those 100 gets its state with no proposal.

**Records.** The regional D1 baseline is
`workers/platform/migrations-regional/0001_current_schema.sql`:

| Table                                                                             | Holds                                                                                                                        |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `email_thread_case`, `email_message_receipt`                                      | The Case of a Gmail thread; each admitted message, with no text                                                              |
| `email_reply_proposal`                                                            | A copy of each reply proposal (`current_version`, `lifecycle_kind`)                                                          |
| `email_operational_proposal_projection`                                           | A copy of each outbound proposal                                                                                             |
| `mailbox_ingress_policy(_revision)`, `agent_mailbox_binding(_revision)`           | The mailbox agent setting (`enabled`, `disabled_by_operator`) and limits                                                     |
| `gmail_inference_eligibility`                                                     | The acceptance of a reviewed model route                                                                                     |
| `contact_endpoint_verification`                                                   | A verified contact endpoint (`verified`, `revoked`)                                                                          |
| `mail_classification`                                                             | Jev rule outcomes (`matched`, `not_matched`, `needs_review`)                                                                 |
| `whatsapp_case_conversation_window`                                               | Each Case: ownership (`agent_active`, `human_owned`), reason (`operator_takeover`, `agent_handoff`), window end, `closed_at` |
| `whatsapp_reply_proposal`, `whatsapp_message_receipt`, `whatsapp_delivery_status` | Proposal copies, message digests, Meta delivery states; no text                                                              |
| `whatsapp_ingress_policy(_revision)`                                              | Limits, topics, `agent_mode` (`off`, `draft`, `answer`; default `answer`), `always_wait_topics`                              |

- The Case Actor owns each email reply proposal (`case_email_proposal`,
  `EMAIL_REPLY_PROPOSAL_MACHINE`). D1 holds a copy. The Connector Actor holds the Gmail
  draft state (`connector_email_draft`) and the sources (`email_proposal_source`), as
  identities and fingerprints, not words.
- The Connector Actor holds the WhatsApp proposals (`connector_whatsapp_proposal`,
  `WHATSAPP_REPLY_PROPOSAL_MACHINE`) and the encrypted text of each open Case.
- The Organisation Actor holds the shared reply draft (`MailReplyDraftRooms`,
  `actors/mail-reply-draft.ts`): `mail_reply_draft`, `mail_reply_draft_author`,
  `mail_reply_draft_operation` and `mail_reply_draft_closed`.

**Lifecycles.**

- Email reply proposal: `draft_creation_indeterminate`, `awaiting_approval`,
  `approved`, `send_indeterminate`. The end states are `sent`,
  `operator_attested_present`, `operator_attested_absent`, `proposal_missing`,
  `invalidated`, `rejected`, `expired`, `superseded` and `revoked`.
- WhatsApp reply proposal: `awaiting_approval`, `sending`, `send_indeterminate`. The end
  states are `sent`, `rejected`, `expired`, `superseded`, `taken_over` and `revoked`.
  Only `awaiting_approval` and `sending` keep the body. From `sending`, a Meta accept
  gives `sent`. A Meta refusal gives `awaiting_approval` while the deadlines are open
  (`provider_rejected`), and `expired` after them. An unknown outcome or an ended send
  lease gives `send_indeterminate`.

**Approval of an email draft.** Approve sends `version`, `snapshotDigest` and an HMAC
`challenge` that binds the proposal, the version, the digest and the person.

1. The shared draft must be saved as exactly that version, with no unsaved text
   (`mailReplyDraftApproval`). Otherwise the result is `email_reply_draft_unsaved`.
2. `dispatchEmailReply` (`actors/connector-email-proposal.ts`) computes the digest again
   from the Gmail body. A difference gives `email_reply_approval_stale`.
3. The Message-ID is fixed for the proposal and version (`dispatchRfcMessageId`). The
   state becomes `send_indeterminate` before the send.
4. A send that Gmail does not confirm stays `send_indeterminate`. A later approve only
   looks for the Message-ID.

Reject refuses a reply that Pantry sent or tried to send (`email_reply_send_started`,
409). The Case then keeps its state.

**The shared reply draft.** The draft opens from the current Gmail version. An owner or
admin edits; another member with the mailbox grant reads. **Save draft**
(`saveMailReplyDraft`) makes version `currentVersion + 1` through the Connector. When
the draft has one author (`single_editor`), the save records a correction, if each
earlier version has its record. The mailbox agent then runs a `correction_learning`
turn on it. A save with more than one author (`shared`) records no correction. The
body limit is 20,000 characters
(`BODY_LIMIT`). The same rooms back the agent's `email_reply_draft_edit`.

**The person reply.** The operation takes the recipient from the thread, not from the
caller ("The reply of a person, as an operation" above). The body is plain text or a
formatted document. Files are at most 10 MiB together (`MAIL_REPLY_ATTACHMENT_BYTES`),
and a blocked file type is refused before the send.

**Agent tools.** The Portal chat agent's tools are in
`areas/inbox/server/agent-tools/channels/channels.ts` (family `channels`):

| Tool                          | Capability                    | Effect                                                             |
| ----------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| `email_mailbox_search`        | `email.mailbox.read`          | Read, at most 10 messages                                          |
| `email_reply_draft_read`      | `email.mailbox.read`          | Read the shared reply draft                                        |
| `email_reply_draft_edit`      | `email.reply.propose`         | Edit the shared reply draft                                        |
| `email_reply_propose`         | `email.reply.propose`         | Save a reply draft for approval; never sends                       |
| `email_operational_propose`   | `email.operational.propose`   | Propose new outbound mail                                          |
| `whatsapp_support_read`       | `whatsapp.support.read`       | Read up to 20 active Cases                                         |
| `whatsapp_support_reply_send` | `whatsapp.support.reply.send` | Send one reply; the body must appear verbatim in the Slack request |

The mailbox agent (`agent-tools/channels/mailbox-agent.ts`, host `agent_mailbox`) and
the WhatsApp agent (`whatsapp-agent.ts`: `whatsapp_case_read`,
`whatsapp_reply_propose`, `whatsapp_handoff_request`) have their own lists. They are not
in `registry.ts`. The capabilities are in
`foundation/authority/authorization/capability-catalogue.ts`; each needs
`scripts/capability-policy-backfill-sql.mjs`.

`whatsapp_support_reply_send` meets the exit check of a send to an outside person, with
the turn's label (FND-07). A turn that read text of another outside person, such as a
shared page, an email or another Case, asks the requester first. The request shows the
exact Case and body, and the customer gets nothing before the Allow.

## Rules and limits

| Action                                   | Viewer, operator                                    | Admin and owner             | Chat agent                   |
| ---------------------------------------- | --------------------------------------------------- | --------------------------- | ---------------------------- |
| See the list and the summary             | Yes                                                 | Yes                         | No list tool                 |
| Read a mailbox's mail and drafts         | With an `email.mailbox.read` grant on that mailbox  | With the grant              | `email_mailbox_search`       |
| Read WhatsApp text                       | With a `whatsapp.support.read` grant on that number | With the grant              | `whatsapp_support_read`      |
| Edit a shared draft                      | Read only                                           | Yes, with the mailbox grant | `email_reply_draft_edit`     |
| Approve, reject or save a draft          | No                                                  | Yes                         | No                           |
| Write and send a person's reply          | No                                                  | Yes                         | No                           |
| Take over, return, close a WhatsApp Case | No                                                  | Yes                         | No                           |
| Change the agent setting                 | No                                                  | Yes                         | Each step is an operation    |
| Accept the Gmail model terms             | No                                                  | Yes, with a strong sign-in  | It asks; the person signs in |

- A member without the role sees the draft with no actions.
- The baseline policy leaves `whatsapp.support.read` and the `email.*` capabilities
  off; `whatsapp.support.reply.send` is on.
- **Information flow.** `authorizeMailSource` checks the Gmail product
  (`full_mailbox_pilot`), the person's live grant on `email.mailbox.read` for the
  mailbox, and a label check for `conversation_delivery`. `authorizeWhatsAppSupportRead`
  does the same for `whatsapp.support.read` (scope `active_cases`). Both capabilities
  are in `OUTSIDE_WRITTEN_READ_CAPABILITIES`, so a read gives the label an outside
  writer. After it, an effect with a consequence asks the person who asked (FND-07).
- A WhatsApp reply stays bound to its Case. A send checks again the customer, the
  policy version, the credential and the binding. An agent reply needs `agent_active`
  and a person's reply needs `human_owned`.

| Time limit                         | Value                                                                                 | Constant                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| WhatsApp text and the reply window | 24 hours                                                                              | `WHATSAPP_SERVICE_WINDOW_MS`                                                         |
| WhatsApp proposal                  | 4 hours, and 15 minutes before the window ends                                        | `PROPOSAL_TTL_MS`, `SERVICE_WINDOW_SAFETY_MARGIN_MS` (`whatsapp-case-processing.ts`) |
| WhatsApp person reply              | 60 minutes                                                                            | `WHATSAPP_HUMAN_REPLY_TTL_MS`                                                        |
| WhatsApp send lease                | 60 s, then `send_indeterminate`                                                       | `WHATSAPP_SEND_ATTEMPT_LEASE_MS`                                                     |
| WhatsApp turn retry                | 60 s, 3 attempts                                                                      | `WHATSAPP_TURN_RETRY_MS`, `WHATSAPP_MAX_TURN_ATTEMPTS`                               |
| WhatsApp turns of one alarm        | 3, the oldest first; the next alarm takes the rest                                    | `WHATSAPP_TURNS_PER_ALARM`                                                           |
| WhatsApp turn tokens               | 60,000 for each turn, inside `daily_agent_token_budget`                               | `DEFAULT_TURN_TOKEN_ALLOWANCE`                                                       |
| Email proposal                     | 72 hours                                                                              | `PROPOSAL_TTL_MS` (`email-case-processing.ts`)                                       |
| Email turn tokens                  | 100,000 for each turn                                                                 | `DEFAULT_TURN_TOKEN_ALLOWANCE`                                                       |
| Email send check                   | 5 minutes after the last change; a pass that is late waits 1 hour after the last pass | `EMAIL_RESOLVE_GRACE_MS`, `EMAIL_MAINTENANCE_INTERVAL_MS` (`nextEmailMaintenanceAt`) |
| Gmail model review                 | 90 days (Kiji AI to 2027-02-20, own API keys to 2027-03-24)                           | `PAID_ROUTE_REVIEW`, `OWN_KEY_REVIEW`                                                |
| Shared draft membership check      | 30 s                                                                                  | `PARTICIPANT_CHECK_TTL_MS`                                                           |

- **WhatsApp text.** Pantry encrypts the text of each open Case in the Connector Actor
  and deletes text older than 24 hours. A close, the deadline sweep, a disable, a
  revoke or an erasure deletes it all. D1 keeps only digests and states. Pantry stores
  no customer name, so a row shows the number.
- **No automatic send again.** An unconfirmed email or WhatsApp send is never retried.
  An email check looks for the Message-ID in Gmail. A WhatsApp `send_indeterminate`
  pauses the number, and a person states if the message went (`resolve`).
- **When the daily WhatsApp budget ends,** the number pauses with `daily_token_budget`,
  and the operator gets one notice for that day. The turn of the Case waits for the end
  of the UTC day. Then the pause ends by itself (`endWhatsAppBudgetPause`), and the
  waiting turns run. A `resume` starts it sooner. A paused number wakes for no turn, and
  only the budget pause wakes at its end.
- **When the agent's turns fail,** the Case tries again after 60 s. After 3 attempts it
  stops, and the operator gets one notice, `turn_attempts_exhausted`, that says the
  agent could not answer. The next customer message starts new attempts.
- **Gmail sign-in refused.** On `invalid_grant`, the first read marks the account
  `reauth_required` (`provider_grant_refused`, `markIntegrationAccountReauthRequired`).
  The write changes only an `active` account with the `updated_at` that the read saw.
  Later reads ask Google no more. The Inbox lists the mailbox as `reconnect_required`
  for each person with its read grant. A reconnect in Integrations makes the account
  `active` again (`finalizeConnectedIntegrationAccount`), and the mail reads again.
- **Out of scope:** Slack, shop chat and commerce approvals in the list; a chat widget
  for a merchant's website; assignment to a teammate; messages outside the 24-hour
  window; "Agent answers" on email; a Gmail archive action and Gmail categories.
  WhatsApp sends text only, with no template path (`whatsapp/graph.ts`). The webhook
  marks each message that is not text `unsupported_message`.
- **Boundaries.** FND-03 owns Cases and Sessions. FND-07 owns labels and the outside
  writer rule. FND-10 owns the collaboration rooms of the shared draft. FND-09 owns the
  agent tool catalog. FND-04 owns model routes. FND-06 owns grants and the access
  prompt. INT-01 owns the Gmail and WhatsApp connections and mailbox setup. BRN-01 owns
  Memory and Evals. ORG-02 owns the Jev switches.

## Open work

- A person without the admin role sees no send request in place of **Approve and send**.
- The WhatsApp composer sends the operation `whatsapp_case.take_over` and then
  `human-reply`, as two requests, not one.
- Done does not list a person's own email reply; that thread stays in Other mail.
- The list has no merged cursor. Each source is bounded.
- The mail assistant needs a `mail_assistant_eligibility` row, and no product code
  writes one. Only patch scripts and a journey do.
- No route moves a Gmail reply to `approved` or `operator_attested_*`. A person cannot
  attest an unconfirmed Gmail reply.
- WhatsApp is deferred since 23 November 2026: Meta banned the owner's account, so no
  WhatsApp connect, webhook or live check runs until the owner has a working Meta business
  account.

## Sources

- Plan 83. Where it differs from the code, this spec
  follows the code. Its evidence in the archive:
  [the evidence report](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-83/report.md).
  Background: Plan 89 and
  [FND-07](../../foundation/07-information-flow.md). Plans 29, 32 and 40D are in
  [the archive](https://github.com/seams-tech/pantry-history/tree/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs).
- E2E journeys in `workers/platform/tests/e2e/`: `inbox-whatsapp.test.ts`,
  `mail-inbox.test.ts`, `mail-inbox-reconnect.test.ts`,
  `mail-reply-shared-draft.test.ts`, `mail-chat-reply-sources.test.ts`,
  `mailbox-setup.test.ts`, `mailbox-check-now.test.ts`, `mailbox-spam-rescue.test.ts`,
  `mailbox-sender-supplier-link.test.ts`, `reads-inbox.test.ts`,
  `outside-written-effect.test.ts`,
  `whatsapp-send-attempt.test.ts` and `whatsapp-erasure.test.ts`. The bills of a linked
  sender are in `books-purchases.test.ts` (BKS-01).
- Browser journeys in `scripts/mail-inbox/`: `verify-browser-one-inbox.js` and
  `verify-browser-claim-trace.js`.

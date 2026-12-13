# Plan 112 — Chat expiry, and chat history as a part of a plan

Status: phases 4 and 5 built on branch `plan-112-phase-4-5`, 13 December 2026; not
pushed, not released. Phase 3 is in production since 13 December 2026 (pantry `e839d161`), phase 2
since 12 December 2026 (pantry `adc19347`), and its proofs and two fixes since 13
December 2026 (pantry `14cf5ff3`). No plan has a rule yet.
Phase 1 done on 12 December 2026: the sizes and the prices below are measured
(see "Measured in production"). The facts are from `origin/dev` `074c91a59`. The owner decided the periods of the base rule on 11
December: 30 days with no activity, then 30 more days, then the delete. The owner also
decided the business model: a more expensive plan keeps the chats, as Slack does.

Owner: three parts. Conversations (`foundation/conversation`) gets the expiry rule and the
system delete. The Actor runtime (`foundation/actor-runtime`) gets a way to retire an erased
Actor. Tenancy (`foundation/tenancy`) gets the history field of a plan.

## Goal

A Portal chat that nobody uses leaves the chat list after 30 days and is deleted 30 days
later. A person keeps an important chat with a pin. A shop on a higher plan keeps each chat.
The data of a shop then stops at a fixed size on the base plan, and the history is a reason
to pay for the higher plan.

## Economics

The rate of use is an estimate: a busy shop has 10 staff, and each person starts 5 chats a
day, so 18,250 chats a year. Production has one test Organisation, so the rate cannot be
measured yet. The size of a chat is measured: about 1.6 MB, and 99% of it is outside D1
(see "Measured in production"). The costs below count only the part above the amounts
that the account includes.

- **Value.** The chat list stays short with no work of a person. The storage of a shop
  stops its growth. The higher plan gets a feature that costs almost nothing to give.
- **Shop cost.** None on the base plan. The price of the higher plan is a later decision
  (D2), because Pantry billing is closed in production today.
- **Platform cost today, with no expiry.** A busy shop adds about 26 GB of Durable Object
  storage, 2.6 GB of R2 and 180 MB of D1 each year. That is $5.40 more each month, for
  each year of history, and $5.23 of it is the storage of the Case and Session Actors.
- **Platform cost with the base rule.** A busy shop holds about 3,000 chats at each time:
  4.3 GB of Actor storage, $0.89 a month. With 7 + 7 days it is $0.21. The owner chose
  30 + 30, because a person who returns from two weeks of leave must find their chats.
- **Platform cost of the higher plan.** A kept chat that is older than 60 days goes cold
  (phase 4): its Actors are erased and its transcript moves to R2. One year of history of a
  busy shop is then about 180 MB of R2, $0.003 a month. Five years cost $0.02 a month.
  Without cold chats, each year of history costs $5.40 a month.
- **Build cost.** About 16 work days for phases 1 to 5. Phases 1 to 3 are 8 days and give
  the base rule.

## Why the growth matters

- **The storage of the Actors.** Each chat has one Case Actor and, on average, 1.6
  Session Actors. Together they store about 1.43 MB in Durable Object SQLite, which
  Cloudflare bills since January 2026. This is the cost that grows.
- **The database limit.** The text of each chat is one `state_json` value of at most
  960,000 bytes in the regional D1 of the cell. All Organisations of a cell share that
  database, and it holds 10 GB at most. A chat has about 9.8 kB there, so one cell holds
  about 56 years of a busy shop. With no expiry, 50 busy shops fill a cell in about one
  year.
- **The Actor count.** Each step of a chat request runs in a new Session Actor. A chat has
  2.6 Actors on average, so a busy shop adds about 47,000 Actors each year.
- **The daily file collection calls each Actor.** `collectOrganisationAttachments` reads the
  whole Actor registry of the Organisation. It calls each Case and Session Actor that is not
  `retired`, one after another, in one cron run. A run with 100,000 calls does not end in
  the time of a cron run. The run then gives `skipped`, and no old file is deleted.

## Rules

- **The expiry state is calculated, not stored.** A chat has a time of its last activity
  today (`last_activity_at`). The list read compares it with the clock. No job writes
  "archived" or "expires soon" to a row. The only write of the rule is the delete.
- **A pin keeps a chat.** A pin of one member keeps a shared chat for each member.
- **A message is activity. A read is not.** A person who opens an old chat sees its delete
  date and one button, **Keep**.
- **Work is never deleted.** A chat with a turn that runs, a permission prompt that waits,
  a queued message or an open approval does not expire.
- **A delete erases all of it.** The system delete uses the code of the delete by a person.
  It also retires the Actors, which the delete by a person does not do today.
- **Evidence stays.** A Memory, an approval and a started side Case keep the record that
  they cite, after the chat is deleted.
- **An idle Organisation costs nothing.** The rule adds no cron, no alarm and no poll. A
  daily pass that finds no chat past its date writes nothing.
- **Less is more.** The rule adds no settings page. The period comes from the plan.
- **Only Portal chats.** A Slack thread, an email thread and a WhatsApp conversation keep
  their rules. They hold the words of customers and need a decision of their own.

## Facts from the code

- **The tables** (regional D1). `portal_conversation` holds the Case, the access kind
  (`private`, `shared`, `workspace_canvas`), `state_json`, `updated_at` and
  `last_activity_at`. `portal_conversation_user` holds the personal state of one member:
  `lifecycle` (`active`, `archived`), `pinned_at`, `archived_at`, the read position and the
  draft. Thus the archive of today is personal. It is not a state of the chat.
- **The delete by a person** (`deleteArchivedChat` in
  `foundation/conversation/chat/deletion.ts`). Only the owner of the chat deletes it, and
  only when their own state is `archived`, the work is `ready` or `failed`, and no input
  waits. The delete erases each fork, empties each Session Actor of the Case with its R2
  objects (`erasePortalChatSession`), and deletes the `portal_conversation` row and the
  `case_project` row. A `portal_chat_deletion` row keeps the receipt.
- **How a Session is emptied.** `eraseActorContentSql` deletes the rows of each table, but
  keeps the tables and the indexes. The Session then writes its erasure record as a new
  storage key. The SQLite file can keep its size after a row delete. Other erases
  (`eraseUnregisteredState`, the discard of a quarantined Case) use `deleteAll()`, which
  removes the whole database.
- **What the delete leaves.** The Case Actor keeps its journal. The registry rows of the
  Case and of each Session stay `active`, so the daily collection still calls each one. The
  receipt row stays for all time.
- **The registry has no retire for an erased Actor.** `retireActorRegistryEntry` changes
  only an `exporting` row, for a move to another cell.
- **A system erase has a precedent.** The erase of a fork makes its own operation id
  (`erase_fork_<digest>`) and its own receipt row with no person's request.
- **The daily pass exists** (`runOrganisationDailyPass`). The `*/15` cron takes at most four
  Organisations whose last record is older than one day. After the file collection, it runs
  each step of `ORGANISATION_DAILY_STEPS`. A new daily job is one more step.
- **The plans** (`foundation/tenancy/plans.ts`). The catalogue has one plan, `beta`, with
  the Jev limits. A new plan is one entry and one D1 patch for the plan column.
- **Billing.** `organisation_billing_account` holds the Stripe subscription of an
  Organisation. Paid use is closed in production (ORG-02).
- **Books documents are safe.** The Books keep their own copy of each receipt photo and
  bill, under `books/<booksId>/<sha256>` in the bucket of the engine (Plan 110).
- **Memory evidence** names records of a Case. The Memory page reads the Case Actor
  (`readMetadata` in `areas/brain/server/memory/access.ts`) at each read of the evidence.
  An erased or missing Case shows the evidence as `unreadable`.
- **The Activity graph** reads the records of the Case Actor. The Activity list reads
  `case_project`, which the delete removes, so a deleted chat leaves the list.
- **A fork reads the Sessions.** `foundation/conversation/chat/forks.ts` resolves the
  Session Actors of the source chat at the time of the fork and copies their history into
  `portal_chat_fork.history_json`. A chat with erased Sessions has no source for a fork.
- **The chat tables have no index on the age.** `portal_conversation` has its primary key
  and two unique keys only. The list read orders by `last_activity_at` through a view. The
  two indexes of `portal_conversation_user` are for the pin and the archive order of one
  member.

## Measured in production

Read on 12 December 2026 from the Kiji account, read-only: `pantry-organisation-apac`
(D1), `pantry-archive-apac` (R2) and the Durable Object SQLite storage of 11 December.
Production has one Organisation, a test shop that is 10 days old. It has 9 Portal chats
from 5 days, 15 Cases and 24 Sessions. The sample is small: it gives the size of a chat,
not the rate of use.

| Store                              | Measured                                     | For each chat          |
| ---------------------------------- | -------------------------------------------- | ---------------------- |
| D1, `portal_conversation`          | 9 chats, 88,594 bytes; p50 6.9 kB, max 30 kB | 9.8 kB                 |
| D1, the whole regional database    | 3.3 MB (schema, menu, Organisation rows)     | not for each chat      |
| Durable Objects, `SessionDO`       | 17,360 kB for 24 Sessions: 723 kB each       | 1.16 MB (1.6 Sessions) |
| Durable Objects, `CaseDO`          | 3,612 kB for 15 Cases: 241 kB each           | 0.25 MB                |
| R2, `harness-checkpoints/`         | 21 objects, 2,118 kB: 88 kB for each Session | 0.14 MB                |
| Actors in the registry, all active | 15 Cases, 24 Sessions, 1 Connector, 1 Org    | 2.6                    |

- A chat is about 1.6 MB, and 99% of it is outside D1. The Session Actors are 74% of it,
  and 83% with their R2 checkpoints.
- A timeline entry is about 1.5 kB of `state_json`. The largest chat has 25 entries.
- No chat is pinned, archived, forked or deleted. Each chat is younger than 30 days.
- A part of the 723 kB of a Session is fixed: the tables and indexes of an empty Session.
  The size of that part is not measured. If it is large, the bytes of a chat follow the
  number of Sessions, not the number of messages, and a row delete frees little (see
  section 2).
- Not measured: the rate of use of real staff, the bytes of an empty and of an erased
  Session, and the Organisation-level growth of `OrganisationDO` (824 kB).

Prices, read on 12 December 2026 from the Cloudflare pages for Workers Paid:

| Item                         | Included each month | Price above it    |
| ---------------------------- | ------------------- | ----------------- |
| D1 storage                   | 5 GB                | $0.75 a GB-month  |
| D1 rows written              | 50 million          | $1.00 a million   |
| Durable Object SQLite stored | 5 GB-month          | $0.20 a GB-month  |
| Durable Object requests      | 1 million           | $0.15 a million   |
| R2 Standard storage          | 10 GB-month         | $0.015 a GB-month |

- D1: one database holds 10 GB, and Cloudflare does not raise it. A row holds 2 MB.
- Durable Objects: one object holds 10 GB. SQLite storage billing started in January 2026.
- R2: the price becomes $0.0185 a GB-month on 15 March 2027 for this account.
- The included amounts are for the whole account, not for one shop.

## Built in phase 2 (12 December 2026)

- **The rule is a setting of Kiji staff, not a code value.** The owner asked on 12
  December that platform admins set the expiry. Each plan has one row of
  `plan_chat_retention` in the global D1 (`list_days`, `old_days`), which a
  `support_admin` sets through `PUT /v1/control/operator/chat-retention`
  (`docs/runbooks/chat-retention.md`). A plan with no row keeps each chat, so the release
  deletes nothing until staff set a rule. This replaces the field `chatHistoryDays` of
  section 4 for the base rule; phase 3 adds only the Billing line.
- **`deleteAll()` is needed.** Measured in local workerd: a Session with one turn stores
  573 to 581 kB; the row erase of today leaves 462,848 B (80%); `deleteAll()` leaves
  4,096 B. A Case: 253,952 B, 208,896 B after the row erase, 4,096 B after
  `deleteAll()`. The erase therefore retires the registry rows and then removes the
  whole database of each Session and of the Case.
- **D6 default.** A delete by a person also empties the Case, as the expiry does. A Case
  that a Memory cites, that a started side Case names, or that waits for an approval
  that a person can still decide keeps its journal.
- The Portal: old chats leave the chat list and show in the archived view with the rule
  line, "Deleted on …" and **Keep**; an open old chat shows the same line. **Keep**
  restores and pins the chat in one change. The agent tool `keep_chat` does the same.
- Proof: `tests/e2e/chat-expiry.test.ts`, with the changes to `chat-shared-runtime` and
  `portal-chat-finalization` for the retired Actors and the Case of a deleted chat.
- Proof, added on 13 December: in `chat-expiry`, a shared chat that only another member
  pinned survives the pass, and the next file collection deletes the file of a deleted
  chat, its pointers and its prepared text, but keeps a file that a kept chat also
  names. This proof found a fault: the erase of a Session deleted the stored files of
  its messages at once, also a file that another chat named. The erase now leaves each
  file to the collection (FND-05).
- Found by the same proof, not in this plan, and fixed on 13 December: what a person
  said in a private chat entered the context of their later turns through the search,
  so the next turn of a shared chat ended with "This response includes context that
  cannot be shared with every project member." A search result now enters a Portal
  turn only when each reader of the chat may receive it (FND-05). Proof:
  `tests/e2e/chat-shared-private-context.test.ts`.
- The Billing line, cold chats and D3 stay in phases 3 to 5.

## Built in phase 3 (13 December 2026)

- **Settings › Billing shows the rule of the plan.** The billing view has
  `plan.chatHistory`: the two periods of the plan's row, or null when the plan keeps each
  chat. The page shows one row, "Chat history": "A chat with no message for 60 days is
  deleted. A pinned chat stays." or "Each chat stays.", in English and Japanese. The
  owner and the admins read it, as each row of the page.
- **The agent reads it.** `billing_account_read` gives the same view, and its description
  says what `chatHistory` means. The agent cannot change the rule.
- **The rule for a plan change waits for phase 4.** No code changes the plan of an
  Organisation today, and the catalogue has one plan, `beta`. A change of the rule of a
  plan already gives the whole notice (phase 2). Phase 4 adds the second plan; a move of an
  Organisation to a plan with a shorter history then needs the same notice, from the time
  of the move.
- Proof: `tests/e2e/chat-history-of-a-plan.test.ts`. Staff set 30 + 30 days, and the
  owner and the admin read it on Billing. Staff remove the rule: Billing and the chat page
  show that each chat stays, a chat with no message for 200 days is current again, the
  daily pass deletes no chat, and the owner still reads its answer. Staff set 7 + 7 days:
  the old chat gets the whole 7 days of notice, and the pass after the notice deletes it.
  The result is in `output/chat/history-of-a-plan.json`.

## Built in phase 4 (13 December 2026)

- **Cold chats.** A chat that stays, pinned or on a plan with no rule, goes cold after
  60 days with no message (a code value: the person sees no change). The daily step
  stores the history that the agent knows as one archive object, about 14 kB in the
  journey, and erases and retires the Case and Sessions, as a delete does. The chat gets
  a new Case, and its next turn inherits the stored history as the Session of a fork
  inherits its source (FND-03, "Cold chats").
- **Built differently from section 5.** The timeline stays in the chat row: it is 0.6%
  of the bytes of a chat, and each read of a chat uses it. The archive holds the
  history of the agent, which was in the Sessions. A cold chat stays forkable from each
  old answer, because a fork reads the stored history. The journal of the old Case goes
  unless a record cites it, so the Activity graph of a cold chat starts again.
- **The second plan.** The catalog has `plus` ("Plus"), with the Jev limits of Beta and no
  chat rule. No shop has it. Kiji staff move a shop with
  `PUT /v1/control/operator/organisations/{id}/plan`. The regional row of the
  Organisation is the record and keeps the time and the staff member of the move; the
  request copies them to the directory row. The rule of the new plan gives the whole
  old period as notice from the move.
- **Merged on the way.** The Actor erase of a chat moved from `chat/deletion.ts` to
  `chat/chat-actor-erasure.ts`, which the delete and the cold move share; it uses the
  placement guard of tenancy. The chat page journeys share their helpers in
  `tests/e2e/chat-page-support.ts`.
- Proof: `tests/e2e/chat-cold-history.test.ts` (cold, read, file kept, fork, continue,
  a second pass writes nothing, delete) and steps 5 and 6 of
  `tests/e2e/chat-history-of-a-plan.test.ts` (the move to Plus keeps a chat with no
  message for 200 days; the move back gives the whole notice). The results are in
  `output/chat/cold-history.json` and `output/chat/history-of-a-plan.json`.
- Release: `plan-112-phase-4-global-d1-patch.sql` and
  `plan-112-phase-4-regional-d1-patch.sql` first.

## Built in phase 5 (13 December 2026)

- **Hide, then delete (D3).** A rule may have `hiddenDays`. At the end of its old period
  an old chat is hidden, and it is deleted `hiddenDays` later. The daily pass writes
  `hidden_at`, and the one visibility view of the chats leaves a hidden chat out, so no
  list, search, read, turn, keep, fork or Activity view finds it. The archived view
  says "N older chats are hidden. A plan that keeps each chat shows them again.", and
  an old chat shows "Hidden on …". Billing and `billing_account_read` state the hidden
  period.
- **Shown again.** A move to Plus shows each hidden chat at the next daily pass. A move
  back gives the whole old period as notice before the chat is hidden again.
- **Cold while hidden.** A hidden chat goes cold after 60 days with no message, as any
  idle chat does, so a long hidden period costs one archive object for each chat.
- **Merged on the way.** The chat journeys share the daily pass, the rule, the plan
  move and the Billing read in `tests/e2e/chat-page-support.ts`.
- Proof: `tests/e2e/chat-hidden-history.test.ts` (hide, search, open, keep, cold while
  hidden, shown after the move to Plus, the notice after the move back, the delete).
  The result is in `output/chat/hidden-history.json`.
- Release: `plan-112-phase-5-global-d1-patch.sql` and
  `plan-112-phase-5-regional-d1-patch.sql`, after the phase 4 patches.

## Design

### 1. The three ages of a chat

The base rule of a plan is one number, `chatHistoryDays` (60 on the base plan). Half of it
is the time in the list.

| Age since the last message | State   | What a person sees                                       |
| -------------------------- | ------- | -------------------------------------------------------- |
| 0 to 30 days               | Current | The chat list, as today                                  |
| 30 to 60 days              | Old     | The archived view, with "Deleted on 14 January" and Keep |
| More than 60 days          | Deleted | Nothing. The daily pass erased it                        |

- A pinned chat, a workspace canvas chat and a chat with work are always current.
- **Keep** sets the pin of the person. A new message also makes the chat current.
- The old chats show in the archived view that exists. The view gets no new page and no
  new control: one line of text and one button for each old row.
- An open old chat shows the same line and button one time, above the timeline.
- The archive of a person stays as it is. It only moves a chat out of that person's list,
  and it does not change the age.

### 2. The system delete

- A new step of `ORGANISATION_DAILY_STEPS` reads the chats that are past the last day: one
  read by a new index on `(organisation_id, last_activity_at)`, with no pin of a member, no
  work and an access kind that is not `workspace_canvas`.
- One pass deletes at most 100 chats, oldest first. A larger number waits for the next day,
  so each run has an end.
- `deleteArchivedChat` becomes two admissions on one shared erase: the request of a person
  (the checks of today) and the expiry (the checks of this plan). The expiry uses the
  operation id `expire_<digest>` and the user id of the chat's owner for the receipt row.
- The shared erase gets three more steps, for both admissions:
  1. It empties the Case Actor, unless a record cites the Case (see section 3).
  2. It removes the whole SQLite database of each erased Actor with `deleteAll()`, if
     phase 2 shows that the row delete of today keeps the stored bytes. Most of the bytes
     of a chat are in its Sessions, so the expiry saves money only when this step frees
     them.
  3. It retires the registry rows of the Case and of its Sessions, through a new registry
     function for an Actor that is `active` and empty. The retired row is then the record
     of the erase, in place of the storage key of the Session. A repeated erase that finds
     a retired row is complete.
- The pass deletes a `portal_chat_deletion` receipt that is older than 90 days.
- **The first run.** No chat is deleted in the first 30 days after the release. In that
  time, each old chat shows its date, and the Portal shows one notice about the rule.

### 3. Evidence

- A Case that a Memory in use, an open approval or a started side Case cites keeps its
  Case Actor and its journal. Its transcript, its Sessions and its files go.
- The number of such Cases has a limit: a Memory cites at most 20 records.
- A journey proves that the evidence of a Memory opens after the delete of its chat.

### 4. The history of a plan

- Built differently in phases 2 and 3: the rule of a plan is a row that Kiji staff set,
  not the field `chatHistoryDays` of `OrganisationPlan`. A plan with no row keeps each chat.
- Settings › Billing shows one fact of the plan: the days of the rule, or that each chat
  stays.
- A change to a plan with a shorter history starts a new 30 days with no delete, as the
  first run does.

### 5. Cold chats (the higher plan)

A plan that keeps each chat as it is keeps its Case and Session Actors: about 1.43 MB of
Actor storage for each chat, $5.23 a month for each year of a busy shop. Thus a kept chat
goes cold at the age at which the base plan deletes it.

- The transcript moves to one R2 object of about 10 kB. The `portal_conversation` row keeps
  the title, the times and the key. The Sessions are erased and retired, as in a delete.
- A person opens a cold chat and reads it, with one more read from R2.
- A new message in a cold chat moves the transcript back. The new step runs in a new
  Session, which reads the Case journal, as each step does today.
- A fork reads the Sessions of its source today, and a cold chat has none. Phase 4 decides
  between a fork from the R2 transcript and no fork of a cold chat.
- A pinned chat on the base plan also goes cold at that age. A pin then costs R2 size, not
  Actor storage.

### 6. Hide, then delete (the Slack model)

Slack hides the old messages of a free workspace and shows them again after an upgrade. A
delete at 60 days gives no such moment: an upgrade keeps only the chats of the future.

- With cold chats, the base plan can hide a chat at 60 days and delete it at one year. The
  archived view then shows "12 older chats. Upgrade to read them."
- The cost is the R2 size of one year of cold chats: about $0.003 a month for a busy shop.
- This is decision D3. It needs phase 4.

### 7. The agent

- The chat agent gets one tool, to keep the chat that it runs in, for a request such as
  "keep this chat". It uses the pin of the person who asks.
- The agent reads the history rule of the plan through the billing read that exists.

## Cost of each tenant

The prices are in "Measured in production".

- **An idle Organisation, 30 days: $0 more.** The daily pass exists. The new step makes one
  indexed read, finds no chat, and writes nothing. It wakes no Actor.
- **A busy shop on the base plan.** The pass deletes about 50 chats a day. Each delete is
  about 5 Actor requests and about 15 row writes: 7,500 requests and 22,500 rows in 30
  days, which is $0.001 and less than the included rows. The storage that the deletes free
  saves about $4.50 a month for each year that the shop runs.
- **The file collection.** The retire of erased Actors lowers its calls from all Actors of
  all time to the Actors of the last 60 days: about 7,800 for a busy shop. See "Not in this
  plan".
- **No new cron, alarm, poll or queue.**

## Phases

1. **Measure and check** (1 day). DONE on 12 December 2026: see "Measured in production"
   and the facts about evidence, the Activity graph, forks and indexes.
2. **The base rule** (6 days). First, measure the stored bytes of an empty Session and of a
   Session after the erase of today, in local workerd. Then the index and its D1 patch. The
   calculated age in the list read. The old rows and **Keep** in the archived view and in
   an open chat, in English and Japanese. The daily step, the shared erase, the Case erase,
   `deleteAll()` if the measurement needs it, the registry retire and the receipt cleanup.
   The 30 days of notice. The agent tool. Correct FND-02, FND-03 and FND-05.
3. **The plan field** (1 day). DONE on 13 December 2026: the line in Settings › Billing
   and the agent's read. The rule for a plan change moved to phase 4.
4. **Cold chats** (6 days). DONE on 13 December 2026: the stored history, the read, the
   continuation, and the plan `plus` with no rule. No Organisation gets that plan
   before billing opens. The notice for a move of an Organisation to a plan with a
   shorter history.
5. **Hide, then delete** (2 days). DONE on 13 December 2026, by the default of D3. No
   plan has a hidden period yet: Kiji staff set `hiddenDays` with the rule.

Each phase is one release. Phase 2 needs the D1 patch on each bound database first.

## Proof

One E2E journey for each phase from 2, with the clock as an input and a file of the result.

- **Phase 2.** A shop has five chats that are 61 days old: one pinned by another member of
  a shared chat, one with a permission prompt that waits, one that a Memory cites, one with
  a file, and one plain chat. The daily pass runs. The members see the first two. The Memory
  opens its evidence. The next file collection deletes the file and calls no Actor of a
  deleted chat. The stored bytes of each erased Case and Session fall to almost 0. A second
  pass writes nothing.
- **Phase 2, cost.** The guard journey `tests/e2e/idle-tenant-cost.test.ts` stays green.
- **Phase 2, agent.** A chat journey: the agent keeps the chat on request, and the chat
  survives the pass.
- **Phase 3.** The same shop on a plan with no limit loses no chat. Built as
  `chat-history-of-a-plan` (see "Built in phase 3").
- **Phase 4.** A chat goes cold, a person reads it, a new message continues it, and the
  agent's answer uses a fact from the old part. Built as `chat-cold-history` and steps
  5 and 6 of `chat-history-of-a-plan` (see "Built in phase 4").
- **Phase 5.** An old chat is hidden, nothing finds it, a move to Plus shows it again, and
  the pass deletes it at the end of its hidden period. Built as `chat-hidden-history`
  (see "Built in phase 5").

## Decisions for the owner

### D1 — The periods of the base plan

Decided on 11 December 2026: 30 days in the list, then 30 days as an old chat.

### D2 — What the higher plan sells, and its price

Recommendation: the higher plan keeps each chat (`chatHistoryDays: null`). Decide the price
when Pantry billing opens. With cold chats, the platform cost is $0.003 a month for each
busy shop and year of history, so the price does not depend on the cost. Without cold chats
it is $5.40, so phase 4 must come before the plan is sold. Default: this recommendation.

### D3 — Delete or hide on the base plan

Recommendation: delete at 60 days in phase 2, because the Actor storage costs about $5 a
month for each year of a busy shop. Then hide for one year in phase 5, after cold chats
exist. The cost is $0.003 a month for a busy shop. The benefit is that an upgrade gives the
old chats back. Default: phase 5 is built after phase 4.

### D4 — The Organisations of today

Each Organisation has the plan `beta`. Recommendation: `beta` gets the base rule, with the
30 days of notice. Default: this recommendation.

### D5 — What counts as activity

Recommendation: only a message. A person who only reads an old chat uses **Keep**. The
other choice, each open of a chat, needs one row write for each open. Default: only a
message.

### D6 — The Case journal of a deleted chat

Today a delete by a person leaves the Case journal. Recommendation: the erase empties the
Case, unless a record cites it (section 3). A person who deletes a chat expects that its
text is gone. Default: this recommendation.

## Not in this plan

- **Slack, email and WhatsApp conversations.** They need a retention decision of their own.
- **The loop of the file collection.** It calls each Actor one after another in one cron
  run. With the base rule, a busy shop still has about 7,800 Actors. A separate plan must
  make the collection ask only the Actors that hold a file, or work in parts.
- **One Session for each step.** A finished step leaves an Actor that a later step does not
  use, and the Sessions with their checkpoints are 83% of the bytes of a chat. A release of
  that Actor at the end of its step lowers the storage and the Actor count of each chat,
  also of a pinned one. A fork reads the Sessions today, so the release needs another source
  for a fork. It touches FND-02 and FND-04 and needs its own plan.
- **A period that the owner of a shop sets.** The plan gives the period.
- **An export of old chats to a file.**

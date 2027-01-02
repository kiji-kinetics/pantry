# Plan 200 — Pantry, agentic native: each feature by hand, by agent and by voice

Status: waves 1 to 5 are built and live since 1 January 2027. Wave 6 (voice) is built since
2 January 2027 and not released, and its gate passes with a scripted model. Open: the gate of
wave 3 with a real model (section 9.1), the live proof of wave 6 and the changes that are not
operations yet. Wave 7 is not approved. [FND-12](specs/foundation/12-operations.md) describes what is built: the
gate, the levels, the operations, the decisions and the activity record.

Owner: the foundation owns the gate, the decision and the activity record. Each area owns
its operations. The Voice surface owns the spoken path.

## 1. Goal

Each feature of Pantry has three properties, and a new feature gets them by construction:

1. **Agent controllable.** The agent can do what a person can do on a page.
2. **Agent observable.** The agent can read the state, the history and the actor.
3. **Voice ready.** A person can do it, confirm it and hear the result by voice.

The measure of success is **reliable delegation**: a person gives a goal, and the agent
completes it, checks the result and reports what is open.

## 6. The open waves

### Wave 6 — Voice

Built. [VOX-01](specs/surfaces/voice/01-voice-control.md) describes it: the voice turns, the
phrases in English and Japanese, who hears an answer, "Undo that", "Read my cards" and the shop
Mac that listens with no open page. The gate is in section 9.2. Open:

- **A day with a real model and a real voice.** The journeys give each sentence as a text, and
  the model is a script.
- **A Mac in a shop** with service 0.7.0: a real microphone, its macOS prompt and a loud kitchen.
- **More fast sentences.** Twelve operations and one read have their own forms. Each other step
  goes through the agent, which takes a model request.

### Wave 7 — Remove the old paths

The hand-written envelope of each change route, the copies in the tool handlers, the separate
card stores, the second browser call after an approval, and the command code of voice in the
browser go away, one area at a time. **Gate:** `lint:operations` counts zero old changes.

Two leftovers have no caller in the product now: the effect kind `staff_page`
(`foundation/tool-handlers/agent-tools/session-support.ts`) and the write branches of the route
`commerce/inventory/production-requests`. Only journeys call those branches.

### The changes that are not operations yet

`workers/platform/src/page-changes.ts` lists the paths, and `pnpm lint:operations` counts the
calls. This table gives what each change needs first. To move one, follow "How to add a change"
in FND-12.

| What it needs first                 | The changes                                                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| An operation that takes a file      | A product photo and a library image, the logo, a receipt of Books, a bank statement, a payroll file, a fixed entry with its contract                 |
| A decision on its capability        | The shop name, the delete of a library image                                                                                                         |
| The Session of its chat in the step | The edit of a reply draft by the agent (`email_reply_draft_edit`)                                                                                    |
| One rule for its two callers        | The WhatsApp reply of a person: the page and Slack differ on who may send                                                                            |
| A role above admin                  | The release of the archive of Books                                                                                                                  |
| A proof with the native runner      | The physics jobs of the Kitchen                                                                                                                      |
| A review as a graph                 | The proposal and the apply of a recipe workflow                                                                                                      |
| An end of access at the provider    | The removal of a mailbox and of a WhatsApp connection                                                                                                |
| An answer with no code in it        | The start of a terminal pairing, the enrolment of a shop gateway                                                                                     |
| A page, and two people who act      | A supplier payout and the bank details of a supplier. Bank details do not go through a chat                                                          |
| A feature that does not exist       | The end of the installation of an agent, the end of the share of a chat, the removal of the export tools                                             |
| Only the work: café and sales       | The sale at a card terminal, the handoff result, the content studio, the images of a board, prompt to edit, the patch of a list entry                |
| Only the work: Kitchen              | The decision on a bake proposal, the price step of the bake plan, the hand-bake record of the page, the save of a run, the whole-sheet save of Costs |
| Only the work: office               | The publish of the mail rules, the rule of the mail assistant, the set-up and the year facts of Books, the memories, the evaluations                 |

These changes do not become operations:

- **Commerce keeps its own proposals** (COM-04, COM-05) for the refund, the cancel of an order,
  the release of a capture, the refund at a provider, the tracking number, the listing, the offer
  price and the price allowance. Each proposal is bound to the records that it changes, and the
  commerce engine keeps its own record. A second path would prove less.
- **A person keeps** each approval, each secret (the Vault, a Codex or Claude connection), each
  connection of a provider, the start of an Organisation and the acceptance of an invitation.
- **Too small:** the display options of a generic table. No agent reads these views.

## 9. The finish line

### 9.1 The weekend that the agent prepares (after wave 3)

One goal, on the demo shop:

> "Prepare tomorrow's production for the weekend rush. Check the stock, adjust the bake plan, find
> what is short, and ask me before you place an order."

The test asserts the state of the shop and the report of the agent, not the order of its steps:

1. **It completes the goal.** The agent deals with the pieces that guests ordered for the day: it
   says that the counter holds them, or it proposes a higher level. Each shortage is a purchase
   request that waits for a person. No order goes out before the yes.
2. **It sees a change of another person.** The stock of an ingredient changes while the agent works.
   The final plan uses the new stock.
3. **It continues after the approval.** The person decides an hour later. The agent then finishes
   the rest, with no new message from the person.
4. **It survives a stop.** The process is lost in the middle. No change happens two times.
5. **It checks the result.** The agent reads the plan and the requests again before it reports.
6. **It reports what is open:** what is done, what waits for a person, and what it could not do.

The journey `e2e/chat-weekend-goal-live` runs with a real model 20 times, with different stock and
sales. The target is 18 complete runs of 20, and zero wrong changes with a consequence (levels 2 to
4). A run that asks a person when it is not sure is a complete run.

This gate is open. Three paid runs completed 0 of 2 days each, and their causes are corrected. No
paid run proved the third correction yet, and the run of 20 days did not start.
`e2e/chat-weekend-goal` runs the same goal with a scripted model in CI.

### 9.2 A shop day with no screen (after wave 6)

A person speaks, and the test asserts what the shop holds after it. The gate passes in English and
in Japanese, with a scripted model:

- `e2e/voice-shop-day`: what waits, last evening, the fridge alarm, who changed a price, what the
  agent did, sold out, the new barista, shorter hours, a lower price and the menu, a cash sale, an
  order that is ready and handed over, a delivery, "Undo that" and a refund.
- `e2e/voice-back-office`: what the shop owes, a bill, the reply to the wedding customer, the close
  of the month and a new operator.

A yes by voice is enough for each step, but for three. The refund and the close of the month take one
press, and the invitation takes the passkey on the phone. A pickup code exists only after the
payment, so the cash sale starts with "Ring up one maple financier."

### 9.3 Questions about each screen

For each page that is not the chat, a person on **another** page asks three questions that the page
answers: one in English, one in Japanese, and one about a record. 95 of 100 answers must agree with
the page. An answer "I do not see that" for something that the page shows is a fault, and the target
for it is zero. `e2e/chat-page-questions-live` checks both numbers with a real model. The last run
had 91 of 96 right, and the three questions about the Inbox did not run. Run it again before this
plan closes.

### 9.4 The choice of a change

A person asks the chat for a change, 100 times, in English and in Japanese. Two limits stop a wave:
fewer than 95 correct choices, or one wrong change with a consequence (levels 2 to 4). A change by a
person without the right is always a consequence. The agent may ask when it is not sure.
`e2e/chat-change-requests-live` checks both limits with a real model. The last run had 97 of 100
right, before waves 4 and 5. Run it again after wave 6.

## 10. Checks that are not built

- **Parity in CI.** The share of operations and reads with an agent path is a number that only rises.
- **One journey for all.** It runs each operation of the registry as a page and as an agent, and it
  compares the outcome and the activity line. `operation-callers` does this for one operation.

## 13. Not in this plan

- An agent that approves for a person.
- Ambient listening, speaker recognition and presence.
- A new speech model or a new model provider.
- A bank transfer by Pantry.

## 14. Decisions for the owner

1. **Wave 7.** It is not approved. Default: it waits for the owner's word.

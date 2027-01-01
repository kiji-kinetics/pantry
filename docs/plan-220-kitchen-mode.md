# Plan 220 — Kitchen mode: one decision at a time on a wall screen

Status: proposed, 30 December 2026. The owner saw the mocks and the prototype the same day
and asked for this plan. Phases 1 to 4 and Undo are built (31 December 2026), and phases 5
and 6 too (1 January 2027). Phases 1 and 2 are released since 31 December 2026. Where the
build changed the design, the text says "Built:". The facts are from `dev` `bef0a4cc2`.

Owner: the Portal surface (`surfaces/portal`) owns the screen. The foundation
(`foundation/operations`, `foundation/ui`) owns the decision, its signal and the shared
parts of a wall screen. The Voice surface (`surfaces/voice`) owns the spoken path.
Follows: [Plan 200](plan-200-agentic-native.md) (the operation, the decision, "what needs
me") and [Plan 97](plan-97-kitchen-order-screen.md) (the first wall screen).
Mock: [Kitchen mode](https://claude.ai/artifact/RMu3G5fVy6Nk55dX7nZhdk), six boards for an
11-inch tablet in landscape. Board 6 is a prototype that a person can tap through.

## Goal

A baker has dough on both hands. The Portal is made for a person at a desk: a sidebar, a
thread list, a composer, rows with small buttons. On a wall in the kitchen this costs a
walk, a wash and a minute for each touch.

Kitchen mode is a second view of the same shop for a wall screen. Its unit is **one
decision**, not a thread:

1. **Quiet.** The screen shows the shop at a glance and says "Nothing needs you now."
2. **One decision.** A decision that waits fills the screen. Two large buttons answer it,
   and a spoken phrase does the same. **Later** puts it aside.
3. **Spoken command.** A person asks by voice. The first two sentences of the answer fill
   the screen.

The order of input is: no input, then voice, then one large tap. Nobody types. The screen
has no sidebar, no thread list and no composer. Each chat stays in the Portal as history
for the desk.

The measure: on one shift, count the touches and the walks to a screen. The target is one
touch or one sentence for each decision, and none for a question.

## Economics

- **Shop value.** Each decision that the baker answers from the bench saves the second
  walk to the screen (Plan 200, section 2). An agent that asks at the correct time, on a
  screen that the baker can read from 3 m, gets an answer in seconds. Today its card waits
  in a chat that nobody opens during a shift.
- **Shop cost.** None for the software. The shop needs a tablet on the wall. The kitchen
  order screen of Plan 97 uses the same kind of tablet. Each gadget is optional (see "Not
  in this plan").
- **Platform cost.** An idle shop costs $0. A wall screen that is on day and night costs
  about USD 0.2 in a month (see "Cost for one shop for 30 days").

## Facts from the code

1. **The decisions have one read.** `GET …/decisions` gives each decision that waits for
   the reader (`PendingDecision`, `packages/control-api/src/pending-decisions.ts`). The
   kind `operation` holds a title, the facts (a value before and after), the level, a
   digest and `expiresAt`. A decision lives 1 hour when the person who asked decides, and
   24 hours when each person with the role decides (FND-12).
2. **Today shows them as cards.** `WaitingOperations`
   (`surfaces/portal/ui/features/operation-decisions/waiting-operations.tsx`, 51 lines)
   lists each `OperationCard` (220 lines). The button of a card names the change, and
   **Don't change it** refuses it. The card reads the list once, when the page opens. It
   has no timed read and no signal, so a new decision shows after a reload.
3. **A card has no picture and no subject.** An operation names its record
   (`OperationSubject`, a type and an id), but `PendingOperation` does not carry it.
4. **The answer gives a sentence.** `answerOperationCard` returns the words of the outcome
   or of the refusal. The card shows them.
5. **A phrase decides level 2 at most** (`HIGHEST_SPOKEN_LEVEL`). `VoiceApprovalLine`
   draws the phrase on a card. A tap on a page decides the levels 1 to 3, when the role of
   the person permits it. No code knows that a device is shared.
6. **"What needs me" counts the other work.** `needs_me.read` gives 16 kinds with a count
   and a page (`packages/control-api/src/portal/needs-me.ts`). Today lists seven of them.
7. **Today has the glance tiles.** `GlanceStrip` and `GlanceTile`
   (`foundation/ui/charts.tsx`) draw them, "for a look from across the room" (PRT-01).
8. **A wall screen exists.** The kitchen order screen (Plan 97) has the full screen, the
   screen that does not sleep and the sound in `useKitchenDevice`
   (`areas/cafe/ui/features/order-queue/kitchen-device.ts`, 96 lines). Its signal is a
   hibernatable socket of the Organisation Actor that carries no data
   (`ORDER_QUEUE_SOCKETS`, `SignalSocket`): the page reads at each signal and every
   60 seconds.
9. **Voice has a page session.** `voiceSessionFor(organisationId)` runs with the chat
   closed (`surfaces/voice/ui/features/voice/`). A command starts with the wake phrase or
   with a held key of a keyboard. A tablet has no such key. A spoken command opens the
   chat beside the page. The Portal speaks the first two sentences of the answer (VOX-01).
10. **Voice is off until a person turns it on**, for one browser profile and one
    Organisation. Only an admin or an owner can put a spoken command in the chat. An
    operator has no chat, and gets the short commands only (VOX-01).

## The screen

The mock shows each rule. The frame is 1194 × 834.

1. **One address.** The address of Today with `?view=kitchen` opens the screen. Today gets one button,
   **Kitchen mode**. The sidebar gets no entry. **Exit** returns to Today.
2. **The first tap** gives the full screen, the sound and the screen that does not sleep,
   as on the kitchen order screen.
3. **Quiet.** The tiles of Today, the counter with a photo for each product, and one bar
   with the microphone button and the name of the signed-in member. A figure is about
   1.3 times the size of its label. No figure is a hero number. Built: the tiles and the
   counter card of Today, 1.12 times larger on a tablet. The bar stays in view on a
   phone too.
4. **A decision takes the screen** with one sound. The headline is the title of the
   decision. The facts are lines under it. The photo is that of its record, when the
   record has one. Built: the photo is at the left of the words. On a phone it is small,
   at the right of the title. The outcome keeps it.
5. **Three buttons.** The first names the change. The second is **Don't change it**. The
   third is **Later**. Each is 124 px high. With voice on, the phrase stands under them.
   Built: the first button is **Change it**, because the title of the decision is the
   headline above it. A new decision takes no tap for 0.7 seconds. The phrase stands in
   the bar, beside the microphone button. With voice off, a decision shows no bar.
6. **The order.** The decision that ends first shows first. The top line says how many
   wait.
7. **After an allow**, the screen says the outcome in one sentence, with who approved it
   and when. **Undo** shows only when the operation has an undo. The next decision
   follows after a tap or after 8 seconds. Built: with **Undo** on the screen, it stays
   for 20 seconds. **Undo** takes no tap for 0.7 seconds, so a double tap does not undo the
   change. After it, the screen says what stands now and who took the change back.
8. **After a refusal or Later**, the next decision shows at once.
9. **Later is local.** The screen keeps the decision aside in its own memory. The quiet
   screen says "1 decision waits for later" with **Show it**. A decision that ends is
   gone, as everywhere.
10. **No hidden work.** The headline counts what this screen can answer. One muted line
    names the rest: "4 more wait at the desk" (the other kinds of `needs_me.read`).
11. **A level 3 or 4 decision** shows its title and the sentence "Answer this on your own
    device", with no button. A shared screen decides level 2 at most.
12. **Facts that a person wrote** (`written`) do not show on a wall screen. The card says
    "It is on your own screen". Each person in the kitchen can read the wall. Built: a
    name that is a product of the shop shows, because the counter card shows it already.
13. **An old number says that it is old**, as on Today (`oldSince`).
14. **A phone works too.** At 320 px the same view is one column, for a phone in a pocket.

## Design

### Where the code goes

- `surfaces/portal/ui/features/kitchen-mode/`: the view, its three states, the texts in
  English and Japanese, the CSS. It reads through the request modules that exist. It adds
  no route and no operation: an answer is the decide call that the card uses.
- `useKitchenDevice` moves to `foundation/ui/wall-screen.ts`. The kitchen order screen and
  kitchen mode use the one hook. Plan 97 states the rule: the wall screen that lands second
  moves the shared parts to `foundation/ui`.
- The decision screen and `OperationCard` share one hook for the answer
  (`use-operation-answer.ts`): busy state, the words, the refusal. No second copy.

### The signal

A new decision must show with no touch. The gate signals the open pages when it stages a
decision, when a decision gets its answer, and when one ends by an answer elsewhere.

- The Organisation Actor gets one signal kind, `decisions`, beside `orders` and
  `sold_out`. The socket stays the one of Plan 97, renamed to the Portal signal socket.
- A signal carries no decision. The page reads `GET …/decisions` through its checked
  route.
- The page also reads every 60 seconds, and at once when the socket comes back. Outside
  the shop hours it reads every 10 minutes.
- Today takes the same signal, so "Waiting for your answer" is current without a reload.

Built: the decisions have a socket set of their own (`DECISION_SOCKETS`,
`GET …/decisions/socket`), of the same class as the order queue and the chat
(`SessionSignalSockets`). The order queue socket belongs to the café and takes the role
of an operator, and a person with the role of a viewer reads decisions. One Portal socket
for the three kinds is a refactor of its own. The slower read outside the shop hours is
not built: it saves under USD 0.01 a month and needs a read of another area. A signal
goes when a decision is staged and when a person answers one (FND-12).

### The subject and the picture

`PendingOperation` gets an optional `subject` (the type and the id that the operation
names). Kitchen mode reads the photo of a product subject from the catalogue read that the
counter row uses. Another type of subject shows no photo. The digest does not change: the
subject adds no value to the card.

The mock shows a sentence from the agent ("Hazelnut financiers sell out at about 11:40").
This plan does not add free text from an agent to a decision. The operation gives typed
facts ("On the counter: 6", "Sells out at about: 11:40"), and the screen shows them large.
Typed facts pass the information flow rules that exist, and a spoken read-back can use
them.

Built: the live facts do not come from the operation. The digest covers the facts of the
card, and Pantry reads the card again at an allow. With "On the counter: 6" on the card,
each sale would refuse the tap of the baker with "A value changed". So the screen adds two
lines of its own under the facts, when the product has a counter level:

- **On the counter**, "6 of 48", from the board that Today reads already. It is live, and
  it says when it is old.
- **Last sold out**, "Tue 11:40", from the sell-outs of the last 7 days.

They are not a part of the answer. The proposals of the robot on Bakes are not operations,
so they stay on Today and on Bakes.

### Undo on the outcome

The answer of an allow says if the change has an undo (`undo`). The screen sends the id of
the decision alone, and Pantry finds the exact undo from its own record of the change
(`foundation/operations/undo.ts`). The button shows when all of these hold:

- The step changed something, and the operation has an undo for that change.
- The member may decide that undo.
- The undo needs no higher level than the step. The undo of a pause starts a machine, so a
  pause gets no button.

The person who allowed the step can undo it for 10 minutes. The chat that asked gets one
more turn, so Sous Chef knows that the change does not stand. This turn waits when the
first one still runs. A step from a Slack thread gets no such turn: the thread keeps one
turn for each card.

**What has an undo.** A counter level, a discount, a sold-out mark, the order ahead
settings and the delivery schedule have one. The undo of a counter level puts each value
back. Pantry refuses it when a person changed the level after the decision (KIT-05). The
level of one weekday and an accepted step of the bake plan go back with
`bake_plan_step.withdraw`, together with the product that gave its oven time. The first
level of a product has no undo, and `menu_board.publish` is final (FND-12).

### Voice on the screen

- **A hold button.** The microphone button of the screen starts a capture on pointer down
  and ends it on pointer up. It feeds the capture that the held key feeds.
- **The answer in place.** Kitchen mode gives the voice session its own sink. The command
  goes to the chat of the last spoken command, as today, but the chat does not open. The
  screen shows what the person said and the first two sentences of the answer. The whole
  answer is in the chat, at the desk.
- **The quiet screen returns** after **Done**, or after 20 seconds with no touch and no
  voice.
- Kitchen mode works with voice off. Each step has a tap.
- No ambient voice: the wake phrase or the button starts each command (Plan 200,
  section 7).

Built, with these points that the design did not name:

- **One bar for each screen.** The button stays the same element when a decision arrives,
  so a person who speaks at that moment is not cut off.
- **A decision and an answer.** A decision that arrives after the question covers the
  answer, and the answer comes back after it. A decision that waited before the question
  stays behind the answer.
- **The bar gives the reason** when nothing was heard, when the hold was too short, or
  when a phrase did not match.
- **The screen does not name the speaker.** It says "You said", because voice control does
  not know who spoke.
- **A command that opens a page** ("open the bakes") leaves kitchen mode, because the
  answer is that page. Today brings kitchen mode back.
- **A chat that waits for a permission** gets no new question. The question starts a new
  chat, and the old one waits at the desk.
- **The answer has no list marks.** Voice control removes "-" and "1." from an answer. It
  counted "1." as one of the two sentences, also at the desk.

### The shared screen

A tablet on a wall has one signed-in member, and each person in the kitchen can touch it.
Rules 11 and 12 are rules of the view in phases 1 to 4. They are not a boundary: a person
who leaves kitchen mode has the Portal of that member. Phase 5 makes the boundary: a
sign-in that is marked as a shared screen. The gate then refuses a level above 2 for that
session, and the session opens kitchen mode and the wall screens only.

Built: no person signs in on the wall. The tablet opens `/kitchen` and shows a code. An
owner or an admin types it in **Settings › Kitchen screens**, and the tablet then has a
session of its own. FND-06, FND-12 and PRT-01 give the rules. In short:

- **The employees answer.** Each person in the kitchen can answer the decisions that wait
  for the whole shop, up to level 2. The record says "Oven wall" and names no person.
- **The screen is an operator.** An open tablet on a wall must not have the rights of the
  owner. So the server gives the session a short list of addresses, and each other address
  refuses it. It has no sales, no customers, no chat and no books.
- **The baking decisions are the exception.** A counter level and a step of the bake plan
  need an admin. They are the reason for this screen, so the screen answers them with the
  right of the member who paired it. When that member loses the right, the screen does too.
- **A card that one person asked for stays with that person.** The chat of the owner can
  ask for a level, and the card then waits on the device of the owner. The wall counts it
  and does not show it. If not, each person in the kitchen could say yes in the name of the
  owner.
- **Kitchen mode from Today stays** as it was: the member is signed in, and the limits are
  rules of the view.

## Phases

A size is the count of added and removed lines, without tests and documents, as in
Plan 200. Each size is a first estimate, not a measurement.

| Phase | Content                                                                                           | Size  | Needs |
| ----- | ------------------------------------------------------------------------------------------------- | ----- | ----- |
| 1     | The screen by tap: quiet, one decision, the outcome, Later, the level and `written` rules, 320 px | 1,180 | Built |
| 2     | The signal: the decisions socket, the sound, the timed read, Today current                        | 330   | Built |
| 3     | Voice on the screen: the hold button, the answer in place, the phrase line                        | 1,448 | Built |
| 4     | The subject and the picture: the contract field, the photo, the live facts of a bake decision     | 743   | Built |
| 5     | The shared screen sign-in: the marked session, the level limit in the gate                        | 2,644 | Built |
| 6     | The bench button: two keys of a Bluetooth pad answer the decision on screen                       | 87    | Built |

The sizes of phases 1 and 2 are measured: 1,512 lines together, where the estimate was
2,100. The size of phase 3 is measured too: 1,448 lines, about twice its estimate. The chat turn with
no chat page (300 lines) and the states of the bar were not in the estimate. The size of
phase 4 is measured: 743 lines, where the estimate was 500. About 120 of them are the
example data of the preview. **Undo** came after phase 4 and has no phase of its own: 624
lines, and about 80 of them moved to a file of their own. The size of phase 5 is measured:
2,644 lines, where the estimate was 900. The estimate did not have the pairing, the page
`/kitchen` and the section in Settings.

The spec changes go with each phase: PRT-01 (Today, kitchen mode), FND-12 (the signal,
the subject), VOX-01 (the hold button, the answer in place).

## Cost for one shop for 30 days

- **An idle Organisation: $0.** The plan adds no alarm of its own, no cron trigger, no
  queue and no stored row. With no open page nothing reads and nothing is swept. The
  guard journey `tests/e2e/idle-tenant-cost.test.ts` passes with phase 2.
- **No new write for a decision.** An answer writes what it writes today. Later is in the
  memory of the browser. A signal writes nothing (measured in `kitchen-mode.test.ts`).
- **A shared screen** writes one pairing row for each code that it shows, and none when it
  is paired. Its session extends at most one time an hour: 720 rows in 30 days for a
  screen that is on day and night, under USD 0.001. It reads the session each 30 minutes.
  A removed or idle screen has no timer, no queue and no alarm in the Organisation.
- **An open page has a socket, and the sockets of an Organisation are swept.** While one
  page with a signal socket is open, the Organisation Actor sweeps every 5 minutes and
  writes 5 rows: 60 rows an hour, with one page or with many (measured in
  `kitchen-order-signal.test.ts`). The alarm of the sweep ends when the last page closes.
  A screen that is on day and night costs about 43,000 rows in 30 days: USD 0.04. Today
  also keeps the socket now, while it is on screen: 8 hours a day are about 14,000 rows,
  USD 0.01.
- **The reads of a screen that is on day and night.** About 10 reads a minute (first
  estimate): the timed reads of Today, which kitchen mode keeps, and the decisions. That
  is about 430,000 requests in 30 days: USD 0.13 at USD 0.30 for a million requests, and
  about USD 0.04 for the rows read. A screen that the shop turns off at night costs
  about half.
- **A signal** is one message to each open page of the Organisation, and one call of the
  Organisation Actor. A shop with 200 decisions in a month sends about 400 signals.
- **Voice adds nothing while nobody speaks.** It has no alarm, no cron trigger and no
  timed read of its own. While an answer runs, the screen reads the state of that chat
  every 5 seconds, as the chat page does. A spoken question costs what the same question
  costs in the chat.
- **The photo adds no read.** The page has the photos already. A decision about a product
  with a counter level reads the sell-outs of 7 days one time when it shows. Nothing reads
  them on a timer.
- **An Undo** costs one more turn of the chat that asked, as the allow does. An allow with
  no Undo costs what it did before.
- **The total for one wall screen** is about USD 0.2 in a month, and less when the screen
  is off at night.

## Proof

Phases 1 and 2 have two journeys, and phase 3 has one.

**The server**, `workers/platform/tests/e2e/kitchen-mode.test.ts` (artifact
`output/kitchen-mode/decision-signal.json`). The wall of the owner and the Today of an
administrator each keep a signal socket.

1. A page of another site and a plain read get no socket. A screen that only reads hears
   nothing.
2. Sous Chef makes an offer for the owner. The step waits, and both screens hear it. The
   owner reads the card. The administrator reads no card, because it waits for the owner.
3. The owner allows it. Both screens hear the answer, the shop has the offer, and nothing
   waits. The signal reached the wall 33 ms after the answer was sent.
4. The owner refuses a second offer. Both screens hear it, and the shop has one offer.
5. The owner allows a third offer and takes it back with Undo, while the chat still writes
   its first answer. The offer is off, and the chat hears it after that answer. A second
   Undo changes nothing more. Another person cannot undo it, and a refused card has no undo.
6. An admin allows a lower counter level and takes it back: each value is the value of
   before (`bake-level.test.ts`). When the owner changed the level in between, the undo is
   refused and the level of the owner stays.
7. A signal to two open screens writes nothing.

**The shared screen**, `workers/platform/tests/e2e/kitchen-screen.test.ts` (artifact
`output/kitchen-mode/kitchen-screen.json`).

1. A tablet gets a code. A wrong origin, a wrong secret, an operator and a used code are
   refused. An admin pairs it.
2. The tablet reads the bakes, the stock and the order queue. Thirteen other doors, such
   as the members, the chat, the costs and another shop, answer 403.
3. A schedule asks for a counter level. The card shows on the wall, and a tap allows it and
   takes it back. A discount and a card that one person asked for do not show there.
4. The activity names "Oven wall". Another admin cannot undo the answer of the wall, and
   the wall cannot undo the answer of an admin.
5. The member who paired the screen gets a lower role, and the baking decisions leave it.
   The member leaves the shop, or an admin removes the screen, and the tablet is out.

**The screen**, `python3 scripts/plan-220/run-browser.py` (pictures and
`kitchen-mode-results.json` in `output/playwright/plan-220`). The page is the Today
preview, and the browser answers the decisions and the socket.

1. Today opens kitchen mode. With no decision, the screen is quiet, and no tile is a link.
2. Two decisions are staged. With no touch and with a sound, the screen shows the one
   that ends first, and it takes no tap at first.
3. **Change it** sends the allow with the digest of that card. The outcome names the
   sentence and the member.
4. **Later** sends nothing, and the quiet screen brings the decision back.
   **Don't change it** sends the refusal.
5. A level 3 decision has no button but **Later**. A fact that a person wrote shows no
   value. An allow that Pantry refuses shows the reason, the decision stays, and the next
   answer names the new values.
6. A decision about a product shows its photo, its name, the live counter and the last
   sell-out. The allow sends the digest of the card alone, and the outcome keeps the
   photo. A decision with no product shows no photo, and neither does a photo that does
   not load.
7. At 320 px the photo, the facts and one column of answers fit with no scroll.
8. **Undo** takes no tap at first, and then sends the undo of that card. An undo that Pantry
   refuses shows the reason, and the outcome stays. A change with no undo shows no button.
9. The first key of a pad answers nothing, and the buttons then name the keys. The left key
   allows, the right key refuses, and a key that stays down answers one time. No key
   answers a level 3 decision, undoes a change or answers a decision that just arrived.
10. **Exit** goes back to Today, where the decision is a card.

**The page of the shared screen**, the same command (`kitchen-screen-results.json`).

1. `/kitchen` shows a code, and a code fits at 320 px. After the pairing, the wall shows
   with no reload: three tiles, no link, no **Exit** and no name of a person.
2. A tap allows a level, and the outcome says "Approved on this screen". **Undo** takes it
   back. The page asks for no chat, no sales and no member.
3. A removed screen goes back to a code at once.
4. Settings refuses a wrong code with its reason, pairs the screen and removes it.

**The voice**, the same command (`kitchen-voice-results.json`). The listening worker, its
models and the tones are the real ones, and a macOS voice speaks into the microphone
stream. The transcript, the phrase and the answer of the chat are example data.

1. With voice off, the bar says so. A tap opens the voice dialog, and voice turns on.
2. A short tap sends no audio, and the bar says to hold the button.
3. A person holds the button, speaks and releases. The screen shows the words, then the
   first two sentences of the answer. The Portal says the same words. No chat opens.
4. **Done** goes back to the shop. With no touch and no voice, the answer goes away after
   20 seconds.
5. The phrase of a decision stands under its buttons. A wrong phrase changes nothing. The
   right phrase sends the allow with the digest of that card.
6. A decision that arrives while a person speaks does not end the speech.
7. At 320 px nothing is cut, and the button is in view with no scroll.

The server side of the phrase and the transcript is in `voice-control.test.ts`.

**The subject**, `bake-level.test.ts`: the card names the bake level. The shop sells down
to 6 pieces while the card waits, and the allow still runs. In
`mail-reply-operation.test.ts`, a person who may not read the facts gets no subject.

Not proved yet: a real pad, a photo of a real shop on a real tablet, the button on a real tablet with a finger, a real voice with a mixer on,
the wake phrase on this screen, a member with the role of a viewer on the wall, the screen
in Japanese. The first real check is one shift in a kitchen: count the
touches and the walks.

## Not in this plan

- **An earpiece.** It needs no build. A Bluetooth headset is a microphone and a speaker of
  the tablet, and the voice dialog has the choice of the input device.
- **A watch**, glasses, a hand sign to the camera and a counter camera. They are drawn on
  boards 4 and 5 of the mock. Each is a plan of its own.
- **The take-over on the other wall screens.** A decision could also take the kitchen
  order screen and the Bakes board. Decision D4 holds this.
- **A spoken read-back of a new decision** ("Sous Chef asks …"). It is a part of Plan 200,
  wave 6.
- **A custom quiet screen** for each bakery. The owner set this aside on 24 December 2026.
- **New operations.** Kitchen mode shows what the operations of Plan 200 stage.

## Decisions for the owner

1. **D1, the start.** Recommendation: build phases 1 and 2 first, then use the screen for
   one shift before the other phases. Cost: two sessions, about 2,100 lines. Default: no
   build starts without the owner's word.
2. **D2, the member on the wall.** Decided, 1 January 2027: no member. The owner gave the
   choice to the build, with the employees of the Organisation as the example. The tablet
   has a session of its own, and each employee answers on it ("The shared screen" above).
   Not chosen: the session of the owner, because each person in the kitchen could then act
   as the owner, and a member for the kitchen, because that account needs a Google address
   and a person who looks after it.
3. **D3, questions on a shared screen.** Not built. A turn of Sous Chef acts for one
   person and has the reads of that person. A turn for a screen needs a limit to the reads
   of an operator, and no such limit exists. A wall with a signed-in member still takes
   spoken questions. Recommendation: build it when a shift shows that the kitchen asks.
   Default: not built.
4. **D4, the quiet screen.** Recommendation: the tiles and the counter, as in the mock.
   Later, the decision can take the kitchen order screen and the Bakes board too, as one
   shared layer (about 400 lines). Default: the tiles and the counter only.
5. **D5, the bench button.** Decided, 1 January 2027: the owner asked for it with the
   other open phases. Built: kitchen mode takes the two keys of any Bluetooth page turner
   or foot pedal. Pantry has no set-up for it, and the pad stays optional. Cost for the
   shop: one pad for each bench, if it wants one.

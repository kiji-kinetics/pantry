// The shared email draft through the gate (FND-12): the changes of one
// request are one operation, and so is the undo of one such call. People
// edit the same draft on its page through the socket of its room (FND-10).
//
// An operator has the draft open and writes its subject and its body with
// one press. The same list a second time writes nothing. A list with one
// passage that the draft does not hold makes none of its changes, and so do a
// change that changes nothing and a subject that is too long. A viewer
// changes nothing. She then writes the preview text by hand. An
// administrator asks the agent in her private chat to change a word of the
// body and a passage of the subject, which it sends in one call. She allows
// one card, which shows each passage before and after, and the open page
// then has both changes. The operator adds a sentence to the body by hand.
// The administrator asks the agent to take its call back, and no card waits
// for an undo: both passages have their first text again, and the sentence of
// the operator stays. The undo of an undo makes the call again, and a second
// undo of one call has the answer of the first.
//
// The model answers from a script and only chooses the tool calls. Product
// code replaces the passages in the room, keeps the record of each call and
// takes it back. The artifact is `output/operations/email-draft.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  EmailDraftDoc,
  type EmailDraftField,
  type EmailDraftSnapshot,
} from "@kiji-kinetics/email-draft-crdt";
import {
  encodeEmailDraftClientMessage,
  parseEmailDraftServerMessage,
} from "@kiji-kinetics/email-draft-crdt/protocol";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase } from "./device-fleet-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
} from "./memory-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  operate,
  waitingOperations,
} from "./operation-support";

const SUBJECT = "Autumn boxes are here";
const BODY = "Hazelnut praline in a dark shell.\nOrder by Friday.";
const PREVIEW = "Gift boxes for the season";
const PICK_UP = "\nPick up at the shop.";

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

/** One change of a list: a passage of a field, and the text in its place. */
function passage(
  field: EmailDraftField,
  oldText: string,
  newText: string,
): Record<string, string> {
  return { field, oldText, newText };
}

/** The input of one call: the changes of one request. */
function list(
  ...edits: readonly Record<string, string>[]
): Record<string, unknown> {
  return { edits };
}

/** One person's open page of the draft: its socket and its copy of the text. */
class DraftPage {
  readonly #copy: EmailDraftDoc;
  readonly #apply = this.frame.bind(this);

  constructor(readonly socket: WebSocket) {
    const copy = EmailDraftDoc.create();
    if (!copy.ok) throw new Error(copy.error.code);
    this.#copy = copy.value;
    socket.addEventListener("message", this.#apply);
  }

  /** Each frame of the room that carries text goes into the copy. */
  private frame(event: MessageEvent): void {
    const message = parseEmailDraftServerMessage(event.data);
    if (!message.ok) throw new Error(`Invalid frame: ${String(event.data)}`);
    const update =
      message.value.kind === "sync_response"
        ? message.value.missingUpdate
        : message.value.kind === "update_broadcast"
          ? message.value.update
          : null;
    if (update === null) return;
    const applied = this.#copy.apply(update);
    if (!applied.ok) throw new Error(applied.error.code);
  }

  /** Asks the room for what the copy lacks. The answer comes as a frame. */
  sync(): void {
    const vector = this.#copy.stateVector();
    if (!vector.ok) throw new Error(vector.error.code);
    this.socket.send(
      encodeEmailDraftClientMessage({
        kind: "sync_request",
        stateVector: vector.value,
      }),
    );
  }

  /** The person writes a field, as the editor of the page does. */
  type(updateId: string, field: EmailDraftField, text: string): void {
    const update = this.#copy.edit(field, text);
    if (!update.ok) throw new Error(update.error.code);
    this.socket.send(
      encodeEmailDraftClientMessage({
        kind: "submit_update",
        updateId,
        update: update.value,
      }),
    );
  }

  read(): EmailDraftSnapshot {
    return this.#copy.read();
  }

  async close(): Promise<void> {
    this.socket.removeEventListener("message", this.#apply);
    await closeSocket(this.socket);
    this.#copy.destroy();
  }
}

it(
  "changes the shared email draft with one call for a page and for the chat agent, and takes the call back beside the text of a person",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "email", "operator");
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.marketingEmailDraftEdit],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const results: Record<string, unknown> = {};

    // 1. The operator has the draft open. One press writes the subject and
    //    the body: an empty passage names an empty field. The same list
    //    again writes nothing and names the record of the first press.
    const page = new DraftPage(
      await openSocket(
        `${controlBase(organisationId)}/collaboration/email-draft/socket`,
        operator.session,
      ),
    );
    const shows = (draft: Partial<EmailDraftSnapshot>) =>
      expect.poll(() => page.read(), { timeout: 15_000 }).toMatchObject(draft);
    try {
      page.sync();
      const first = list(
        passage("subject", "", SUBJECT),
        passage("body", "", BODY),
      );
      const pressed = await operate(
        fixture,
        operator,
        "email_draft.edit",
        first,
      );
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
      expect(pressed.body).toMatchObject({
        outcome: { changed: true, edit: expect.stringMatching(/^edit_/u) },
        said: { ja: "メールの下書きを変更しました。" },
      });
      const press = (pressed.body as { outcome: Changed }).outcome;
      // The answer holds no text of the draft.
      expect(JSON.stringify(pressed.body)).not.toContain("Hazelnut");
      await shows({ subject: SUBJECT, preview: "", body: BODY });
      const again = await operate(fixture, operator, "email_draft.edit", first);
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: press.edit },
        said: { en: "The email draft had these changes already." },
      });

      // 2. A list with one wrong change makes none of its changes: a
      //    passage that the draft does not hold, a change that changes
      //    nothing, and a subject of more than 200 characters. A viewer
      //    changes nothing.
      const missing = await operate(
        fixture,
        operator,
        "email_draft.edit",
        list(
          passage("subject", "Autumn", "Winter"),
          passage("body", "No such passage", "Nothing"),
        ),
      );
      expect(missing.status).toBe(409);
      expect(missing.body).toMatchObject({
        error: "email_passage_missing",
        detail: { index: 1 },
        words: { ja: expect.stringContaining("メールの下書き") },
      });
      const same = await operate(
        fixture,
        operator,
        "email_draft.edit",
        list(passage("subject", "Autumn", "Autumn")),
      );
      expect(same.body).toMatchObject({
        error: "email_edit_invalid",
        detail: { index: 0 },
      });
      const long = await operate(
        fixture,
        operator,
        "email_draft.edit",
        list(
          passage("body", "Friday", "Saturday"),
          passage("subject", "Autumn", "A".repeat(201)),
        ),
      );
      expect(long.status).toBe(422);
      expect(long.body).toMatchObject({
        error: "email_text_too_long",
        detail: { index: 1 },
      });
      const byViewer = await operate(
        fixture,
        fixture.viewer,
        "email_draft.edit",
        list(passage("subject", "Autumn", "Winter")),
      );
      expect(byViewer.body).toMatchObject({
        error: "organisation_role_insufficient",
      });
      page.sync();
      await shows({ subject: SUBJECT, body: BODY });
      results.page = {
        pressed: pressed.body,
        again: again.body,
        refused: [missing.body, same.body, long.body],
      };

      // 3. The operator writes the preview text by hand on the page.
      page.type("hand-preview", "preview", PREVIEW);
      await shows({ preview: PREVIEW });

      // 4. The chat agent. The administrator asks in her private chat, and
      //    the agent sends both changes in one call. The passages go into a
      //    draft that each member reads, so she allows one card, and the
      //    server then makes the changes. Nobody else decides what her chat
      //    read. The open page of the operator shows both changes.
      const chat = newConversationId();
      await createConversation(admin, chat, fixture.route);
      const cards: PendingOperation[] = [];
      const ask = async (
        words: string,
        tool: string,
        input: Record<string, unknown>,
      ): Promise<Changed> => {
        await model.turn(fixture, admin, chat, words, [
          model.find(tool),
          model.call(tool, input),
          model.reply("Done."),
        ]);
        const answer = model.lastValue<Answer>();
        if (answer.kind === "operation_done" && answer.outcome !== undefined)
          return answer.outcome;
        expect(answer.kind, JSON.stringify(answer)).toBe("operation_staged");
        // Text that a person wrote stays on the card: the agent gets none.
        expect(model.lastOutput()).not.toContain("Sunday");
        const [card, ...others] = await waitingOperations(fixture, admin);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        expect(
          (await decideOperation(fixture, owner, card, "allow")).status,
        ).toBe(404);
        // The draft keeps its text until she allows the card.
        page.sync();
        await shows({ subject: SUBJECT, body: BODY });
        model.add(model.tell("It is in the email draft."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const called = await ask(
        "The pickup day is Sunday, and call them gift boxes in the subject.",
        "email_draft_edit",
        list(
          passage("body", "Friday", "Sunday"),
          passage("subject", "Autumn boxes", "Autumn gift boxes"),
        ),
      );
      expect(called.changed).toBe(true);
      expect(cards).toMatchObject([
        {
          operation: "email_draft.edit",
          level: 1,
          facts: [
            {
              label: { en: "Body" },
              before: "Friday",
              after: "Sunday",
              written: true,
            },
            {
              label: { en: "Subject" },
              before: "Autumn boxes",
              after: "Autumn gift boxes",
              written: true,
            },
          ],
        },
      ]);
      expect(await waitingOperations(fixture, admin)).toEqual([]);
      const changed = {
        subject: "Autumn gift boxes are here",
        preview: PREVIEW,
        body: BODY.replace("Friday", "Sunday"),
      };
      await shows(changed);

      // 5. The operator adds a sentence to the body by hand, after the agent.
      page.type("hand-pick-up", "body", `${changed.body}${PICK_UP}`);
      await shows({ body: `${changed.body}${PICK_UP}` });

      // 6. The agent takes its call back, and no card waits: an undo holds
      //    an id. Both passages have their first text again. The sentence
      //    and the preview text of the operator stay.
      const uncalled = await ask(
        "Take your changes back.",
        "email_draft_edit_undo",
        {
          edit: called.edit,
        },
      );
      expect(uncalled.changed).toBe(true);
      expect(cards).toHaveLength(1);
      await shows({
        subject: SUBJECT,
        preview: PREVIEW,
        body: `${BODY}${PICK_UP}`,
      });

      // 7. A press. The undo of the undo makes the call of the agent again.
      //    A second undo of the first call has the answer of the first
      //    undo, and an unknown record is refused.
      const redone = await operate(fixture, operator, "email_draft.edit_undo", {
        edit: uncalled.edit,
      });
      expect(redone.body).toMatchObject({
        outcome: { changed: true },
        said: { en: "The change of the email draft is taken back." },
      });
      await shows({
        subject: changed.subject,
        preview: PREVIEW,
        body: `${changed.body}${PICK_UP}`,
      });
      const secondUndo = await operate(
        fixture,
        operator,
        "email_draft.edit_undo",
        { edit: called.edit },
      );
      expect(secondUndo.body).toMatchObject({
        outcome: { changed: false, edit: uncalled.edit },
      });
      const nothing = await operate(
        fixture,
        operator,
        "email_draft.edit_undo",
        {
          edit: `edit_${"0".repeat(32)}`,
        },
      );
      expect(nothing.status).toBe(404);
      expect(nothing.body).toMatchObject({ error: "email_edit_missing" });
      results.agent = { cards, called, uncalled };
      results.press = { redone: redone.body, again: secondUndo.body };
      results.draft = page.read();
    } finally {
      await page.close();
    }

    // 8. One line of the activity for each call, whoever asked.
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: "email_draft.edit", status: "done", n: 1 },
        { operation: "email_draft.edit_undo", status: "done", n: 1 },
      ],
    });

    await writeArtifact("operations/email-draft.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Organisation, Session and Case Actors",
        "the room of the email draft and its socket",
        "regional D1 (activity)",
      ],
      operations: ["email_draft.edit", "email_draft.edit_undo"],
      results,
      lines,
    });
  },
);

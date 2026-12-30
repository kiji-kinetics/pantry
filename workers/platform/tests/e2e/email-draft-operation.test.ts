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

function passage(
  field: EmailDraftField,
  oldText: string,
  newText: string,
): Record<string, string> {
  return { field, oldText, newText };
}

function list(
  ...edits: readonly Record<string, string>[]
): Record<string, unknown> {
  return { edits };
}

class DraftPage {
  readonly #copy: EmailDraftDoc;
  readonly #apply = this.frame.bind(this);

  constructor(readonly socket: WebSocket) {
    const copy = EmailDraftDoc.create();
    if (!copy.ok) throw new Error(copy.error.code);
    this.#copy = copy.value;
    socket.addEventListener("message", this.#apply);
  }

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
      expect(JSON.stringify(pressed.body)).not.toContain("Hazelnut");
      await shows({ subject: SUBJECT, preview: "", body: BODY });
      const again = await operate(fixture, operator, "email_draft.edit", first);
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: press.edit },
        said: { en: "The email draft had these changes already." },
      });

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

      page.type("hand-preview", "preview", PREVIEW);
      await shows({ preview: PREVIEW });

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
        expect(model.lastOutput()).not.toContain("Sunday");
        const [card, ...others] = await waitingOperations(fixture, admin);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        expect(
          (await decideOperation(fixture, owner, card, "allow")).status,
        ).toBe(404);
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

      page.type("hand-pick-up", "body", `${changed.body}${PICK_UP}`);
      await shows({ body: `${changed.body}${PICK_UP}` });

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

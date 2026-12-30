import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProductDescriptionDoc } from "@kiji-kinetics/product-description-crdt";
import {
  encodeDraftClientMessage,
  parseDraftServerMessage,
} from "@kiji-kinetics/product-description-crdt/protocol";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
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
import {
  addProductPhoto,
  installProductSource,
} from "./product-source-support";

const PRODUCT = "product_description_operation";
const MERCHANT = "merchant_description_operation";
const FIRST = "Freshly baked croissant. Made with butter.";
const PRESSED = "Warm croissant. Made with fermented butter.";
const MORNING = " Baked each morning.";
const SOLD_OUT = " It sells out by noon.";

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

function passage(oldText: string, newText: string): Record<string, string> {
  return { oldText, newText };
}

function list(
  ...edits: readonly Record<string, string>[]
): Record<string, unknown> {
  return { productId: PRODUCT, edits };
}

class DraftPage {
  readonly #copy: ProductDescriptionDoc;
  readonly #apply = this.frame.bind(this);

  constructor(readonly socket: WebSocket) {
    const copy = ProductDescriptionDoc.create("");
    if (!copy.ok) throw new Error(copy.error.code);
    this.#copy = copy.value;
    socket.addEventListener("message", this.#apply);
  }

  private frame(event: MessageEvent): void {
    const message = parseDraftServerMessage(event.data);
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
      encodeDraftClientMessage({
        kind: "sync_request",
        stateVector: vector.value,
      }),
    );
  }

  type(updateId: string, text: string): void {
    const update = this.#copy.edit(text);
    if (!update.ok) throw new Error(update.error.code);
    this.socket.send(
      encodeDraftClientMessage({
        kind: "submit_update",
        updateId,
        update: update.value,
      }),
    );
  }

  read(): string {
    return this.#copy.read();
  }

  async close(): Promise<void> {
    this.socket.removeEventListener("message", this.#apply);
    await closeSocket(this.socket);
    this.#copy.destroy();
  }
}

it(
  "changes the description draft of a product with one call for a page and for the chat agent, takes the call back beside the text of a person, and arranges the photos on one card",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    await installProductSource({
      organisationId,
      ownerUserId: owner.userId,
      merchantId: MERCHANT,
      productId: PRODUCT,
      description: FIRST,
    });
    const operator = await joinMember(
      organisationId,
      "description",
      "operator",
    );
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceProductDescriptionDraftEdit],
      ["owner", "admin", "operator"],
    );
    await grantToRoles(owner, [CAPABILITY_KEYS.commerceProductChange]);
    const model = new ChatSteps();
    model.install();
    const results: Record<string, unknown> = {};
    const edit = "product_description_draft.edit";
    const undo = "product_description_draft.edit_undo";

    const page = new DraftPage(
      await openSocket(
        `${controlBase(organisationId)}/commerce/products/${PRODUCT}/description-draft/socket`,
        operator.session,
      ),
    );
    const shows = (text: string) =>
      expect.poll(() => page.read(), { timeout: 15_000 }).toBe(text);
    try {
      page.sync();
      await shows(FIRST);
      const first = list(
        passage("Freshly baked", "Warm"),
        passage("butter", "fermented butter"),
      );
      const pressed = await operate(fixture, operator, edit, first);
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
      expect(pressed.body).toMatchObject({
        outcome: { changed: true, edit: expect.stringMatching(/^edit_/u) },
        said: { ja: "説明の下書きを変更しました。" },
      });
      const press = (pressed.body as { outcome: Changed }).outcome;
      expect(JSON.stringify(pressed.body)).not.toContain("croissant");
      await shows(PRESSED);
      const again = await operate(fixture, operator, edit, first);
      expect(again.body).toMatchObject({
        outcome: { changed: false, edit: press.edit },
        said: { en: "The description draft had these changes already." },
      });

      const missing = await operate(
        fixture,
        operator,
        edit,
        list(passage("Warm", "Golden"), passage("No such passage", "Nothing")),
      );
      expect(missing.status).toBe(409);
      expect(missing.body).toMatchObject({
        error: "description_passage_missing",
        detail: { index: 1 },
        words: { ja: expect.stringContaining("説明の下書き") },
      });
      const same = await operate(
        fixture,
        operator,
        edit,
        list(passage("Warm", "Warm")),
      );
      expect(same.body).toMatchObject({
        error: "description_edit_invalid",
        detail: { index: 0 },
      });
      const long = await operate(
        fixture,
        operator,
        edit,
        list(passage("Warm", "A".repeat(10_000))),
      );
      expect(long.status).toBe(422);
      expect(long.body).toMatchObject({
        error: "description_text_too_long",
        detail: { index: 0 },
      });
      const unknown = await operate(fixture, operator, edit, {
        productId: "product_nobody_sells",
        edits: [passage("Warm", "Golden")],
      });
      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({
        error: "description_product_missing",
      });
      const byViewer = await operate(
        fixture,
        fixture.viewer,
        edit,
        list(passage("Warm", "Golden")),
      );
      expect(byViewer.body).toMatchObject({
        error: "organisation_role_insufficient",
      });
      page.sync();
      await shows(PRESSED);
      results.page = {
        pressed: pressed.body,
        again: again.body,
        refused: [missing.body, same.body, long.body, unknown.body],
      };

      page.type("hand-morning", `${PRESSED}${MORNING}`);
      await shows(`${PRESSED}${MORNING}`);

      const chat = newConversationId();
      await createConversation(admin, chat, fixture.route);
      const cards: PendingOperation[] = [];
      const ask = async (
        words: string,
        tool: string,
        input: Record<string, unknown>,
      ): Promise<Changed> => {
        const before = page.read();
        await model.turn(fixture, admin, chat, words, [
          model.find(tool),
          model.call(tool, input),
          model.reply("Done."),
        ]);
        const answer = model.lastValue<Answer>();
        if (answer.kind === "operation_done" && answer.outcome !== undefined)
          return answer.outcome;
        expect(answer.kind, JSON.stringify(answer)).toBe("operation_staged");
        expect(model.lastOutput()).not.toContain("kouign-amann");
        const [card, ...others] = await waitingOperations(fixture, admin);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        expect(
          (await decideOperation(fixture, owner, card, "allow")).status,
        ).toBe(404);
        page.sync();
        await shows(before);
        model.add(model.tell("It is in the description draft."));
        const allowed = await decideOperation(fixture, admin, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(admin, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const called = await ask(
        "Call it a kouign-amann in the description draft.",
        "product_description_draft_edit",
        list(passage("croissant", "kouign-amann")),
      );
      expect(called.changed).toBe(true);
      expect(cards).toMatchObject([
        {
          operation: edit,
          level: 1,
          facts: [
            { label: { en: "Product" }, after: "E2E Croissant", written: true },
            {
              label: { en: "Description draft" },
              before: "croissant",
              after: "kouign-amann",
              written: true,
            },
          ],
        },
      ]);
      expect(await waitingOperations(fixture, admin)).toEqual([]);
      const renamed = `${PRESSED.replace("croissant", "kouign-amann")}${MORNING}`;
      await shows(renamed);

      page.type("hand-sold-out", `${renamed}${SOLD_OUT}`);
      await shows(`${renamed}${SOLD_OUT}`);

      const uncalled = await ask(
        "Take your change back.",
        "product_description_draft_edit_undo",
        { productId: PRODUCT, edit: called.edit },
      );
      expect(uncalled.changed).toBe(true);
      expect(cards).toHaveLength(1);
      await shows(`${PRESSED}${MORNING}${SOLD_OUT}`);

      const redone = await operate(fixture, operator, undo, {
        productId: PRODUCT,
        edit: uncalled.edit,
      });
      expect(redone.body).toMatchObject({
        outcome: { changed: true },
        said: { en: "The change of the description draft is taken back." },
      });
      await shows(`${renamed}${SOLD_OUT}`);
      const secondUndo = await operate(fixture, operator, undo, {
        productId: PRODUCT,
        edit: called.edit,
      });
      expect(secondUndo.body).toMatchObject({
        outcome: { changed: false, edit: uncalled.edit },
      });
      const nothing = await operate(fixture, operator, undo, {
        productId: PRODUCT,
        edit: `edit_${"0".repeat(32)}`,
      });
      expect(nothing.status).toBe(404);
      expect(nothing.body).toMatchObject({ error: "description_edit_missing" });
      results.agent = { cards, called, uncalled };
      results.press = { redone: redone.body, again: secondUndo.body };
      results.draft = page.read();

      for (const [expectedPhotoRevision, tail] of [1, 2].entries())
        await addProductPhoto({
          organisationId,
          session: owner.session,
          productId: PRODUCT,
          expectedPhotoRevision,
          tail,
        });
      const photos = async (): Promise<string[]> => {
        const read = await send(
          `${controlBase(organisationId)}/reads/product_photos.read`,
          admin.session,
          "POST",
          { productId: PRODUCT },
        );
        expect(read.status, JSON.stringify(read.body)).toBe(200);
        return (
          read.body as { view: { photos: { mediaId: string }[] } }
        ).view.photos.map((photo) => photo.mediaId);
      };
      const [photoA, photoB] = await photos();
      if (photoA === undefined || photoB === undefined)
        throw new Error("The product has no two photos");
      await model.turn(
        fixture,
        admin,
        chat,
        "Which photos does the croissant have?",
        [
          model.find("product_photos_read"),
          model.call("product_photos_read", { productId: PRODUCT }),
          model.reply("It has two photos."),
        ],
      );
      expect(model.lastOutput()).toContain(photoB);
      const arranged = await ask(
        "Show the second photo first.",
        "product_photos_arrange",
        {
          productId: PRODUCT,
          mediaIds: [photoB, photoA],
          expectedPhotoRevision: null,
        },
      );
      expect(arranged).toMatchObject({
        changed: true,
        replaced: [photoA, photoB],
      });
      expect(cards[1]).toMatchObject({
        operation: "product_photos.arrange",
        level: 2,
        facts: [
          { label: { en: "Product" }, after: "E2E Croissant", written: true },
          { label: { en: "Photos" }, before: "2", after: "2" },
          { label: { en: "Order" }, after: { en: "2, 1" } },
        ],
      });
      expect(await photos()).toEqual([photoB, photoA]);
      const byOperator = await operate(
        fixture,
        operator,
        "product_photos.arrange",
        {
          productId: PRODUCT,
          mediaIds: [photoA, photoB],
          expectedPhotoRevision: null,
        },
      );
      expect(byOperator.body).toMatchObject({
        error: "organisation_role_insufficient",
      });
      results.photos = { card: cards[1], arranged, order: await photos() };
    } finally {
      await page.close();
    }

    const stored = await fixture.organisation.readProductDescriptionDraft({
      organisationId,
      request: { productId: PRODUCT },
    });
    expect(stored).toMatchObject({
      ok: true,
      value: {
        product: { description: FIRST, revision: 1 },
        draft: { kind: "active", description: results.draft },
      },
    });

    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      agent: [
        { operation: edit, status: "done", n: 1 },
        { operation: undo, status: "done", n: 1 },
        { operation: "product_photos.arrange", status: "done", n: 1 },
      ],
    });

    await writeArtifact("operations/product-description-draft.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Pantry Commerce Worker (the product)",
        "Organisation, Session and Case Actors",
        "the room of the description draft and its socket",
        "regional D1 (activity)",
      ],
      operations: [edit, undo, "product_photos.arrange"],
      results,
      lines,
    });
  },
);

import { requireOrganisationBootstrap } from "../organisation-execution-fixture";
import { fixtureDatabase } from "./organisation-database";
import { env, exports } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import * as Y from "yjs";
import { isRecord } from "@kiji-kinetics/std";
import {
  EmailDraftDoc,
  parseEmailDraftUpdate,
  type EmailDraftStateVector,
  type EmailDraftUpdate,
} from "@kiji-kinetics/email-draft-crdt";
import {
  encodeEmailDraftClientMessage,
  parseEmailDraftServerMessage,
  type EmailDraftServerMessage,
} from "@kiji-kinetics/email-draft-crdt/protocol";
import {
  MenuDraftDoc,
  type MenuDraftStateVector,
  type MenuDraftUpdate,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftClientMessage,
  parseMenuDraftServerMessage,
  type MenuDraftParticipant,
  type MenuDraftServerMessage,
} from "@kiji-kinetics/menu-draft-crdt/protocol";

import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { OrganisationDO } from "../../src/actors/organisation";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { organisationBootstrapMutation } from "../control-mutation-fixture";
import {
  PUBLIC_ORIGIN,
  closeSocket,
  controlReadHeaders,
  createControlClient,
  dueSocketSweepNow,
  expectPong,
  nextCloseCode,
  openSocket,
  type ControlClient,
} from "./hibernatable-socket-support";
import { requiredPlacement } from "./slack-journey-support";
import type { Variant } from "@kiji-kinetics/type-utils";
import { runArmedAlarm } from "./durable-object-alarm-support";
import { PRESENCE_ACCESS_REUSE_MS } from "@kiji-kinetics/collaboration/worker/collaboration-room";
import { COLLABORATION_POINTER_ANCHOR_QUERY } from "@kiji-kinetics/collaboration";
import { CostsSheetRoomClient } from "./costs-sheet-room-support";
import { WriteMeter } from "./write-meter";

const TEST_PLACEMENT = requiredPlacement();

type CollaborationScenario = Readonly<{
  organisationId: OrganisationId;
  owner: ControlClient;
  editor: ControlClient;
  organisation: DurableObjectStub<OrganisationDO>;
}>;

it(
  "persists concurrent email drafting, the changes of an operation with their records, and frozen review snapshots",
  emailDraftJourney,
);
it(
  "loads an email draft whose edit history is larger than one update for a person who opens it",
  { timeout: 120_000 },
  longEmailHistoryJourney,
);
it(
  "persists a structured menu snapshot after synchronized editing",
  menuDraftJourney,
);
it(
  "keeps menu sockets open while the Organisation sleeps, and sweeps revoked and silent sockets",
  menuRoomHibernationJourney,
);
it(
  "keeps an agent's menu edit whose person loses access while it commits, and returns no menu text",
  storedAfterAccessEndedJourney,
);
it(
  "refuses menu content at once to a person who loses access, and ends their presence within ten seconds",
  { timeout: 60_000 },
  presenceAccessReuseJourney,
);
it(
  "keeps a page of an older bundle in a sheet room while a newer page sends the cell under its pointer, and reads D1 for moving pointers a few times in ten seconds",
  { timeout: 90_000 },
  pointerAnchorJourney,
);

const OWNER_TABS = 10;

async function storedAfterAccessEndedJourney({
  task,
}: TestContext): Promise<void> {
  const scenario = await installCollaborationScenario("menu-stored");
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_receipt_id = 'draft-origin-fixture', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), scenario.organisationId)
    .run();
  const sockets: WebSocket[] = [];
  try {
    for (let tab = 0; tab < OWNER_TABS; tab++) {
      const socket = await openSocket(
        menuSocketUrl(scenario.organisationId),
        scenario.owner.session,
      );
      sockets.push(socket);
      await requestMenuSync(socket, requiredMenuDocument());
    }
    const broadcasts = sockets.map((socket) =>
      nextMenuMessage(socket, isMenuBroadcast),
    );
    const revoked = Promise.any(broadcasts).then(
      revokeMembership.bind(
        null,
        scenario.organisationId,
        scenario.editor.identity.userId,
      ),
    );
    const edit = {
      organisationId: scenario.organisationId,
      change: {
        kind: "edit" as const,
        edits: [{ kind: "rename_menu" as const, title: "Harvest menu" }],
      },
      key: "menu-agent-stored",
      userId: scenario.editor.identity.userId,
      through: "agent" as const,
      agent: { sessionId: "session-menu-stored", displayName: "Menu editor" },
    };
    const result = await scenario.organisation.changeMenuDraft(edit);
    await revoked;
    const received = await Promise.all(broadcasts);
    expect(result).toEqual({
      ok: false,
      error: { code: "stored_access_ended" },
    });
    expect(received).toHaveLength(OWNER_TABS);
    const response = await exports.default.fetch(
      menuSnapshotUrl(scenario.organisationId),
      { headers: controlReadHeaders(scenario.owner.session) },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      value: { draft: { title: "Harvest menu" } },
    });
    await expect(scenario.organisation.changeMenuDraft(edit)).resolves.toEqual({
      ok: false,
      error: { code: "access_revoked" },
    });
    Object.assign(task.meta, {
      storedAfterAccessEnded: { result, tabs: received.length },
    });
  } finally {
    for (const socket of sockets) await closeSocket(socket);
  }
}

const LONG_HISTORY_ROUNDS = 6;
const LONG_HISTORY_ROUND_CHARACTERS = 8_000;

async function longEmailHistoryJourney({ task }: TestContext): Promise<void> {
  const scenario = await installCollaborationScenario("email-history");
  const ownerSocket = await openSocket(
    emailSocketUrl(scenario.organisationId),
    scenario.owner.session,
  );
  const typed = new Y.Doc();
  try {
    const ownerSync = await requestEmailSync(
      ownerSocket,
      requiredEmailDocument(),
    );
    Y.applyUpdate(typed, ownerSync.missingUpdate.encode());
    const body = typed.getText("body");
    const updateBytes: number[] = [];
    for (let round = 1; round <= LONG_HISTORY_ROUNDS; round += 1) {
      const before = Y.encodeStateVector(typed);
      for (let index = 0; index < LONG_HISTORY_ROUND_CHARACTERS; index += 1)
        body.insert(0, index % 2 === 0 ? "a" : "b");
      const encoded = Y.encodeStateAsUpdate(typed, before);
      updateBytes.push(encoded.byteLength);
      const update = parseEmailDraftUpdate(encoded);
      if (!update.ok) throw new Error(update.error.code);
      const accepted = nextEmailMessage(ownerSocket, isEmailAccepted);
      ownerSocket.send(
        encodeEmailDraftClientMessage({
          kind: "submit_update",
          updateId: `long-history-${round}`,
          update: update.value,
        }),
      );
      await expect(accepted).resolves.toMatchObject({
        updateId: `long-history-${round}`,
      });
    }
    const storedBytes = Y.encodeStateAsUpdate(typed).byteLength;
    expect(storedBytes).toBeGreaterThan(256 * 1024);

    const editorSocket = await openSocket(
      emailSocketUrl(scenario.organisationId),
      scenario.editor.session,
    );
    const editorDoc = requiredEmailDocument();
    try {
      const opened = await firstEmailSyncOutcome(editorSocket, editorDoc);
      expect(opened.kind).toBe("sync_response");
      if (opened.kind !== "sync_response") return;
      applyEmailUpdate(editorDoc, opened.message.missingUpdate);
      expect(editorDoc.readField("body")).toBe(body.toString());
      expect(editorDoc.readField("body")).toHaveLength(
        LONG_HISTORY_ROUNDS * LONG_HISTORY_ROUND_CHARACTERS,
      );
      const artifact = {
        updateBytes,
        storedBytes,
        editorBodyCharacters: editorDoc.readField("body").length,
      };
      Object.assign(task.meta, { longEmailHistory: artifact });
      const written = await env.JOURNEY_ARTIFACTS.fetch(
        "http://artifacts/collaboration/long-email-history.json",
        { method: "PUT", body: JSON.stringify(artifact) },
      );
      expect(written.status, await written.text()).toBe(200);
    } finally {
      editorDoc.destroy();
      await closeSocket(editorSocket);
    }
  } finally {
    typed.destroy();
    await closeSocket(ownerSocket);
  }
}

function firstEmailSyncOutcome(
  socket: WebSocket,
  document: EmailDraftDoc,
): Promise<
  | Readonly<{
      kind: "sync_response";
      message: Variant<EmailDraftServerMessage, "sync_response">;
    }>
  | Readonly<{ kind: "failure"; code: string }>
  | Readonly<{ kind: "closed" }>
> {
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent): void => {
      const parsed = parseEmailDraftServerMessage(event.data);
      if (!parsed.ok) return;
      if (parsed.value.kind === "sync_response") {
        socket.removeEventListener("close", onClose);
        resolve({ kind: "sync_response", message: parsed.value });
      } else if (parsed.value.kind === "failure") {
        socket.removeEventListener("close", onClose);
        resolve({ kind: "failure", code: parsed.value.code });
      }
    };
    const onClose = (): void => {
      socket.removeEventListener("message", onMessage);
      resolve({ kind: "closed" });
    };
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose, { once: true });
    socket.send(
      encodeEmailDraftClientMessage({
        kind: "sync_request",
        stateVector: requiredEmailVector(document),
      }),
    );
  });
}

async function emailDraftJourney({ task }: TestContext): Promise<void> {
  const scenario = await installCollaborationScenario("email");
  await expectSharedThreadFailure(
    scenario,
    "not a URL",
    422,
    "draft_thread_link_invalid",
  );
  await expectSharedThreadFailure(
    scenario,
    "https://example.slack.com/archives/C1234567890/p1789012345123456",
    409,
    "draft_thread_unavailable",
  );
  await expect(
    scenario.organisation.readEmailDraft({
      organisationId: scenario.organisationId,
    }),
  ).resolves.toMatchObject({
    ok: true,
    value: { kind: "not_started", revision: 0 },
  });
  const ownerSocket = await openSocket(
    emailSocketUrl(scenario.organisationId),
    scenario.owner.session,
  );
  let editorSocket = await openSocket(
    emailSocketUrl(scenario.organisationId),
    scenario.editor.session,
  );
  const ownerDoc = requiredEmailDocument();
  const editorDoc = requiredEmailDocument();
  try {
    const [ownerSync, editorSync] = await Promise.all([
      requestEmailSync(ownerSocket, ownerDoc),
      requestEmailSync(editorSocket, editorDoc),
    ]);
    applyEmailUpdate(ownerDoc, ownerSync.missingUpdate);
    applyEmailUpdate(editorDoc, editorSync.missingUpdate);
    const beforeNoOp = await scenario.organisation.readEmailDraft({
      organisationId: scenario.organisationId,
    });
    if (!beforeNoOp.ok || beforeNoOp.value.kind !== "active") {
      throw new Error("email draft was not initialized");
    }
    const noOp = ownerDoc.syncUpdate(ownerSync.serverStateVector);
    if (!noOp.ok) throw new Error(noOp.error.code);
    const noOpAck = nextEmailMessage(ownerSocket, isEmailAccepted);
    ownerSocket.send(
      encodeEmailDraftClientMessage({
        kind: "submit_update",
        updateId: "email-no-op-sync",
        update: noOp.value,
      }),
    );
    await noOpAck;
    await expect(
      scenario.organisation.readEmailDraft({
        organisationId: scenario.organisationId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      value: { kind: "active", revision: beforeNoOp.value.revision },
    });
    const ownerUpdate = requiredEmailUpdate(
      ownerDoc.edit("subject", "Friday menu"),
    );
    const editorUpdate = requiredEmailUpdate(
      editorDoc.edit("body", "Fresh pastries are ready."),
    );
    const ownerAck = nextEmailMessage(ownerSocket, isEmailAccepted);
    const editorAck = nextEmailMessage(editorSocket, isEmailAccepted);
    const ownerBroadcast = nextEmailMessage(ownerSocket, isEmailBroadcast);
    const editorBroadcast = nextEmailMessage(editorSocket, isEmailBroadcast);
    ownerSocket.send(
      encodeEmailDraftClientMessage({
        kind: "submit_update",
        updateId: "email-owner",
        update: ownerUpdate,
      }),
    );
    editorSocket.send(
      encodeEmailDraftClientMessage({
        kind: "submit_update",
        updateId: "email-editor",
        update: editorUpdate,
      }),
    );
    await Promise.all([ownerAck, editorAck]);
    const [ownerRemote, editorRemote] = await Promise.all([
      ownerBroadcast,
      editorBroadcast,
    ]);
    if (
      ownerRemote.kind !== "update_broadcast" ||
      editorRemote.kind !== "update_broadcast"
    ) {
      throw new Error("email updates were not broadcast");
    }
    applyEmailUpdate(ownerDoc, ownerRemote.update);
    applyEmailUpdate(editorDoc, editorRemote.update);
    expect(ownerDoc.read()).toEqual(editorDoc.read());

    await closeSocket(editorSocket);
    requiredEmailUpdate(editorDoc.edit("preview", "Order for Saturday pickup"));
    editorSocket = await openSocket(
      emailSocketUrl(scenario.organisationId),
      scenario.editor.session,
    );
    const reconnect = await requestEmailSync(editorSocket, editorDoc);
    applyEmailUpdate(editorDoc, reconnect.missingUpdate);
    const offlineUpdate = editorDoc.syncUpdate(reconnect.serverStateVector);
    if (!offlineUpdate.ok) throw new Error(offlineUpdate.error.code);
    const offlineAck = nextEmailMessage(editorSocket, isEmailAccepted);
    const ownerOfflineBroadcast = nextEmailMessage(
      ownerSocket,
      isEmailBroadcast,
    );
    editorSocket.send(
      encodeEmailDraftClientMessage({
        kind: "submit_update",
        updateId: "email-offline-reconnect",
        update: offlineUpdate.value,
      }),
    );
    await Promise.all([offlineAck, ownerOfflineBroadcast]);

    const current = await scenario.organisation.readEmailDraft({
      organisationId: scenario.organisationId,
    });
    if (!current.ok || current.value.kind !== "active")
      throw new Error("email draft was not active");
    await fixtureDatabase()
      .prepare(
        "UPDATE organisation_onboarding SET lifecycle = 'active', activation_receipt_id = 'draft-origin-fixture', activated_at = ? WHERE organisation_id = ?",
      )
      .bind(Date.now(), scenario.organisationId)
      .run();
    const editRequest = emailChange(scenario, "email-agent-operation", [
      { field: "subject", oldText: "Friday", newText: "Weekend" },
    ]);
    const ownerAgentBroadcast = nextEmailMessage(ownerSocket, isEmailBroadcast);
    const editorAgentBroadcast = nextEmailMessage(
      editorSocket,
      isEmailBroadcast,
    );
    const outsider = await createControlClient(
      "collaboration-email-outsider",
      "email Outsider",
    );
    await expect(
      scenario.organisation.changeEmailDraft({
        ...editRequest,
        userId: outsider.identity.userId,
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "access_revoked" } });
    const edited = await scenario.organisation.changeEmailDraft(editRequest);
    expect(edited).toMatchObject({
      ok: true,
      value: {
        editId: expect.stringMatching(/^edit_[0-9a-f]{32}$/u),
        changed: true,
        revision: current.value.revision + 1,
      },
    });
    if (!edited.ok) throw new Error("The email draft took no change");
    await Promise.all([ownerAgentBroadcast, editorAgentBroadcast]);
    await expectEmailDraft(scenario.organisation, scenario, {
      subject: "Weekend menu",
      preview: "Order for Saturday pickup",
      body: "Fresh pastries are ready.",
    });
    await expect(
      scenario.organisation.changeEmailDraft(editRequest),
    ).resolves.toEqual(edited);
    await expectEmailDraft(scenario.organisation, scenario, {
      subject: "Weekend menu",
      preview: "Order for Saturday pickup",
      body: "Fresh pastries are ready.",
    });
    await expect(
      scenario.organisation.changeEmailDraft(
        emailChange(scenario, "email-agent-half", [
          { field: "subject", oldText: "Weekend", newText: "Holiday" },
          { field: "body", oldText: "No such passage", newText: "Nothing" },
        ]),
      ),
    ).resolves.toEqual({
      ok: false,
      error: { code: "passage_conflict", index: 1 },
    });
    await expectEmailDraft(scenario.organisation, scenario, {
      subject: "Weekend menu",
    });

    const concurrent = await concurrentEmailAgents(scenario, ownerSocket);
    Object.assign(task.meta, { concurrentEmailAgents: concurrent });
    const review = await postReview(
      emailReviewUrl(scenario.organisationId),
      scenario.owner.session,
    );
    expect(review).toMatchObject({
      ok: true,
      value: {
        documentId: "active",
        draft: {
          subject: "Weekend menu",
          preview: "Order for Sunday pickup",
          body: "Warm pastries are ready.",
        },
      },
    });
    await evictDurableObject(scenario.organisation);
    const restored = await requireActiveOrganisationActor({
      env,
      organisationId: scenario.organisationId,
      now: Date.now(),
    });
    const undo = {
      ...editRequest,
      key: "email-agent-undo",
      change: { kind: "undo" as const, editId: edited.value.editId },
    };
    const undone = await restored.changeEmailDraft(undo);
    expect(undone).toMatchObject({ ok: true, value: { changed: true } });
    if (!undone.ok) throw new Error("The email draft took no undo");
    await expect(
      restored.changeEmailDraft({ ...undo, key: "email-agent-undo-again" }),
    ).resolves.toEqual({
      ok: true,
      value: { ...undone.value, changed: false },
    });
    Object.assign(task.meta, {
      recordAfterEviction: "the undo read its record; later changes stayed",
    });
    await expectEmailDraft(restored, scenario, {
      subject: "Friday menu",
      preview: "Order for Sunday pickup",
      body: "Warm pastries are ready.",
    });
    Object.assign(task.meta, {
      recordRetention: await recordRetentionSteps(
        scenario,
        undone.value.editId,
        review,
      ),
    });
  } finally {
    ownerDoc.destroy();
    editorDoc.destroy();
    await closeSocket(ownerSocket);
    await closeSocket(editorSocket);
  }
}

async function recordRetentionSteps(
  scenario: CollaborationScenario,
  firstEditId: string,
  firstReview: unknown,
): Promise<Record<string, unknown>> {
  const eightDaysAgo = Date.now() - 8 * 24 * 60 * 60 * 1_000;
  await runInDurableObject(
    scenario.organisation,
    (_actor: OrganisationDO, state: DurableObjectState) => {
      state.storage.sql.exec(
        "UPDATE collaboration_draft_edit SET created_at = ? WHERE room_kind = 'email_draft' AND edit_id = ?",
        eightDaysAgo,
        firstEditId,
      );
    },
  );
  await expect(
    scenario.organisation.changeEmailDraft({
      ...emailChange(scenario, "email-agent-late-undo", []),
      change: { kind: "undo", editId: firstEditId },
    }),
  ).resolves.toEqual({ ok: false, error: { code: "edit_missing" } });

  const edited = await scenario.organisation.changeEmailDraft(
    emailChange(scenario, "email-agent-week-later", [
      { field: "subject", oldText: "Friday", newText: "Holiday" },
    ]),
  );
  expect(edited).toMatchObject({ ok: true, value: { changed: true } });
  if (!edited.ok) throw new Error("The email draft took no later change");

  const secondReview = await postReview(
    emailReviewUrl(scenario.organisationId),
    scenario.owner.session,
  );
  expect(secondReview).toMatchObject({
    ok: true,
    value: { draft: { subject: "Holiday menu" } },
  });
  const stored = await runInDurableObject(
    scenario.organisation,
    (_actor: OrganisationDO, state: DurableObjectState) => ({
      records: state.storage.sql
        .exec<{ id: string }>(
          "SELECT edit_id AS id FROM collaboration_draft_edit WHERE room_kind = 'email_draft' ORDER BY edit_id",
        )
        .toArray()
        .map((row) => row.id),
      reviews: state.storage.sql
        .exec<{ id: string }>("SELECT review_id AS id FROM email_draft_review")
        .toArray()
        .map((row) => row.id),
    }),
  );
  expect(stored.records).toContain(edited.value.editId);
  expect(stored.records).not.toContain(firstEditId);
  expect(stored.reviews).toEqual([reviewId(secondReview)]);
  expect(stored.reviews).not.toContain(reviewId(firstReview));
  return {
    undoAfterEightDays: "found no record",
    records: stored.records.length,
    reviewsKept: stored.reviews.length,
  };
}

function reviewId(review: unknown): string {
  if (!isRecord(review) || !isRecord(review.value))
    throw new Error("No review");
  return String(review.value.reviewId);
}

async function expectSharedThreadFailure(
  scenario: CollaborationScenario,
  threadUrl: string,
  status: number,
  code: string,
): Promise<void> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${scenario.organisationId}/collaboration/email-draft/shared-thread`,
    {
      method: "PUT",
      headers: {
        ...controlReadHeaders(scenario.owner.session),
        Origin: PUBLIC_ORIGIN,
        "content-type": "application/json",
        "x-pantry-csrf": scenario.owner.session.csrfToken,
      },
      body: JSON.stringify({ threadUrl }),
    },
  );
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toMatchObject({
    ok: false,
    error: code,
  });
}

async function menuDraftJourney(): Promise<void> {
  const scenario = await installCollaborationScenario("menu");
  const socket = await openSocket(
    menuSocketUrl(scenario.organisationId),
    scenario.owner.session,
  );
  const document = requiredMenuDocument();
  try {
    const sync = await requestMenuSync(socket, document);
    applyMenuUpdate(document, sync.missingUpdate);
    expect(document.read().sections).toEqual([
      { id: "section_main", title: "Menu", order: 0 },
    ]);
    const sectionUpdate = requiredMenuUpdate(
      document.addSection({
        id: "section_pastries",
        title: "Pastries",
        order: 1,
      }),
    );
    await submitMenuUpdate(socket, "menu-section", sectionUpdate);
    const itemUpdate = requiredMenuUpdate(
      document.addItem({
        id: "item_croissant",
        productId: "product_croissant",
        displayName: "Butter croissant",
        description: "Flaky and warm",
        placement: { sectionId: "section_pastries", order: 0 },
      }),
    );
    await submitMenuUpdate(socket, "menu-item", itemUpdate);
    const review = await postReview(
      menuReviewUrl(scenario.organisationId),
      scenario.owner.session,
    );
    expect(review).toMatchObject({
      ok: true,
      value: {
        documentId: "cafe-menu",
        draft: {
          sections: expect.arrayContaining([
            { id: "section_pastries", title: "Pastries", order: 1 },
          ]),
          items: [{ id: "item_croissant", productId: "product_croissant" }],
        },
      },
    });
    const savedVector = document.stateVector();
    if (!savedVector.ok) throw new Error(savedVector.error.code);
    for (let index = 1; index < 200; index++) {
      requiredMenuUpdate(
        document.addItem({
          id: `item_${index}`,
          productId: `product_${index}`,
          displayName: "Name ".repeat(200),
          description: "Description ".repeat(83),
          placement: { sectionId: "section_main", order: index },
        }),
      );
    }
    await submitMenuUpdate(
      socket,
      "large-menu",
      requiredMenuUpdate(document.syncUpdate(savedVector.value)),
    );
  } finally {
    document.destroy();
    await closeSocket(socket);
  }

  await evictDurableObject(scenario.organisation);
  const response = await exports.default.fetch(
    menuSnapshotUrl(scenario.organisationId),
    {
      headers: controlReadHeaders(scenario.owner.session),
    },
  );
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toMatchObject({
    ok: true,
    value: {
      draft: {
        items: expect.arrayContaining([
          {
            id: "item_croissant",
            productId: "product_croissant",
            displayName: "Butter croissant",
            description: "Flaky and warm",
            placement: { sectionId: "section_pastries", order: 0 },
          },
        ]),
      },
    },
  });
  const reconnected = await openSocket(
    menuSocketUrl(scenario.organisationId),
    scenario.owner.session,
  );
  const replica = requiredMenuDocument();
  try {
    const sync = await requestMenuSync(reconnected, replica);
    applyMenuUpdate(replica, sync.missingUpdate);
    expect(replica.read().items).toHaveLength(200);
    expect(replica.read().items[0]?.description).toBe(
      "Description ".repeat(83),
    );
  } finally {
    replica.destroy();
    await closeSocket(reconnected);
  }
}

async function menuRoomHibernationJourney(): Promise<void> {
  const scenario = await installCollaborationScenario("sleep");
  const url = menuSocketUrl(scenario.organisationId);
  const owner = await openSocket(url, scenario.owner.session);
  const editor = await openSocket(url, scenario.editor.session);
  const silent = await openSocket(url, scenario.owner.session);
  const ownerDoc = requiredMenuDocument();
  const editorDoc = requiredMenuDocument();
  const silentDoc = requiredMenuDocument();
  try {
    const ownerSync = await requestMenuSync(owner, ownerDoc);
    applyMenuUpdate(ownerDoc, ownerSync.missingUpdate);
    const editorSync = await requestMenuSync(editor, editorDoc);
    applyMenuUpdate(editorDoc, editorSync.missingUpdate);
    const silentSync = await requestMenuSync(silent, silentDoc);

    const opened = await runInDurableObject(
      scenario.organisation,
      readSocketSweep,
    );
    expect(opened.dueAt).not.toBeNull();
    expect(opened.dueAt).toBeLessThanOrEqual(Date.now() + 300_000);
    expect(opened.alarmAt).not.toBeNull();
    expect(opened.alarmAt).toBeLessThanOrEqual(opened.dueAt ?? 0);

    const selected = nextMenuMessage(editor, (message) =>
      hasSelection(message, ownerSync.sessionId, "section_main"),
    );
    owner.send(
      encodeMenuDraftClientMessage({
        kind: "presence_update",
        state: "editing",
        selection: { kind: "section", sectionId: "section_main" },
      }),
    );
    await selected;

    await evictDurableObject(scenario.organisation);
    expect([owner, editor, silent].map(socketState)).toEqual([
      WebSocket.OPEN,
      WebSocket.OPEN,
      WebSocket.OPEN,
    ]);
    await expectPong(editor);

    const broadcast = nextMenuMessage(editor, isMenuBroadcast);
    await submitMenuUpdate(
      owner,
      "after-wake",
      requiredMenuUpdate(
        ownerDoc.addSection({
          id: "section_drinks",
          title: "Drinks",
          order: 1,
        }),
      ),
    );
    const received = await broadcast;
    if (received.kind !== "update_broadcast")
      throw new Error("menu edit was not broadcast");
    applyMenuUpdate(editorDoc, received.update);
    expect(editorDoc.read().sections).toContainEqual({
      id: "section_drinks",
      title: "Drinks",
      order: 1,
    });

    const restored = nextMenuMessage(editor, (message) =>
      hasPointer(message, ownerSync.sessionId),
    );
    owner.send(
      encodeMenuDraftClientMessage({
        kind: "pointer_update",
        position: { x: 0.5, y: 0.25 },
      }),
    );
    const presence = await restored;
    expect(participant(presence, ownerSync.sessionId)).toMatchObject({
      state: "editing",
      selection: { kind: "section", sectionId: "section_main" },
      pointer: { position: { x: 0.5, y: 0.25 } },
    });

    await evictDurableObject(scenario.organisation);
    await revokeMembership(
      scenario.organisationId,
      scenario.editor.identity.userId,
    );
    await expectPong(owner);
    await runInDurableObject(
      scenario.organisation,
      ageSocket.bind(null, silentSync.sessionId),
    );
    const revoked = nextMenuMessage(editor, isMenuFailure);
    const silentClosed = nextCloseCode(silent);
    const remaining = nextMenuMessage(
      owner,
      (message) =>
        message.kind === "presence_changed" &&
        message.participants.length === 1,
    );
    await runArmedAlarm(scenario.organisation);
    await expect(revoked).resolves.toMatchObject({
      kind: "failure",
      code: "access_revoked",
    });
    await silentClosed;
    const alone = await remaining;
    expect(
      alone.kind === "presence_changed"
        ? alone.participants.map((entry) => entry.sessionId)
        : [],
    ).toEqual([ownerSync.sessionId]);
    const swept = await runInDurableObject(
      scenario.organisation,
      readSocketSweep,
    );
    expect(swept.dueAt).toBeGreaterThan(Date.now() + 290_000);

    await closeSocket(owner);
    await runInDurableObject(scenario.organisation, dueSocketSweepNow);
    await runArmedAlarm(scenario.organisation);
    await expect(
      runInDurableObject(scenario.organisation, readSocketSweep),
    ).resolves.toMatchObject({ dueAt: null });
  } finally {
    ownerDoc.destroy();
    editorDoc.destroy();
    silentDoc.destroy();
    await Promise.all([owner, editor, silent].map(closeSocket));
  }
}

async function presenceAccessReuseJourney({
  task,
}: TestContext): Promise<void> {
  const scenario = await installCollaborationScenario("presence-reuse");
  const url = menuSocketUrl(scenario.organisationId);
  const owner = await openSocket(url, scenario.owner.session);
  const contentTab = await openSocket(url, scenario.editor.session);
  const presenceTab = await openSocket(url, scenario.editor.session);
  const ownerDoc = requiredMenuDocument();
  const contentDoc = requiredMenuDocument();
  const presenceDoc = requiredMenuDocument();
  try {
    const ownerSync = await requestMenuSync(owner, ownerDoc);
    await requestMenuSync(contentTab, contentDoc);
    await requestMenuSync(presenceTab, presenceDoc);
    const checkedAt = Date.now();
    await revokeMembership(
      scenario.organisationId,
      scenario.editor.identity.userId,
    );

    const contentRefused = nextMenuMessage(contentTab, isMenuFailure);
    const contentClosed = nextCloseCode(contentTab);
    contentTab.send(
      encodeMenuDraftClientMessage({
        kind: "sync_request",
        stateVector: requiredMenuVector(contentDoc),
      }),
    );
    await expect(contentRefused).resolves.toMatchObject({
      kind: "failure",
      code: "access_revoked",
    });
    await contentClosed;

    const pointers = [0.1, 0.2, 0.3];
    for (const x of pointers) {
      const seen = nextMenuMessage(presenceTab, (message) =>
        hasPointerAt(message, ownerSync.sessionId, x),
      );
      owner.send(
        encodeMenuDraftClientMessage({
          kind: "pointer_update",
          position: { x, y: 0.5 },
        }),
      );
      await seen;
    }
    const reusedFor = Date.now() - checkedAt;
    expect(
      reusedFor,
      "the pointer frames ran inside the reuse window",
    ).toBeLessThan(PRESENCE_ACCESS_REUSE_MS);

    await new Promise((resolve) =>
      setTimeout(
        resolve,
        Math.max(0, checkedAt + PRESENCE_ACCESS_REUSE_MS + 500 - Date.now()),
      ),
    );
    const presenceRefused = nextMenuMessage(presenceTab, isMenuFailure);
    const alone = nextMenuMessage(
      owner,
      (message) =>
        message.kind === "presence_changed" &&
        message.participants.length === 1,
    );
    owner.send(
      encodeMenuDraftClientMessage({
        kind: "pointer_update",
        position: { x: 0.9, y: 0.5 },
      }),
    );
    await expect(presenceRefused).resolves.toMatchObject({
      kind: "failure",
      code: "access_revoked",
    });
    const remaining = await alone;
    expect(
      remaining.kind === "presence_changed"
        ? remaining.participants.map((entry) => entry.sessionId)
        : [],
    ).toEqual([ownerSync.sessionId]);
    Object.assign(task.meta, {
      presenceAccessReuse: {
        contentAfterRevocation: "refused at once",
        pointerFramesInsideWindow: pointers.length,
        insideWindowMs: reusedFor,
        presenceRefusedAfterMs: Date.now() - checkedAt,
      },
    });
  } finally {
    ownerDoc.destroy();
    contentDoc.destroy();
    presenceDoc.destroy();
    await Promise.all([owner, contentTab, presenceTab].map(closeSocket));
  }
}

async function pointerAnchorJourney({ task }: TestContext): Promise<void> {
  const scenario = await installCollaborationScenario("pointer-anchor");
  const meter = new WriteMeter();
  const base = `https://localhost/v1/control/organisations/${scenario.organisationId}/commerce/costs/sheet/socket`;
  const reading = `${base}?${COLLABORATION_POINTER_ANCHOR_QUERY}=1`;
  const owner = new CostsSheetRoomClient(
    await openSocket(reading, scenario.owner.session),
  );
  const editor = new CostsSheetRoomClient(
    await openSocket(reading, scenario.editor.session),
  );
  const oldSocket = await openSocket(base, scenario.editor.session);
  const oldFrames: string[] = [];
  oldSocket.addEventListener("message", (event: MessageEvent) => {
    if (typeof event.data === "string") oldFrames.push(event.data);
  });
  const oldPage = new CostsSheetRoomClient(oldSocket);
  const longKey = new CostsSheetRoomClient(
    await openSocket(reading, scenario.editor.session),
  );
  const pointerOf = (page: CostsSheetRoomClient, sessionId: string): unknown =>
    page.participants.find((entry) => entry.sessionId === sessionId)?.pointer ??
    null;
  try {
    const ownerSync = await owner.sync();
    await editor.sync();
    const oldSync = await oldPage.sync();
    await longKey.sync();

    const cell = "product:prod_croissant:price";
    owner.sendPointer({ x: 0.25, y: 0.5 }, cell);
    await expect
      .poll(() => pointerOf(editor, ownerSync.sessionId))
      .toMatchObject({ position: { x: 0.25, y: 0.5 }, anchor: cell });
    await expect.poll(() => oldPage.participants.length).toBe(4);
    expect(pointerOf(oldPage, ownerSync.sessionId)).toBeNull();
    expect(oldFrames.join("")).not.toContain('"anchor"');

    owner.sendPointer({ x: 0.4, y: 0.6 });
    await expect
      .poll(() => pointerOf(oldPage, ownerSync.sessionId))
      .toMatchObject({ position: { x: 0.4, y: 0.6 } });
    expect(
      Object.keys(pointerOf(oldPage, ownerSync.sessionId) as object).sort(),
    ).toEqual(["position", "updatedAt"]);

    oldPage.sendPointer({ x: 0.1, y: 0.2 });
    await expect
      .poll(() => pointerOf(owner, oldSync.sessionId))
      .toMatchObject({ position: { x: 0.1, y: 0.2 } });
    expect(oldPage.failures).toEqual([]);
    expect(oldSocket.readyState).toBe(WebSocket.OPEN);

    const refused = nextCloseCode(longKey.socket);
    longKey.sendPointer({ x: 0.5, y: 0.5 }, "k".repeat(257));
    await refused;
    expect(longKey.failures).toEqual(["invalid_message"]);
    await expect.poll(() => owner.participants.length).toBe(3);

    const before = meter.d1Statements();
    const startedAt = Date.now();
    let frames = 0;
    while (Date.now() - startedAt < 12_000) {
      const x = (frames % 100) / 100;
      owner.sendPointer({ x, y: 0.5 }, cell);
      editor.sendPointer({ x, y: 0.25 });
      frames += 2;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await expect
      .poll(() => pointerOf(editor, ownerSync.sessionId))
      .toMatchObject({ anchor: cell });
    const statements = meter.d1Statements() - before;
    expect(
      statements,
      `D1 statements for ${frames} pointer frames`,
    ).toBeLessThanOrEqual(2 * (5 + 3 * 5));
    expect(frames).toBeGreaterThan(150);

    const evidence = {
      pages: {
        owner: "sends the cell under the pointer",
        editor: "reads the cell",
        old: "a bundle from before Plan 111",
      },
      oldPageFrames: oldFrames.length,
      oldPageFailures: oldPage.failures,
      pointerFramesIn12Seconds: frames,
      d1StatementsIn12Seconds: statements,
    };
    Object.assign(task.meta, { pointerAnchor: evidence });
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-111/pointer-anchor.json",
      { method: "PUT", body: JSON.stringify(evidence) },
    );
    expect(written.status).toBe(200);
  } finally {
    await Promise.all(
      [owner, editor, oldPage, longKey].map((page) => page.close()),
    );
  }
}

function hasPointerAt(
  message: MenuDraftServerMessage,
  sessionId: string,
  x: number,
): boolean {
  return participant(message, sessionId)?.pointer?.position.x === x;
}

async function readSocketSweep(
  _instance: OrganisationDO,
  state: DurableObjectState,
): Promise<Readonly<{ dueAt: number | null; alarmAt: number | null }>> {
  const row = state.storage.sql
    .exec<{ due_at: number }>(
      "SELECT due_at FROM hibernatable_socket_sweep WHERE singleton = 1",
    )
    .toArray()[0];
  return {
    dueAt: row?.due_at ?? null,
    alarmAt: await state.storage.getAlarm(),
  };
}

async function ageSocket(
  sessionId: string,
  _instance: OrganisationDO,
  state: DurableObjectState,
): Promise<void> {
  for (const socket of state.getWebSockets()) {
    const attachment: unknown = socket.deserializeAttachment();
    if (
      typeof attachment === "object" &&
      attachment !== null &&
      "sessionId" in attachment &&
      attachment.sessionId === sessionId
    )
      socket.serializeAttachment({
        ...attachment,
        lastMessageAt: Date.now() - 100_000,
      });
  }
  await dueSocketSweepNow(_instance, state);
}

function socketState(socket: WebSocket): number {
  return socket.readyState;
}

function participant(
  message: MenuDraftServerMessage,
  sessionId: string,
): MenuDraftParticipant | undefined {
  return message.kind === "presence_changed"
    ? message.participants.find((entry) => entry.sessionId === sessionId)
    : undefined;
}

function hasSelection(
  message: MenuDraftServerMessage,
  sessionId: string,
  sectionId: string,
): boolean {
  const selection = participant(message, sessionId)?.selection;
  return selection?.kind === "section" && selection.sectionId === sectionId;
}

function hasPointer(
  message: MenuDraftServerMessage,
  sessionId: string,
): boolean {
  return (participant(message, sessionId)?.pointer ?? null) !== null;
}

function isMenuBroadcast(message: MenuDraftServerMessage): boolean {
  return message.kind === "update_broadcast";
}

function isMenuFailure(message: MenuDraftServerMessage): boolean {
  return message.kind === "failure";
}

async function revokeMembership(
  organisationId: OrganisationId,
  userId: string,
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      `UPDATE service_role_grant
        SET status = 'revoked', revoked_at = ?
      WHERE organisation_id = ? AND user_id = ?`,
    )
    .bind(Date.now(), organisationId, userId)
    .run();
}

async function installCollaborationScenario(
  label: string,
): Promise<CollaborationScenario> {
  const now = Date.now() - 1_000;
  const owner = await createControlClient(
    `collaboration-${label}-owner`,
    `${label} Owner`,
  );
  const editor = await createControlClient(
    `collaboration-${label}-editor`,
    `${label} Editor`,
  );
  const created = await requireOrganisationBootstrap({
    env,
    owner: owner.identity,
    organisationName: `Collaboration ${label}`,
    environment: "development",
    placement: TEST_PLACEMENT,
    mutation: organisationBootstrapMutation(owner.identity, now),
    now,
  });
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(
        created.organisationId,
        `person_collaboration_${label}`,
        editor.identity.displayName,
      ),
    fixtureDatabase()
      .prepare(
        `INSERT INTO service_role_grant
        (organisation_id, user_id, person_id, role, status, created_at, revoked_at)
       VALUES (?, ?, ?, 'operator', 'active', ?, NULL)`,
      )
      .bind(
        created.organisationId,
        editor.identity.userId,
        `person_collaboration_${label}`,
        now,
      ),
  ]);
  await ensureCreatedOrganisationActor({
    env,
    organisationId: created.organisationId,
    now,
  });
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: created.organisationId,
    now,
  });
  return {
    organisationId: created.organisationId,
    owner,
    editor,
    organisation,
  };
}

function requestEmailSync(
  socket: WebSocket,
  document: EmailDraftDoc,
): Promise<Variant<EmailDraftServerMessage, "sync_response">> {
  const response = nextEmailMessage(socket, isEmailSync);
  socket.send(
    encodeEmailDraftClientMessage({
      kind: "sync_request",
      stateVector: requiredEmailVector(document),
    }),
  );
  return response.then(requireEmailSync);
}

function requestMenuSync(
  socket: WebSocket,
  document: MenuDraftDoc,
): Promise<Variant<MenuDraftServerMessage, "sync_response">> {
  const response = nextMenuMessage(socket, isMenuSync);
  socket.send(
    encodeMenuDraftClientMessage({
      kind: "sync_request",
      stateVector: requiredMenuVector(document),
    }),
  );
  return response.then(requireMenuSync);
}

async function submitMenuUpdate(
  socket: WebSocket,
  updateId: string,
  update: MenuDraftUpdate,
): Promise<void> {
  const accepted = nextMenuMessage(socket, isMenuAccepted);
  socket.send(
    encodeMenuDraftClientMessage({ kind: "submit_update", updateId, update }),
  );
  await expect(accepted).resolves.toMatchObject({
    kind: "update_accepted",
    updateId,
  });
}

function nextEmailMessage(
  socket: WebSocket,
  accept: (message: EmailDraftServerMessage) => boolean,
): Promise<EmailDraftServerMessage> {
  return nextMessage(socket, parseEmailDraftServerMessage, accept);
}

function nextMenuMessage(
  socket: WebSocket,
  accept: (message: MenuDraftServerMessage) => boolean,
): Promise<MenuDraftServerMessage> {
  return nextMessage(socket, parseMenuDraftServerMessage, accept);
}

function nextMessage<Message>(
  socket: WebSocket,
  parse: (
    frame: unknown,
  ) => Readonly<{ ok: true; value: Message }> | Readonly<{ ok: false }>,
  accept: (message: Message) => boolean,
): Promise<Message> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent): void => {
      const parsed = parse(event.data);
      if (!parsed.ok || !accept(parsed.value)) return;
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      resolve(parsed.value);
    };
    const onClose = (): void => {
      socket.removeEventListener("message", onMessage);
      reject(
        new Error("collaboration socket closed before its expected message"),
      );
    };
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose, { once: true });
  });
}

async function postReview(
  url: string,
  session: IssuedControlSession,
): Promise<unknown> {
  const response = await exports.default.fetch(url, {
    method: "POST",
    headers: {
      ...controlReadHeaders(session),
      Origin: PUBLIC_ORIGIN,
      "content-type": "application/json",
      "x-pantry-csrf": session.csrfToken,
    },
    body: "{}",
  });
  expect(response.status).toBe(200);
  return response.json();
}

function requiredEmailDocument(): EmailDraftDoc {
  const result = EmailDraftDoc.create();
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function requiredMenuDocument(): MenuDraftDoc {
  return MenuDraftDoc.createReplica();
}

function requiredEmailUpdate(
  result: ReturnType<EmailDraftDoc["edit"]>,
): EmailDraftUpdate {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function requiredMenuUpdate(
  result:
    | ReturnType<MenuDraftDoc["addSection"]>
    | ReturnType<MenuDraftDoc["addItem"]>,
): MenuDraftUpdate {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function requiredEmailVector(document: EmailDraftDoc): EmailDraftStateVector {
  const result = document.stateVector();
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function requiredMenuVector(document: MenuDraftDoc): MenuDraftStateVector {
  const result = document.stateVector();
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function applyEmailUpdate(
  document: EmailDraftDoc,
  update: EmailDraftUpdate,
): void {
  const result = document.apply(update);
  if (!result.ok) throw new Error(result.error.code);
}

function applyMenuUpdate(
  document: MenuDraftDoc,
  update: MenuDraftUpdate,
): void {
  const result = document.apply(update);
  if (!result.ok) throw new Error(result.error.code);
}

function requireEmailSync(
  message: EmailDraftServerMessage,
): Variant<EmailDraftServerMessage, "sync_response"> {
  if (message.kind !== "sync_response")
    throw new Error("email sync response missing");
  return message;
}

function requireMenuSync(
  message: MenuDraftServerMessage,
): Variant<MenuDraftServerMessage, "sync_response"> {
  if (message.kind !== "sync_response")
    throw new Error("menu sync response missing");
  return message;
}

function isEmailSync(message: EmailDraftServerMessage): boolean {
  return message.kind === "sync_response";
}
function isEmailAccepted(message: EmailDraftServerMessage): boolean {
  return message.kind === "update_accepted";
}
function isEmailBroadcast(message: EmailDraftServerMessage): boolean {
  return message.kind === "update_broadcast";
}
function isMenuSync(message: MenuDraftServerMessage): boolean {
  return message.kind === "sync_response";
}
function isMenuAccepted(message: MenuDraftServerMessage): boolean {
  return message.kind === "update_accepted";
}

function emailSocketUrl(organisationId: OrganisationId): string {
  return `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/collaboration/email-draft/socket`;
}

function emailReviewUrl(organisationId: OrganisationId): string {
  return `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/collaboration/email-draft/review`;
}

function menuSocketUrl(organisationId: OrganisationId): string {
  return `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/collaboration/menu-draft/socket`;
}

function menuReviewUrl(organisationId: OrganisationId): string {
  return `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/collaboration/menu-draft/review`;
}

function menuSnapshotUrl(organisationId: OrganisationId): string {
  return `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/collaboration/menu-draft`;
}

async function concurrentEmailAgents(
  scenario: CollaborationScenario,
  socket: WebSocket,
) {
  const first = emailChange(
    scenario,
    "concurrent-preview",
    [{ field: "preview", oldText: "Saturday", newText: "Sunday" }],
    "Pickup editor",
  );
  const second = emailChange(
    scenario,
    "concurrent-body",
    [{ field: "body", oldText: "Fresh", newText: "Warm" }],
    "Copy editor",
  );
  const observer = new EmailAgentObserver(socket);
  try {
    const results = await Promise.all([
      scenario.organisation.changeEmailDraft(first),
      scenario.organisation.changeEmailDraft(second),
    ]);
    expect(results).toMatchObject([
      { ok: true, value: { changed: true } },
      { ok: true, value: { changed: true } },
    ]);
    await expectEmailDraft(scenario.organisation, scenario, {
      preview: "Order for Sunday pickup",
      body: "Warm pastries are ready.",
    });
    expect(observer.invalidFrames).toBe(0);
    const visibleNames = observer.frames.flat().map(agentName);
    expect(visibleNames).toContain("Pickup editor");
    expect(visibleNames).toContain("Copy editor");
    await expect
      .poll(() => observer.frames.at(-1), { timeout: 15_000 })
      .toEqual([]);
    return {
      actors: ["Pickup editor", "Copy editor"],
      concurrentRequests: true,
      maximumVisibleCursors: Math.max(...observer.frames.map(agentCount)),
      bothChanges: "kept",
    };
  } finally {
    observer.close();
  }
}

type EmailPassage = Readonly<{
  field: "subject" | "preview" | "body";
  oldText: string;
  newText: string;
}>;

function emailChange(
  scenario: CollaborationScenario,
  key: string,
  edits: readonly EmailPassage[],
  displayName = "Menu editor",
) {
  return {
    organisationId: scenario.organisationId,
    change: { kind: "edit" as const, edits },
    key,
    userId: scenario.editor.identity.userId,
    through: "agent" as const,
    agent: { sessionId: `session_${key}`, displayName },
  };
}

async function expectEmailDraft(
  organisation: Pick<DurableObjectStub<OrganisationDO>, "readEmailDraft">,
  scenario: CollaborationScenario,
  draft: Partial<Record<EmailPassage["field"], string>>,
): Promise<void> {
  await expect(
    organisation.readEmailDraft({ organisationId: scenario.organisationId }),
  ).resolves.toMatchObject({ ok: true, value: { kind: "active", draft } });
}

function agentName(
  activity: import("@kiji-kinetics/collaboration").CollaborationAgentActivity,
): string {
  return activity.agent.displayName;
}
function agentCount(
  agents: readonly import("@kiji-kinetics/collaboration").CollaborationAgentActivity[],
): number {
  return agents.length;
}

class EmailAgentObserver {
  invalidFrames = 0;
  readonly frames: (readonly import("@kiji-kinetics/collaboration").CollaborationAgentActivity[])[] =
    [];
  readonly receive = this.message.bind(this);
  constructor(readonly socket: WebSocket) {
    socket.addEventListener("message", this.receive);
  }
  message(event: MessageEvent): void {
    const parsed = parseEmailDraftServerMessage(event.data);
    if (!parsed.ok) this.invalidFrames++;
    if (parsed.ok && parsed.value.kind === "presence_changed")
      this.frames.push(parsed.value.agents);
  }
  close(): void {
    this.socket.removeEventListener("message", this.receive);
  }
}

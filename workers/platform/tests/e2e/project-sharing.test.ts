import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  fixtureDatabase,
  organisationDatabase,
  onboardFixtureOrganisation,
  publishGlobalOrganisation,
  rootPlacement,
} from "./organisation-database";
import { ensureInitialOrganisationPlacement } from "@kiji-kinetics/tenancy/data/shared-rows/placement-row";
import { newConversationId } from "@kiji-kinetics/control-api";
import { parseSessionId } from "@kiji-kinetics/kernel/ids";
import type { Conversation } from "@kiji-kinetics/conversation/chat/conversation";
import {
  readConversation,
  saveConversation,
} from "@kiji-kinetics/conversation/chat/store";
import { readProjectDirectory } from "@kiji-kinetics/conversation/chat/projects";
import { conversationCaseIdentity } from "@kiji-kinetics/conversation/chat/conversation-access";
import { prepareProjectSnapshot } from "@kiji-kinetics/conversation/projects/context";
import { storedProjectPlacement } from "@kiji-kinetics/conversation/chat/project-context-binding";
import {
  insertDefaultProject,
  requireDefaultProjectId,
} from "../fixtures/default-project";
import {
  bindConversationTurnAccess,
  authorizeChatTurnAccess,
} from "@kiji-kinetics/conversation/chat/turn-access";
import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { newProjectId, type UserId } from "@kiji-kinetics/control-api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { platformConversation } from "./chat-journey-support";
import { commerceClient } from "./commerce-support";
import { type OrganisationClient } from "./organisation-fixture";
import {
  newOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  archiveChat,
  createSharedProject,
  pinChat,
  press,
  refusalOf,
  setProjectMember,
  shareChat,
  shareProject,
} from "./project-support";

it(
  "shares project context with explicit roles, protects the last owner, and revokes live member access",
  projectMembershipJourney,
);

async function projectMembershipJourney(context: TestContext): Promise<void> {
  const organisationId = newOrganisationId();
  await insertOrganisation(organisationId, "Project team");
  const { organisationId: otherOrganisationId } =
    await onboardFixtureOrganisation("Other team");
  await insertDefaultProject(fixtureDatabase(), organisationId);
  const owner = await createMember(organisationId, "Owner");
  const editor = await createMember(organisationId, "Editor");
  const viewer = await createMember(organisationId, "Viewer");
  const outsider = await createMember(organisationId, "Unrelated member");
  const foreign = await createMember(otherOrganisationId, "Foreign member");
  await assignOwner(organisationId, owner);
  const projectId = newProjectId();
  await fixtureDatabase()
    .prepare(
      `INSERT INTO project
    (organisation_id, user_id, project_id, name, brief, references_json, revision, content_revision, created_at, updated_at)
    VALUES (?, ?, ?, 'Autumn launch', 'Plan the launch together.', '[]', 1, 1, ?, ?)`,
    )
    .bind(organisationId, owner.userId, projectId, Date.now(), Date.now())
    .run();
  const path = `/v1/control/organisations/${organisationId}/projects/${projectId}/access`;
  expect((await requestAccess(owner.session, path, null)).status).toBe(200);
  expect((await requestAccess(editor.session, path, null)).status).toBe(404);
  const people = [
    { userId: editor.userId, role: "editor" },
    { userId: viewer.userId, role: "viewer" },
  ] as const;
  await shareProject(owner, projectId, people);
  expect(
    await refusalOf(owner, "project.share", { projectId, members: [] }),
  ).toBe("project_shared_already");
  expect(
    await (await requestAccess(editor.session, path, null)).json(),
  ).toMatchObject({
    access: { kind: "shared", role: "editor", accessRevision: 1 },
    members: expect.arrayContaining([
      expect.objectContaining({ userId: viewer.userId, role: "viewer" }),
    ]),
  });
  expect((await requestAccess(viewer.session, path, null)).status).toBe(200);
  expect((await requestAccess(outsider.session, path, null)).status).toBe(404);
  expect((await requestAccess(foreign.session, path, null)).status).toBe(404);
  const directoryPath = `/v1/control/organisations/${organisationId}/chat/projects`;
  const edit = {
    projectId,
    name: "Autumn launch",
    brief: "Editors can update the shared brief.",
    references: [],
  };
  await press(editor, "project.edit", { ...edit, revision: 1 });
  expect(
    await refusalOf(viewer, "project.edit", { ...edit, revision: 2 }),
  ).toBe("project_unavailable");
  const visible = await requestAccess(editor.session, directoryPath, null);
  expect(await visible.json()).toMatchObject({
    projects: [
      expect.objectContaining({
        id: projectId,
        brief: "Editors can update the shared brief.",
        access: { kind: "shared", role: "editor", accessRevision: 1 },
      }),
    ],
  });
  const removeOwner = { projectId, personId: owner.personId, role: null };
  expect(await refusalOf(owner, "project_member.set", removeOwner)).toBe(
    "project_last_owner",
  );
  for (const member of [editor, viewer])
    expect(await refusalOf(member, "project_member.set", removeOwner)).toBe(
      "project_unavailable",
    );
  expect(
    await refusalOf(owner, "project_member.set", {
      projectId,
      personId: foreign.personId,
      role: "editor",
    }),
  ).toBe("project_member_unavailable");
  await setProjectMember(owner, projectId, editor.userId, null);
  expect((await requestAccess(editor.session, path, null)).status).toBe(404);
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET status = 'revoked', revoked_at = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(Date.now(), organisationId, viewer.userId)
    .run();
  expect((await requestAccess(viewer.session, path, null)).status).toBe(404);
  expect(
    await (await requestAccess(owner.session, path, null)).json(),
  ).toMatchObject({
    access: { kind: "shared", role: "owner", accessRevision: 2 },
    members: [{ userId: owner.userId, displayName: "Owner", role: "owner" }],
  });
  Object.assign(context.task.meta, {
    plan54: {
      scenario: "project-membership",
      explicitRoles: true,
      sharedTwiceRefused: true,
      lastOwnerProtected: true,
      crossOrganisationRejected: true,
      projectRevocation: true,
      organisationRevocation: true,
    },
  });
}

type Member = Readonly<{
  organisationId: OrganisationId;
  userId: UserId;
  personId: string;
  session: IssuedControlSession;
  client: OrganisationClient;
}>;

async function createMember(
  organisationId: OrganisationId,
  displayName: string,
): Promise<Member> {
  const personId = `person_${crypto.randomUUID()}`;
  const now = Date.now();
  const client = await commerceClient(`project-${crypto.randomUUID()}`);
  const userId = client.identity.userId;
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, personId, displayName),
    fixtureDatabase()
      .prepare(
        `INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at)
      VALUES (?, ?, ?, 'admin', 'active', ?, NULL)`,
      )
      .bind(organisationId, userId, personId, now),
  ]);
  return {
    organisationId,
    userId,
    personId,
    session: client.session,
    client,
  };
}

async function assignOwner(
  organisationId: OrganisationId,
  owner: Member,
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = 'owner' WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(organisationId, owner.userId)
    .run();
}

async function requestAccess(
  session: IssuedControlSession,
  path: string,
  body: unknown,
): Promise<Response> {
  return exports.default.fetch(`https://localhost${path}`, {
    method: body === null ? "GET" : "POST",
    headers: {
      origin: "https://localhost",
      cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
      "x-pantry-csrf": session.csrfToken,
      "content-type": "application/json",
    },
    ...(body === null ? {} : { body: JSON.stringify(body) }),
  });
}

it(
  "keeps shared history canonical while isolating personal state, serializing contributors, and revoking turn access",
  sharedConversationJourney,
);

it(
  "moves shared chats between audiences, retries ownership changes, and preserves organisation policy",
  projectTransitionJourney,
);

it(
  "deletes a shared project atomically, refreshes peers, preserves private chats and retries the accepted deletion",
  projectDeletionJourney,
);

async function projectDeletionJourney(context: TestContext): Promise<void> {
  const organisationId = newOrganisationId();
  await insertOrganisation(organisationId, "Project deletion");
  await insertDefaultProject(fixtureDatabase(), organisationId);
  const owner = await createMember(organisationId, "Project owner");
  const editor = await createMember(organisationId, "Private editor");
  const viewer = await createMember(organisationId, "Private viewer");
  await assignOwner(organisationId, owner);
  const ownerScope = { organisationId, userId: owner.userId };
  const projectId = await createSharedProject(
    owner,
    { name: "Closing project", brief: "Retire inherited context." },
    [
      { userId: editor.userId, role: "editor" },
      { userId: viewer.userId, role: "viewer" },
    ],
  );
  const privateChats = [];
  for (const member of [editor, viewer]) {
    const id = newConversationId();
    const scope = { organisationId, userId: member.userId };
    expect(
      (
        await saveConversation(
          await requireOrganisationExecutionScope(env, scope.organisationId),
          scope.userId,
          platformConversation(id, "Confidential private chat"),
          0,
          { projectId },
        )
      ).kind,
    ).toBe("saved");
    await pinChat(member, id);
    const lifecycle = member.userId === viewer.userId ? "archived" : "active";
    if (lifecycle === "archived") await archiveChat(member, id);
    const directory = await readProjectDirectory(fixtureDatabase(), scope);
    privateChats.push({
      member,
      scope,
      id,
      lifecycle,
      directoryRevision: directory.revision,
    });
  }
  const before = await readProjectDirectory(fixtureDatabase(), ownerScope);
  expect(await refusalOf(viewer, "project.delete", { projectId })).toBe(
    "project_unavailable",
  );
  const organisationDefault = await requireDefaultProjectId(
    fixtureDatabase(),
    ownerScope.organisationId,
  );
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_default_project SET project_id = ?, revision = revision + 1 WHERE organisation_id = ?",
    )
    .bind(projectId, ownerScope.organisationId)
    .run();
  expect(await refusalOf(owner, "project.delete", { projectId })).toBe(
    "project_is_default",
  );
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_default_project SET project_id = ?, revision = revision + 1 WHERE organisation_id = ?",
    )
    .bind(organisationDefault, ownerScope.organisationId)
    .run();
  const accepted = await press(owner, "project.delete", { projectId });
  expect(accepted).toEqual({ projectId });
  const directoryRevisions = [];
  for (const chat of privateChats) {
    const directory = await readProjectDirectory(fixtureDatabase(), chat.scope);
    expect.soft(directory.revision).toBeGreaterThan(chat.directoryRevision);
    directoryRevisions.push({
      userId: chat.member.userId,
      before: chat.directoryRevision,
      after: directory.revision,
    });
    const defaultProjectId = await requireDefaultProjectId(
      fixtureDatabase(),
      chat.scope.organisationId,
    );
    expect(directory.projects.map(directoryProjectId)).not.toContain(projectId);
    const stored = await readConversation(
      fixtureDatabase(),
      chat.scope,
      chat.id,
    );
    if (stored === null)
      throw new Error("Project deletion removed a private chat");
    expect(stored.placement).toMatchObject({
      projectId: defaultProjectId,
      membershipRevision: 2,
    });
    expect(stored.metadata.pinnedAt).not.toBeNull();
    expect(stored.metadata.lifecycle).toBe(chat.lifecycle);
    expect(
      (
        await prepareProjectSnapshot(
          env,
          await requireOrganisationExecutionScope(
            env,
            chat.scope.organisationId,
          ),
          chat.scope,
          storedProjectPlacement(stored),
        )
      ).layer.projectId,
    ).toBe(defaultProjectId);
    expect(
      await readConversation(fixtureDatabase(), ownerScope, chat.id),
    ).toBeNull();
  }
  expect(await refusalOf(owner, "project.delete", { projectId })).toBe(
    "project_unavailable",
  );
  expect(
    (await readProjectDirectory(fixtureDatabase(), ownerScope)).revision,
  ).toBe(before.revision + 1);
  Object.assign(context.task.meta, {
    plan54: {
      scenario: "shared-project-deletion",
      directoryRevisions,
      accepted,
      privateChatsPreserved: true,
      archiveAndPinsPreserved: true,
      inheritedContextRemoved: true,
      ownerCannotReadPrivateChats: true,
      peerDirectoriesInvalidated: true,
      secondDeletionChangesNothing: true,
    },
  });
}

async function projectTransitionJourney(context: TestContext): Promise<void> {
  const organisationId = newOrganisationId();
  await insertOrganisation(organisationId, "Project transitions");
  await insertDefaultProject(fixtureDatabase(), organisationId);
  const owner = await createMember(organisationId, "Initial owner");
  const sourcePeer = await createMember(organisationId, "Source colleague");
  const destinationPeer = await createMember(
    organisationId,
    "Destination colleague",
  );
  await assignOwner(organisationId, owner);
  const launchFor = (peer: Member) =>
    createSharedProject(owner, { name: "Launch project" }, [
      { userId: peer.userId, role: "owner" },
    ]);
  const sourceId = await launchFor(sourcePeer);
  const destinationId = await launchFor(destinationPeer);
  const base = `/v1/control/organisations/${organisationId}/chat`;
  const directoryPath = `/v1/control/organisations/${organisationId}/projects`;
  const sourcePath = `${directoryPath}/${sourceId}/access`;
  const destinationPath = `${directoryPath}/${destinationId}/access`;
  const conversationId = newConversationId();
  expect(
    (
      await saveConversation(
        await requireOrganisationExecutionScope(env, organisationId),
        owner.userId,
        platformConversation(conversationId, "Moving launch review"),
        0,
        { projectId: sourceId },
      )
    ).kind,
  ).toBe("saved");
  const conversationPath = `${base}/conversations/${conversationId}/access`;
  await shareChat(owner, conversationId, sourceId);
  const move = {
    chatId: conversationId,
    projectId: destinationId,
    readersRevision: 1,
  };
  expect(await refusalOf(sourcePeer, "chat.share", move)).toBe(
    "chat_destination_unavailable",
  );
  expect(await press(owner, "chat.share", move)).toMatchObject({
    changed: true,
  });
  expect(await press(owner, "chat.share", move)).toMatchObject({
    changed: false,
  });
  expect(
    (await requestAccess(sourcePeer.session, conversationPath, null)).status,
  ).toBe(404);
  expect(
    (await requestAccess(destinationPeer.session, conversationPath, null))
      .status,
  ).toBe(200);
  expect(
    await (await requestAccess(sourcePeer.session, base, null)).json(),
  ).toMatchObject({ conversations: [], archivedConversations: [] });
  const demoteSelf = {
    projectId: sourceId,
    personId: owner.personId,
    role: "editor",
  };
  expect(await press(owner, "project_member.set", demoteSelf)).toMatchObject({
    role: "editor",
    before: "owner",
  });
  for (const role of ["editor", "owner"])
    expect(
      await refusalOf(owner, "project_member.set", { ...demoteSelf, role }),
    ).toBe("project_unavailable");
  expect(
    await (await requestAccess(owner.session, sourcePath, null)).json(),
  ).toMatchObject({ access: { role: "editor", accessRevision: 2 } });
  await setProjectMember(owner, destinationId, owner.userId, null);
  expect(
    (await requestAccess(owner.session, destinationPath, null)).status,
  ).toBe(404);
  expect(
    (await requestAccess(owner.session, conversationPath, null)).status,
  ).toBe(404);
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = 'viewer' WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(organisationId, destinationPeer.userId)
    .run();
  expect(
    (await requestAccess(destinationPeer.session, base, null)).status,
  ).toBe(404);
  expect(
    (await requestAccess(destinationPeer.session, destinationPath, null))
      .status,
  ).toBe(404);
  expect(
    await refusalOf(destinationPeer, "project_member.set", {
      projectId: destinationId,
      personId: sourcePeer.personId,
      role: "viewer",
    }),
  ).toBe("organisation_role_insufficient");
  expect(
    (await requestAccess(destinationPeer.session, conversationPath, null))
      .status,
  ).toBe(404);
  expect(
    await refusalOf(destinationPeer, "chat.share", {
      ...move,
      projectId: sourceId,
    }),
  ).toBe("organisation_role_insufficient");
  Object.assign(context.task.meta, {
    plan54: {
      scenario: "shared-project-transitions",
      explicitMoveAudience: true,
      sourceOnlyOwnerDenied: true,
      formerAudiencePurged: true,
      formerOwnerCannotReturn: true,
      organisationPolicyPreserved: true,
    },
  });
}

async function sharedConversationJourney(context: TestContext): Promise<void> {
  const organisationId = newOrganisationId();
  await insertOrganisation(organisationId, "Shared conversations");
  await insertDefaultProject(fixtureDatabase(), organisationId);
  const owner = await createMember(organisationId, "Conversation owner");
  const editor = await createMember(organisationId, "Conversation editor");
  const viewer = await createMember(organisationId, "Conversation viewer");
  const outsider = await createMember(organisationId, "Unrelated colleague");
  await assignOwner(organisationId, owner);
  const projectId = newProjectId();
  await fixtureDatabase()
    .prepare(
      `INSERT INTO project
    (organisation_id, user_id, project_id, name, brief, references_json, revision, content_revision, created_at, updated_at)
    VALUES (?, ?, ?, 'Launch team', '', '[]', 1, 1, ?, ?)`,
    )
    .bind(organisationId, owner.userId, projectId, Date.now(), Date.now())
    .run();
  await shareProject(owner, projectId, [
    { userId: editor.userId, role: "editor" },
    { userId: viewer.userId, role: "viewer" },
  ]);
  const scope = { organisationId, userId: owner.userId };
  const conversationId = newConversationId();
  expect(
    (
      await saveConversation(
        await requireOrganisationExecutionScope(env, scope.organisationId),
        scope.userId,
        platformConversation(conversationId, "Private capacity review"),
        0,
        { projectId },
      )
    ).kind,
  ).toBe("saved");
  const chatPath = `/v1/control/organisations/${organisationId}/chat`;
  const accessPath = `${chatPath}/conversations/${conversationId}/access`;
  expect((await requestAccess(editor.session, accessPath, null)).status).toBe(
    404,
  );
  const privateDirectory = await (
    await requestAccess(editor.session, chatPath, null)
  ).json();
  expect(privateDirectory).toMatchObject({ conversations: [] });
  const share = { chatId: conversationId, projectId, readersRevision: 1 };
  for (const changed of [true, false])
    expect(await press(owner, "chat.share", share)).toMatchObject({ changed });
  expect((await requestAccess(editor.session, accessPath, null)).status).toBe(
    200,
  );
  expect((await requestAccess(viewer.session, accessPath, null)).status).toBe(
    200,
  );
  expect((await requestAccess(outsider.session, accessPath, null)).status).toBe(
    404,
  );
  expect(
    await conversationCaseIdentity(
      fixtureDatabase(),
      { organisationId, userId: editor.userId },
      conversationId,
    ),
  ).toBe(
    await conversationCaseIdentity(fixtureDatabase(), scope, conversationId),
  );
  const conversationPath = `${chatPath}/conversations/${conversationId}`;
  expect(
    (
      await requestChatApi(editor.session, `${conversationPath}/draft`, "PUT", {
        draft: "My private plan",
        expectedUpdatedAt: null,
      })
    ).status,
  ).toBe(200);
  expect(
    (await readConversation(fixtureDatabase(), scope, conversationId))
      ?.conversation.draftText,
  ).toBe("");
  expect(
    (
      await readConversation(
        fixtureDatabase(),
        { organisationId, userId: editor.userId },
        conversationId,
      )
    )?.conversation.draftText,
  ).toBe("My private plan");
  await pinChat(owner, conversationId);
  await archiveChat(owner, conversationId);
  const own = await readConversation(fixtureDatabase(), scope, conversationId);
  const peer = await readConversation(
    fixtureDatabase(),
    { organisationId, userId: editor.userId },
    conversationId,
  );
  expect(own?.metadata.lifecycle).toBe("archived");
  expect(peer?.metadata).toEqual({ lifecycle: "active", pinnedAt: null });
  expect(peer?.revision).toBe(2);
  await archiveChat(editor, conversationId);
  expect(
    await refusalOf(editor, "chat.delete", { chatId: conversationId }),
  ).toBe("chat_owner_only");
  await archiveChat(editor, conversationId, false);
  await archiveChat(owner, conversationId, false);
  const move = { chatId: conversationId, projectId, before: null };
  expect(await press(editor, "chat.move", move)).toMatchObject({
    from: projectId,
  });
  expect(
    await refusalOf(editor, "chat.move", {
      ...move,
      projectId: await requireDefaultProjectId(
        fixtureDatabase(),
        organisationId,
      ),
    }),
  ).toBe("chat_destination_unavailable");
  const parsedSession = parseSessionId(`session_shared_${crypto.randomUUID()}`);
  if (!parsedSession.ok) throw new Error(parsedSession.error.code);
  const sessionId = parsedSession.value;
  const turnId = "turn_shared_review";
  if (peer === null) throw new Error("Shared conversation disappeared");
  const running: Conversation = {
    ...peer.conversation,
    work: {
      kind: "running",
      requestId: "shared_review",
      lease: "shared_review",
      expiresAt: Date.now() + 60000,
      stream: { step: 0, sessionId, turnId },
    },
  };
  expect(
    (
      await saveConversation(
        await requireOrganisationExecutionScope(env, organisationId),
        editor.userId,
        running,
        2,
      )
    ).kind,
  ).toBe("saved");
  await bindConversationTurnAccess(
    fixtureDatabase(),
    { organisationId, userId: editor.userId },
    conversationId,
    sessionId,
    turnId,
    editor.session.session.controlSessionId,
  );
  expect(
    await authorizeChatTurnAccess(
      fixtureDatabase(),
      organisationId,
      sessionId,
      turnId,
      editor.userId,
    ),
  ).toBe(true);
  expect(
    await authorizeChatTurnAccess(
      fixtureDatabase(),
      organisationId,
      sessionId,
      turnId,
      owner.userId,
    ),
  ).toBe(false);
  expect(
    (
      await saveConversation(
        await requireOrganisationExecutionScope(env, scope.organisationId),
        scope.userId,
        running,
        3,
      )
    ).kind,
  ).toBe("conflict");
  expect(
    (
      await saveConversation(
        await requireOrganisationExecutionScope(env, organisationId),
        viewer.userId,
        running,
        3,
      )
    ).kind,
  ).toBe("conflict");
  expect(
    await refusalOf(owner, "project_member.set", {
      projectId,
      personId: outsider.personId,
      role: "viewer",
    }),
  ).toBe("chat_running");
  await setProjectMember(owner, projectId, editor.userId, null);
  expect(
    await authorizeChatTurnAccess(
      fixtureDatabase(),
      organisationId,
      sessionId,
      turnId,
      editor.userId,
    ),
  ).toBe(false);
  expect((await requestAccess(editor.session, accessPath, null)).status).toBe(
    404,
  );
  expect(
    await readConversation(
      fixtureDatabase(),
      { organisationId, userId: editor.userId },
      conversationId,
    ),
  ).toBeNull();
  expect(
    await fixtureDatabase()
      .prepare(
        "SELECT COUNT(*) AS count FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
      )
      .bind(organisationId, conversationId)
      .first("count"),
  ).toBe(1);
  Object.assign(context.task.meta, {
    plan54: {
      scenario: "canonical-shared-conversation",
      privateByDefault: true,
      noPrivateTitleLeak: true,
      independentArchivePinDraft: true,
      canonicalActorAddress: true,
      currentContributorAuthority: true,
      viewerWriteDenied: true,
      competingContributorBusy: true,
      activeMemberAdmissionBusy: true,
      liveTurnRevocation: true,
    },
  });
}

async function requestChatApi(
  session: IssuedControlSession,
  path: string,
  method: string,
  body: unknown,
): Promise<Response> {
  return exports.default.fetch(`https://localhost${path}`, {
    method,
    headers: {
      origin: "https://localhost",
      cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
      "x-pantry-csrf": session.csrfToken,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function directoryProjectId(project: { readonly id: string }): string {
  return project.id;
}

async function insertOrganisation(
  organisationId: OrganisationId,
  name: string,
): Promise<void> {
  const now = Date.now();
  for (const database of new Set([env.DB, fixtureDatabase()]))
    await database
      .prepare(
        "INSERT INTO organisation (organisation_id, name, created_at) VALUES (?, ?, ?)",
      )
      .bind(organisationId, name, now)
      .run();
  const placement = rootPlacement();
  const installed = await ensureInitialOrganisationPlacement({
    db: organisationDatabase(organisationId, placement.placementCellId),
    organisationId,
    placement,
    environment: "development",
    now,
  });
  if (!installed.ok) throw new Error(installed.error.code);
  await publishGlobalOrganisation(organisationId, placement.placementCellId);
}

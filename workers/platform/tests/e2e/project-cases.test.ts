import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it, type TestContext } from "vitest";
import {
  isProjectId,
  newConversationId,
  type UserId,
} from "@kiji-kinetics/control-api";
import { conversationCaseId } from "@kiji-kinetics/conversation/chat/conversation-actor-identity";
import { parseSessionId } from "@kiji-kinetics/kernel/ids";
import {
  readConversation,
  saveConversation,
} from "@kiji-kinetics/conversation/chat/store";
import { ensureCaseProject } from "@kiji-kinetics/conversation/projects/case-project";
import { readDefaultProject } from "@kiji-kinetics/conversation/projects/commands";
import { requireDefaultProjectId } from "../fixtures/default-project";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { requireCaseId } from "../test-ids";
import { platformConversation } from "./chat-journey-support";
import { commerceClient } from "./commerce-support";
import {
  installSlackActorFixture,
  ORGANISATION_ID,
} from "./slack-journey-support";
import {
  createProject,
  createSharedProject,
  press,
  type Presser,
  refusalOf,
  shareProject,
} from "./project-support";

declare module "vitest" {
  interface TaskMeta {
    projectCases?: Readonly<{
      repeatedStepsChangeNothing: boolean;
      sourceCaseFiledInDefault: boolean;
      sourceCaseMovedWithReceipt: boolean;
      personalDestinationRefused: boolean;
      listingHidesForeignWork: boolean;
      deletionBlockedBySourceCase: boolean;
      defaultReplacedAndEarlierAdmissionPinned: boolean;
      privateChatReturnedToDefaultOnDeletion: boolean;
      chatMoveRefusedWhileRunningAndStaleSaveRefused: boolean;
    }>;
  }
}

const PEER_PERSON_ID = "person_project_cases_peer";
const PROJECTS = `/v1/control/organisations/${ORGANISATION_ID}/projects`;
const CASES = `/v1/control/organisations/${ORGANISATION_ID}/cases`;

it(
  "files Cases from every source in one Project model: moves with receipts, a replaceable default, and deletion that orphans nothing",
  projectCasesJourney,
  60_000,
);

async function projectCasesJourney(context: TestContext): Promise<void> {
  const peerClient = await commerceClient("project-cases-peer");
  await installSlackActorFixture();
  const scope = await requireOrganisationExecutionScope(env, ORGANISATION_ID);
  const owner = await promoteSlackActor();
  const peer = await addPeerAdministrator(peerClient);
  const base = await requireDefaultProjectId(
    fixtureDatabase(),
    ORGANISATION_ID,
  );

  expect(await readDefaultProject(fixtureDatabase(), ORGANISATION_ID)).toEqual({
    projectId: base,
    revision: 1,
  });

  const launchPlan = { name: "Launch", brief: "", references: [] };
  const key = crypto.randomUUID();
  const created = await press(owner, "project.create", launchPlan, key);
  expect(await press(owner, "project.create", launchPlan, key)).toEqual(
    created,
  );
  const launch = created.projectId;
  if (!isProjectId(launch)) throw new Error("No project was made");
  await shareProject(owner, launch, []);

  const slackCase = requireCaseId(`case_${"a".repeat(32)}`);
  const filed = await ensureCaseProject({
    scope,
    caseId: slackCase,
    origin: "slack",
    now: Date.now(),
  });
  expect(filed).toMatchObject({
    ok: true,
    value: { projectId: base, revision: 1 },
  });
  const casePath = `${CASES}/${slackCase}/project`;
  expect(await json(await call(owner, casePath))).toEqual({
    placement: {
      caseId: slackCase,
      projectId: base,
      revision: 1,
      origin: "slack",
    },
  });

  const move = { caseId: slackCase, projectId: launch };
  const moved = { ...move, from: base, changed: true };
  expect(await press(owner, "case.move", move)).toEqual(moved);
  expect(await press(owner, "case.move", move)).toEqual({
    ...moved,
    from: launch,
    changed: false,
  });
  expect(await json(await call(owner, casePath))).toMatchObject({
    placement: { projectId: launch, revision: 2, origin: "slack" },
  });

  const personal = await createProject(peer, { name: "My notes" });
  for (const projectId of [personal, launch])
    expect(
      await refusalOf(peer, "case.move", { caseId: slackCase, projectId }),
    ).toBe("case_destination_unavailable");

  const privateChat = newConversationId();
  expect(
    await saveConversation(
      scope,
      owner.userId,
      platformConversation(privateChat, "Private launch notes"),
      0,
      { projectId: launch },
    ),
  ).toEqual({ kind: "saved" });
  const listed = await json(await call(owner, `${PROJECTS}/${launch}/cases`));
  expect(listed.cases).toHaveLength(2);
  expect(listed.cases).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        caseId: slackCase,
        origin: "slack",
        conversationId: null,
      }),
      expect.objectContaining({
        origin: "portal_chat",
        conversationId: privateChat,
      }),
    ]),
  );
  expect((await call(peer, `${PROJECTS}/${launch}/cases`)).status).toBe(404);

  const ownerScope = { organisationId: ORGANISATION_ID, userId: owner.userId };
  const moving = newConversationId();
  expect(
    await saveConversation(
      scope,
      owner.userId,
      platformConversation(moving, "Chat that moves"),
      0,
      { projectId: launch },
    ),
  ).toEqual({ kind: "saved" });
  const fresh = await readConversation(fixtureDatabase(), ownerScope, moving);
  if (fresh === null) throw new Error("Missing chat");
  const moveBack = {
    caseId: await conversationCaseId(fresh.actorIdentity),
    projectId: base,
  };
  const sessionId = parseSessionId(`session_moving_${crypto.randomUUID()}`);
  if (!sessionId.ok) throw new Error(sessionId.error.code);
  expect(
    await saveConversation(
      scope,
      owner.userId,
      {
        ...fresh.conversation,
        work: {
          kind: "running",
          requestId: "running_turn",
          lease: "running_turn",
          expiresAt: Date.now() + 60_000,
          stream: {
            step: 0,
            sessionId: sessionId.value,
            turnId: "turn_running",
          },
        },
      },
      fresh.revision,
    ),
  ).toEqual({ kind: "saved" });
  expect(await refusalOf(owner, "case.move", moveBack)).toBe("case_running");
  const running = await readConversation(fixtureDatabase(), ownerScope, moving);
  if (running === null) throw new Error("Missing running chat");
  expect(running.placement).toMatchObject({
    projectId: launch,
    membershipRevision: 1,
  });
  expect(
    await saveConversation(
      scope,
      owner.userId,
      {
        ...running.conversation,
        work: {
          kind: "failed",
          requestId: "running_turn",
          error: "The model stopped.",
          recovery: null,
        },
      },
      running.revision,
    ),
  ).toEqual({ kind: "saved" });
  expect(await refusalOf(owner, "case.move", moveBack)).toBe(
    "case_work_unfinished",
  );
  expect(
    await refusalOf(owner, "chat.move", {
      chatId: moving,
      projectId: base,
      before: null,
    }),
  ).toBe("chat_work_unfinished");
  const failed = await readConversation(fixtureDatabase(), ownerScope, moving);
  if (failed === null) throw new Error("Missing failed chat");
  expect(
    await saveConversation(
      scope,
      owner.userId,
      {
        ...failed.conversation,
        work: { kind: "ready" },
        pendingInputs: [
          {
            inputId: "queued_input",
            requestId: "queued_request",
            mode: "next",
            parts: [{ kind: "text", text: "Sent after the move was asked" }],
            acceptedAt: Date.now(),
          },
        ],
      },
      failed.revision,
    ),
  ).toEqual({ kind: "saved" });
  expect(await refusalOf(owner, "case.move", moveBack)).toBe(
    "case_work_unfinished",
  );
  const queued = await readConversation(fixtureDatabase(), ownerScope, moving);
  if (queued === null) throw new Error("Missing queued chat");
  expect(queued.placement).toMatchObject({
    projectId: launch,
    membershipRevision: 1,
  });
  expect(
    await saveConversation(
      scope,
      owner.userId,
      { ...queued.conversation, pendingInputs: [] },
      queued.revision,
    ),
  ).toEqual({ kind: "saved" });
  const idle = await readConversation(fixtureDatabase(), ownerScope, moving);
  if (idle === null) throw new Error("Missing idle chat");
  expect(await press(owner, "case.move", moveBack)).toMatchObject({
    from: launch,
    changed: true,
  });
  expect(
    await saveConversation(
      scope,
      owner.userId,
      { ...idle.conversation, title: "Prepared before the move" },
      idle.revision,
    ),
  ).toEqual({ kind: "conflict" });

  expect(await refusalOf(owner, "project.delete", { projectId: launch })).toBe(
    "project_contains_cases",
  );

  const earlier = requireCaseId(`case_${"b".repeat(32)}`);
  await ensureCaseProject({
    scope,
    caseId: earlier,
    origin: "email",
    now: Date.now(),
  });
  expect(
    await refusalOf(peer, "project.set_default", { projectId: personal }),
  ).toBe("default_project_ineligible");
  const successor = await createSharedProject(
    owner,
    { name: "Operations" },
    [],
  );
  expect(
    await press(owner, "project.set_default", { projectId: successor }),
  ).toMatchObject({ projectId: successor, changed: true });
  expect(await readDefaultProject(fixtureDatabase(), ORGANISATION_ID)).toEqual({
    projectId: successor,
    revision: 2,
  });
  expect(
    await ensureCaseProject({
      scope,
      caseId: earlier,
      origin: "email",
      now: Date.now(),
    }),
  ).toMatchObject({ ok: true, value: { projectId: base, revision: 1 } });
  const later = requireCaseId(`case_${"c".repeat(32)}`);
  expect(
    await ensureCaseProject({
      scope,
      caseId: later,
      origin: "whatsapp",
      now: Date.now(),
    }),
  ).toMatchObject({ ok: true, value: { projectId: successor, revision: 1 } });
  expect(
    await refusalOf(owner, "project.delete", { projectId: successor }),
  ).toBe("project_is_default");

  await press(owner, "case.move", { caseId: slackCase, projectId: successor });
  await press(owner, "project.delete", { projectId: launch });
  const returned = await readConversation(
    fixtureDatabase(),
    { organisationId: ORGANISATION_ID, userId: owner.userId },
    privateChat,
  );
  expect(returned?.placement).toMatchObject({
    projectId: successor,
    membershipRevision: 2,
  });
  expect(returned?.sharing.visibility).toBe("private");
  expect(
    await readConversation(
      fixtureDatabase(),
      { organisationId: ORGANISATION_ID, userId: peer.userId },
      privateChat,
    ),
  ).toBeNull();
  expect(
    await fixtureDatabase()
      .prepare(
        "SELECT COUNT(*) AS orphans FROM case_project cp WHERE cp.organisation_id = ? AND NOT EXISTS (SELECT 1 FROM project p WHERE p.organisation_id = cp.organisation_id AND p.project_id = cp.project_id)",
      )
      .bind(ORGANISATION_ID)
      .first("orphans"),
  ).toBe(0);

  Object.assign(context.task.meta, {
    projectCases: {
      repeatedStepsChangeNothing: true,
      sourceCaseFiledInDefault: true,
      sourceCaseMovedWithReceipt: true,
      personalDestinationRefused: true,
      listingHidesForeignWork: true,
      deletionBlockedBySourceCase: true,
      defaultReplacedAndEarlierAdmissionPinned: true,
      privateChatReturnedToDefaultOnDeletion: true,
      chatMoveRefusedWhileRunningAndStaleSaveRefused: true,
    },
  });
}

type Administrator = Presser & Readonly<{ userId: UserId }>;

async function promoteSlackActor(): Promise<Administrator> {
  const actor = await commerceClient("e2e-slack-actor");
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = 'admin' WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(ORGANISATION_ID, actor.identity.userId)
    .run();
  return {
    organisationId: ORGANISATION_ID,
    userId: actor.identity.userId,
    session: actor.session,
  };
}

async function addPeerAdministrator(
  peer: Awaited<ReturnType<typeof commerceClient>>,
): Promise<Administrator> {
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, 'Unrelated administrator')",
      )
      .bind(ORGANISATION_ID, PEER_PERSON_ID),
    fixtureDatabase()
      .prepare(
        `INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at)
      VALUES (?, ?, ?, 'admin', 'active', ?, NULL)`,
      )
      .bind(ORGANISATION_ID, peer.identity.userId, PEER_PERSON_ID, Date.now()),
  ]);
  return {
    organisationId: ORGANISATION_ID,
    userId: peer.identity.userId,
    session: peer.session,
  };
}

function call(actor: Administrator, path: string): Promise<Response> {
  return exports.default.fetch(`https://localhost${path}`, {
    headers: { cookie: `pantry_session=${actor.session.token}` },
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return response.json<Record<string, unknown>>();
}

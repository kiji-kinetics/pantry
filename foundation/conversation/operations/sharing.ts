import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  projectRoleAllows,
  type ChatDisclosureFailure,
  type ConversationId,
  type Project,
  type ProjectId,
  type ProjectMember,
  type ProjectRole,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { PersonId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import { authorizeConversation } from "../chat/conversation-access";
import { shareConversation, shareRefusal } from "../chat/conversation-sharing";
import { signalChat } from "../chat/signals";
import { reconcileRevokedConversationRun } from "../chat/store";
import { listProjectMembers } from "../projects/access";
import { mutateProjectAccess } from "../projects/membership";
import { readProject } from "../projects/records";
import {
  askerOf,
  CHAT_BUSY,
  CHAT_ID,
  CHAT_MISSING,
  HISTORY_CLOSED,
  LABELS,
  listMembers,
  lookAgain,
  NONE,
  OVERTAKEN,
  PERSON_ID,
  PROJECT_ID,
  PROJECT_MISSING,
  PROJECT_RECORD_CLOSED,
  PROJECT_ROLE_WORDS,
  projectReaders,
  readOpenChat,
  REVISION,
  stepId,
  writtenFact,
  type NotDone,
  type StepContext,
} from "./parts";

const NAMES_ON_CARD = 12;
const ROLE = oneOf(["owner", "editor", "viewer"] as const);

const SHARE_AUTHORITY = {
  capability: CAPABILITY_KEYS.chatShare,
  role: "admin",
  readRole: "asker",
} as const;

function names(people: readonly string[]): string {
  const shown = people.slice(0, NAMES_ON_CARD).join(", ");
  const more = people.length - NAMES_ON_CARD;
  return more > 0 ? `${shown} (+${String(more)})` : shown;
}

const CHAT_SHARE_REFUSALS = {
  ...CHAT_MISSING,
  ...CHAT_BUSY,
  ...HISTORY_CLOSED,
  ...PROJECT_RECORD_CLOSED,
  chat_destination_unavailable: {
    status: 409,
    words: {
      en: "The chat cannot be shared there. Use a shared project where you are an owner or an editor, and a chat that is yours. Nothing changed.",
      ja: "その場所には共有できません。自分のチャットを、オーナーか編集者として参加している共有プロジェクトに共有してください。変更していません。",
    },
    agent:
      "projects_read shows which project is shared and yourRole in it. To share a project itself, use project_share.",
  },
  chat_readers_changed: {
    status: 409,
    words: {
      en: "The members of the project changed in the meantime. Nothing changed. Look at who can read the chat and try again.",
      ja: "プロジェクトのメンバーが変わりました。変更していません。読める人を確認してからもう一度お試しください。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ChatShareRefusal = keyof typeof CHAT_SHARE_REFUSALS;

type Shared = Readonly<{
  chatId: ConversationId;
  projectId: ProjectId;
  changed: boolean;
}>;

type ShareInput = Readonly<{
  chatId: ConversationId;
  projectId: ProjectId;
  readersRevision: number | null;
}>;

type ShareStep = Readonly<{
  kind: "open";
  shared: boolean;
  there: boolean;
  title: string;
  revision: number;
  project: Project;
  members: readonly ProjectMember[];
}>;

async function openShare(
  context: StepContext,
  { chatId, projectId, readersRevision }: ShareInput,
): Promise<ShareStep | OperationRefused<ChatShareRefusal>> {
  const { database } = context.scope;
  const scope = askerOf(context);
  const [stored, chat, project, members] = await Promise.all([
    readOpenChat(context, chatId),
    authorizeConversation(database, scope, chatId),
    readProject(database, scope, projectId),
    listProjectMembers(database, scope, projectId),
  ]);
  if (stored === null || chat === null) return refused("chat_not_found");
  const shared = chat.access.kind === "shared";
  if (
    chat.access.kind === "workspace_canvas" ||
    chat.role !== "owner" ||
    project === null ||
    members === null ||
    project.access.kind !== "shared" ||
    !projectRoleAllows(
      project.access.role,
      shared ? "move_shared_chat" : "contribute",
    )
  )
    return refused("chat_destination_unavailable");
  return readersRevision !== null &&
    readersRevision !== project.access.accessRevision
    ? refused("chat_readers_changed")
    : {
        kind: "open",
        shared,
        there: shared && stored.placement.projectId === projectId,
        title: stored.conversation.title,
        revision: stored.revision,
        project,
        members,
      };
}

function lostRace(
  rejected: Readonly<{ code: string }> | ChatDisclosureFailure,
): boolean {
  return "reason" in rejected && rejected.reason === "access_changed";
}

function shareCommand({ shared, revision, project }: ShareStep) {
  return {
    kind: shared ? "move_shared_conversation" : "share_conversation",
    projectId: project.id,
    expectedRevision: revision,
    expectedProjectAccessRevision: project.access.accessRevision,
  } as const;
}

function isShareRefusal(code: string): code is ChatShareRefusal {
  return Object.hasOwn(CHAT_SHARE_REFUSALS, code);
}

export const chatShare = defineOperation({
  id: "chat.share",
  title: { en: "Share a chat", ja: "チャットを共有" },
  description:
    "Share one Portal chat of this person with all the members of a shared project, or move a shared chat to another shared project. Every member then reads the full history of the chat, and an owner or an editor writes in it. Give chatId from chats_read, projectId of a shared project from projects_read, and null for readersRevision: a page uses it. A private chat that has an answer of the agent already stays private: make a new chat, share it, and continue there. A shared chat cannot become private again: the person can only delete it, or take a member out of the project.",
  words: {
    en: "share this chat, let my colleagues read the conversation, show the chat to the team, give the chat to the project",
    ja: "チャットを共有する、チームに見せる、同僚も読めるようにする、プロジェクトに共有する",
  },
  refusals: CHAT_SHARE_REFUSALS,
  subject: ({ chatId }) => ({ type: "chat", id: chatId }),
  authority: SHARE_AUTHORITY,
  content: {
    scope: "organisation:chats",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "value",
  readBack: "chat_read",
  input: Type.Object(
    {
      chatId: CHAT_ID,
      projectId: PROJECT_ID,
      readersRevision: orNull(REVISION),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { chatId: CHAT_ID, projectId: PROJECT_ID, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ChatShareRefusal, Shared>> => {
    const step = await openShare(context, input);
    if (step.kind === "refused") return step;
    const { chatId, projectId } = input;
    const refusal = step.there
      ? null
      : await shareRefusal(
          context.env,
          context.scope,
          askerOf(context).userId,
          chatId,
          shareCommand(step),
        );
    if (refusal !== null && isShareRefusal(refusal.code))
      return refused(refusal.code);
    const facts = [
      writtenFact(LABELS.chat, step.title),
      writtenFact(LABELS.project, step.project.name),
      writtenFact(
        LABELS.readers,
        names(step.members.map(({ displayName }) => displayName)),
      ),
    ];
    return step.there
      ? {
          kind: "unchanged",
          facts,
          outcome: { chatId, projectId, changed: false },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The members of the project can read the chat now."
        : "The chat was shared in this project already.",
    ja: ({ changed }) =>
      changed
        ? "プロジェクトのメンバーがチャットを読めるようになりました。"
        : "チャットはすでにこのプロジェクトで共有されています。",
  },
  run: lookAgain(async (context, input) => {
    const { env, scope, key } = context;
    const { chatId, projectId } = input;
    const { userId } = askerOf(context);
    await reconcileRevokedConversationRun(scope, userId, chatId);
    const step = await openShare(context, input);
    if (step.kind === "refused") return step;
    if (step.there)
      return { kind: "done", outcome: { chatId, projectId, changed: false } };
    const shared = await shareConversation(env, scope, userId, chatId, {
      ...shareCommand(step),
      operationId: await stepId(key),
    });
    if (shared.kind === "accepted") {
      signalChat(scope, { kind: "organisation" });
      return { kind: "done", outcome: { chatId, projectId, changed: true } };
    }
    switch (shared.code) {
      case "chat_not_found":
      case "chat_destination_unavailable":
      case "chat_share_conflict":
      case "idempotency_key_conflict":
        return OVERTAKEN;
      default:
        return lostRace(shared) ? OVERTAKEN : refused(shared.code);
    }
  }),
});

const PROJECT_SHARE_REFUSALS = {
  ...PROJECT_MISSING,
  ...PROJECT_RECORD_CLOSED,
  ...HISTORY_CLOSED,
  chat_running: {
    status: 409,
    words: {
      en: "A chat of this project works now. Wait until it is ready. Nothing changed.",
      ja: "このプロジェクトのチャットが処理中です。終わるまでお待ちください。変更していません。",
    },
  },
  project_member_unavailable: {
    status: 409,
    words: {
      en: "This person is not a member of the shop now, or a member is in the list two times. Nothing changed.",
      ja: "この人は現在店舗のメンバーではないか、リストに重複があります。変更していません。",
    },
    agent: "Call members_read and use a personId from its list one time.",
  },
  project_last_owner: {
    status: 409,
    words: {
      en: "The project needs one owner. Make another member the owner first. Nothing changed.",
      ja: "プロジェクトにはオーナーが1人以上必要です。先に別のメンバーをオーナーにしてください。変更していません。",
    },
  },
  project_shared_already: {
    status: 409,
    words: {
      en: "This project is shared already. Change its members one by one. Nothing changed.",
      ja: "このプロジェクトはすでに共有されています。メンバーを1人ずつ変更してください。変更していません。",
    },
    agent: "Use project_member_set for each person.",
  },
  project_not_shared: {
    status: 409,
    words: {
      en: "This project is private. Share it first. Nothing changed.",
      ja: "このプロジェクトは非公開です。先に共有してください。変更していません。",
    },
    agent: "Use project_share with the people and their roles.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ProjectShareRefusal = keyof typeof PROJECT_SHARE_REFUSALS;

const PROJECT_SHARE_STEP = {
  refusals: PROJECT_SHARE_REFUSALS,
  subject: ({ projectId }: Readonly<{ projectId: ProjectId }>) => ({
    type: "project",
    id: projectId,
  }),
  authority: SHARE_AUTHORITY,
  level: 2,
  repeat: "value",
  readBack: "project_read",
} as const;

async function readOwnProject(
  context: StepContext,
  projectId: ProjectId,
): Promise<Project | null> {
  const project = await readProject(
    context.scope.database,
    askerOf(context),
    projectId,
  );
  return project === null ||
    !projectRoleAllows(project.access.role ?? "owner", "manage_members")
    ? null
    : project;
}

async function changeAccess(
  context: OperationContext<Env>,
  projectId: ProjectId,
  command: Parameters<typeof mutateProjectAccess>[4],
): Promise<NotDone<ProjectShareRefusal> | null> {
  const { env, scope } = context;
  const { userId } = askerOf(context);
  const changed = await mutateProjectAccess(
    env,
    scope,
    userId,
    projectId,
    command,
  );
  if (changed.kind === "accepted") {
    signalChat(scope, { kind: "organisation" });
    return null;
  }
  return lostRace(changed) ||
    changed.code === "project_access_conflict" ||
    changed.code === "idempotency_key_conflict"
    ? OVERTAKEN
    : refused(changed.code);
}

const PROJECT_MEMBER = Type.Object(
  { personId: PERSON_ID, role: ROLE },
  { additionalProperties: false },
);

type ProjectShared = Readonly<{ projectId: ProjectId; members: number }>;

type ProjectShareInput = Readonly<{
  projectId: ProjectId;
  members: readonly Static<typeof PROJECT_MEMBER>[];
}>;

async function openProjectShare(
  context: StepContext,
  { projectId, members }: ProjectShareInput,
) {
  const [project, people] = await Promise.all([
    readOwnProject(context, projectId),
    listMembers(context),
  ]);
  if (project === null) return refused("project_unavailable");
  const roles = new Map(members.map(({ personId, role }) => [personId, role]));
  const given = people.flatMap(({ personId, userId, displayName }) => {
    const role = roles.get(personId);
    return role === undefined ? [] : [{ userId, role, displayName }];
  });
  const there = project.access.kind === "shared";
  if (there && !(await hasMembers(context, projectId, given)))
    return refused("project_shared_already");
  return given.length === members.length
    ? ({ kind: "open", project, given, there } as const)
    : refused("project_member_unavailable");
}

async function hasMembers(
  context: StepContext,
  projectId: ProjectId,
  given: readonly Pick<ProjectMember, "userId" | "role">[],
): Promise<boolean> {
  const asker = askerOf(context);
  const now = await listProjectMembers(
    context.scope.database,
    asker,
    projectId,
  );
  const wanted = new Map<ProjectMember["userId"], ProjectRole>([
    [asker.userId, "owner"],
    ...given.map(({ userId, role }) => [userId, role] as const),
  ]);
  return (
    now?.length === wanted.size &&
    now.every(({ userId, role }) => wanted.get(userId) === role)
  );
}

export const projectShare = defineOperation({
  id: "project.share",
  title: { en: "Share a project", ja: "プロジェクトを共有" },
  description:
    "Make a private project of this person a shared project, and give people a role in it: owner, editor or viewer. Give projectId from projects_read and each personId from members_read. The person who asked stays an owner. The members read the brief, the records and every chat that somebody shares in the project. The chats that are in the project now stay private. A shared project cannot become private again.",
  words: {
    en: "share the project, invite colleagues to my project, work together on the project, make the project shared",
    ja: "プロジェクトを共有する、同僚をプロジェクトに招待する、一緒に使う",
  },
  ...PROJECT_SHARE_STEP,
  content: {
    scope: "organisation:projects",
    reaches: "organisation",
    readers: "every_member",
  },
  input: Type.Object(
    {
      projectId: PROJECT_ID,
      members: Type.Array(PROJECT_MEMBER, { maxItems: 100 }),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { projectId: PROJECT_ID, members: Type.Integer({ minimum: 0 }) },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  check: ({ members }) =>
    new Set(members.map(({ personId }) => personId)).size === members.length
      ? null
      : "project_member_unavailable",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ProjectShareRefusal, ProjectShared>> => {
    const opened = await openProjectShare(context, input);
    if (opened.kind === "refused") return opened;
    const { project, given, there } = opened;
    const withRole = (role: ProjectRole): readonly OperationFact[] => {
      const list = given.filter((member) => member.role === role);
      return list.length === 0
        ? []
        : [
            writtenFact(
              PROJECT_ROLE_WORDS[role],
              names(list.map(({ displayName }) => displayName)),
            ),
          ];
    };
    const facts = [
      writtenFact(LABELS.project, project.name),
      ...withRole("owner"),
      ...withRole("editor"),
      ...withRole("viewer"),
    ];
    return there
      ? {
          kind: "unchanged",
          facts,
          outcome: { projectId: project.id, members: given.length },
        }
      : { kind: "card", facts };
  },
  say: {
    en: () => "The project is shared now.",
    ja: () => "プロジェクトを共有しました。",
  },
  run: lookAgain(async (context, input) => {
    const opened = await openProjectShare(context, input);
    if (opened.kind === "refused") return opened;
    const { project, given, there } = opened;
    const stop = there
      ? null
      : await changeAccess(context, project.id, {
          kind: "share_project",
          operationId: await stepId(context.key),
          expectedAccessRevision: project.access.accessRevision,
          members: given.map(({ userId, role }) => ({ userId, role })),
        });
    return (
      stop ?? {
        kind: "done",
        outcome: { projectId: project.id, members: given.length },
      }
    );
  }),
});

type MemberSet = Readonly<{
  projectId: ProjectId;
  personId: PersonId;
  role: ProjectRole | null;
  before: ProjectRole | null;
}>;

export const projectMemberSet = defineOperation({
  id: "project_member.set",
  title: {
    en: "Change a member of a project",
    ja: "プロジェクトのメンバーを変更",
  },
  description:
    "Add one person to a shared project, change the role of a person in it, or take the person out. Give projectId from projects_read, personId from members_read, and role: owner, editor or viewer, or null to take the person out. An owner changes the members, an editor changes the project and its chats, and a viewer only reads. A new member reads the full history of each shared chat of the project. Only an owner of the project can do this.",
  words: {
    en: "add a colleague to the project, remove somebody from the project, make them an editor of the project, change the project role",
    ja: "プロジェクトにメンバーを追加する、プロジェクトから外す、プロジェクトの役割を変える、編集者にする",
  },
  ...PROJECT_SHARE_STEP,
  content: {
    scope: "organisation:projects",
    reaches: "organisation",
    readers: projectReaders,
  },
  input: Type.Object(
    { projectId: PROJECT_ID, personId: PERSON_ID, role: orNull(ROLE) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      projectId: PROJECT_ID,
      personId: PERSON_ID,
      role: orNull(ROLE),
      before: orNull(ROLE),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "project_member.set",
    input: ({ projectId, personId }, { before }) => ({
      projectId,
      personId,
      role: before,
    }),
  },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ProjectShareRefusal, MemberSet>> => {
    const opened = await openMember(context, input);
    if (opened.kind === "refused") return opened;
    const { project, before, name } = opened;
    const facts = [
      writtenFact(LABELS.project, project.name),
      writtenFact(LABELS.person, name),
      {
        label: LABELS.role,
        before: before === null ? NONE : PROJECT_ROLE_WORDS[before],
        after: input.role === null ? NONE : PROJECT_ROLE_WORDS[input.role],
      },
    ];
    return before === input.role
      ? { kind: "unchanged", facts, outcome: { ...input, before } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ role, before }) =>
      role === before
        ? "The person had this role already."
        : role === null
          ? "The person is not in the project now."
          : `The person is ${PROJECT_ROLE_WORDS[role].en.toLowerCase()} of the project now.`,
    ja: ({ role, before }) =>
      role === before
        ? "この人はすでにこの役割です。"
        : role === null
          ? "この人をプロジェクトから外しました。"
          : `この人をプロジェクトの${PROJECT_ROLE_WORDS[role].ja}にしました。`,
  },
  run: lookAgain(async (context, input) => {
    const opened = await openMember(context, input);
    if (opened.kind === "refused") return opened;
    const { project, before, userId } = opened;
    const step = {
      operationId: await stepId(context.key),
      expectedAccessRevision: project.access.accessRevision,
      userId,
    };
    const stop =
      before === input.role
        ? null
        : await changeAccess(
            context,
            project.id,
            input.role === null
              ? { kind: "remove_project_member", ...step }
              : { kind: "set_project_member", ...step, role: input.role },
          );
    return stop ?? { kind: "done", outcome: { ...input, before } };
  }),
});

async function openMember(
  context: StepContext,
  { projectId, personId }: Pick<MemberSet, "projectId" | "personId">,
) {
  const [project, people] = await Promise.all([
    readOwnProject(context, projectId),
    listMembers(context),
  ]);
  if (project === null) return refused("project_unavailable");
  if (project.access.kind === "personal") return refused("project_not_shared");
  const person = people.find((each) => each.personId === personId);
  if (person === undefined) return refused("project_member_unavailable");
  const members = await listProjectMembers(
    context.scope.database,
    askerOf(context),
    projectId,
  );
  if (members === null) return refused("project_unavailable");
  return {
    kind: "open",
    project,
    userId: person.userId,
    name: person.displayName,
    before:
      members.find(({ userId }) => userId === person.userId)?.role ?? null,
  } as const;
}

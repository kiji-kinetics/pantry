import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  parseProjectContent,
  parseProjectId,
  projectReferenceIdentity,
  type CaseProjectResult,
  type Project,
  type ProjectCommand,
  type ProjectCommandResult,
  type ProjectContent,
  type ProjectId,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseCaseId, type CaseId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { sha256Hex, uuidOfHex } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type, type Static } from "typebox";
import { readProjectDirectory } from "../chat/projects";
import { signalChat } from "../chat/signals";
import { listVisibleChatTitles } from "../chat/store";
import { moveCase, readCaseProject } from "../projects/case-moves";
import {
  mutateProject,
  readDefaultProject,
  readDeletionBlock,
} from "../projects/commands";
import { readProject } from "../projects/records";
import { observeProjectReference } from "../projects/references";
import {
  askerOf,
  LABELS,
  NONE,
  PROJECT_ID,
  PROJECT_MISSING,
  PROJECT_RECORD_CLOSED,
  projectReaders,
  REVISION,
  stepId,
  placeFact,
  writtenChange,
  writtenFact,
  type StepContext,
} from "./parts";

const NAME = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const BRIEF = textLimit(Type.String({ maxLength: 4000 }));
const LABEL = textLimit(Type.String({ minLength: 1, maxLength: 160 }));

const REFERENCE = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("bakery_run"),
      id: Type.String({ pattern: "^[a-f0-9]{64}$" }),
      label: LABEL,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Literal("commerce_record"),
      type: oneOf([
        "product",
        "order",
        "menu",
        "recipe_revision",
        "production_batch",
      ] as const),
      id: RECORD_ID,
      label: LABEL,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Literal("case_entry"),
      caseId: RECORD_ID,
      entryId: RECORD_ID,
      label: LABEL,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Literal("file"),
      integrationAccountId: RECORD_ID,
      provider: Type.Literal("google_drive"),
      providerFileId: textLimit(Type.String({ minLength: 1, maxLength: 512 })),
      label: LABEL,
    },
    { additionalProperties: false },
  ),
]);

const REFERENCES = Type.Array(REFERENCE, { maxItems: 12 });

const REFUSALS = {
  ...PROJECT_MISSING,
  ...PROJECT_RECORD_CLOSED,
  project_request_invalid: {
    status: 422,
    words: {
      en: "Give the project a name, and give each record one time. Nothing changed.",
      ja: "プロジェクト名を入力し、同じ記録は1回だけ追加してください。変更していません。",
    },
  },
  project_conflict: {
    status: 409,
    words: {
      en: "The project changed in the meantime. Nothing changed. Look at it and try again.",
      ja: "プロジェクトがすでに変更されています。変更していません。確認してからもう一度お試しください。",
    },
    agent: "Call project_read again and use its revision.",
  },
  project_is_default: {
    status: 409,
    words: {
      en: "This is the default project of the shop. Choose another default project first. Nothing changed.",
      ja: "店舗の既定のプロジェクトです。先に別のプロジェクトを既定にしてください。変更していません。",
    },
    agent: "Use project_set_default with another shared project first.",
  },
  project_contains_shared_chats: {
    status: 409,
    words: {
      en: "The project has shared chats. Move or delete them first. Nothing changed.",
      ja: "プロジェクトに共有チャットがあります。先に移動または削除してください。変更していません。",
    },
  },
  project_contains_cases: {
    status: 409,
    words: {
      en: "The project has Cases that are not your private chats. Move them first. Nothing changed.",
      ja: "プロジェクトに、非公開チャット以外のケースがあります。先に移動してください。変更していません。",
    },
    agent: "Use case_move for each Case of project_read.",
  },
  default_project_ineligible: {
    status: 409,
    words: {
      en: "The default project must be a shared project that you own. Nothing changed.",
      ja: "既定にできるのは、自分がオーナーの共有プロジェクトだけです。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.projectManage,
  role: "admin",
  readRole: "asker",
} as const;

const PROJECT_STEP = {
  refusals: REFUSALS,
  subject: ({ projectId }: Readonly<{ projectId: ProjectId }>) => ({
    type: "project",
    id: projectId,
  }),
  authority: AUTHORITY,
  content: {
    scope: "organisation:projects",
    reaches: "organisation",
    readers: projectReaders,
  },
  level: 2,
  readBack: "project_read",
} as const;

type NotDone = Exclude<OperationRun<never, Refusal>, { kind: "done" }>;

async function sendCommand(
  context: OperationContext<Env>,
  command: ProjectCommand,
): Promise<NotDone | null> {
  const { env, scope, actor, now } = context;
  const sent = await mutateProject(
    env,
    scope,
    { userId: askerOf(context).userId, organisationRole: actor.member.role },
    command,
    now,
  );
  if (sent.kind === "accepted") {
    signalChat(scope, { kind: "organisation" });
    return null;
  }
  return notSent(sent.code);
}

function notSent(
  code: Variant<ProjectCommandResult, "rejected">["code"],
): NotDone {
  return code === "project_operation_conflict"
    ? { kind: "unavailable" }
    : refused(code);
}

async function closedReference(
  context: StepContext,
  content: ProjectContent,
  known: readonly Project["references"][number][],
): Promise<boolean> {
  const held = new Set(known.map(projectReferenceIdentity));
  const added = content.references.filter(
    (reference) => !held.has(projectReferenceIdentity(reference)),
  );
  const observed = await Promise.all(
    added.map((reference) =>
      observeProjectReference(
        context.env,
        context.scope,
        askerOf(context),
        reference,
        context.now,
      ),
    ),
  );
  return observed.some(({ kind }) => kind === "unavailable");
}

function recordsFact(
  before: ProjectContent["references"] | null,
  after: ProjectContent["references"],
): OperationFact {
  const names = (list: ProjectContent["references"]) =>
    list.length === 0 ? null : list.map(({ label }) => label).join(", ");
  const next = names(after);
  const now = before === null ? null : names(before);
  return next === null
    ? { label: LABELS.records, before: now, after: NONE, written: true }
    : { label: LABELS.records, before: now, after: next, written: true };
}

type Created = Readonly<{ projectId: ProjectId }>;

export const projectCreate = defineOperation({
  id: "project.create",
  title: { en: "Create a project", ja: "プロジェクトを作成" },
  description:
    "Create a private project for this person: a name, a brief that each chat in the project gets, and records that the chats can read. Give references as an empty list, or with records of project_read or of a page. Only this person can open the project until project_share shares it. To put a chat into it, use chat_move.",
  words: {
    en: "make a new project, start a project for, create a folder for these chats",
    ja: "プロジェクトを作る、新しいプロジェクト、チャット用のフォルダーを作る",
  },
  ...PROJECT_STEP,
  subject: (_input, outcome) => ({
    type: "project",
    id: outcome?.projectId ?? null,
  }),
  content: { ...PROJECT_STEP.content, readers: "asker" },
  repeat: "key",
  input: Type.Object(
    { name: NAME, brief: BRIEF, references: REFERENCES },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { projectId: PROJECT_ID },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "project.delete",
    input: (_input, { projectId }) => ({ projectId }),
  },
  check: (input) =>
    parseProjectContent(input) === null ? "project_request_invalid" : null,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const content = contentOf(input);
    return (await closedReference(context, content, []))
      ? refused("project_reference_unavailable")
      : {
          kind: "card",
          facts: [
            writtenFact(LABELS.name, content.name),
            ...(content.brief === ""
              ? []
              : [writtenFact(LABELS.brief, content.brief)]),
            ...(content.references.length === 0
              ? []
              : [recordsFact(null, content.references)]),
          ],
        };
  },
  say: {
    en: () => "The project is ready.",
    ja: () => "プロジェクトを作成しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Created, Refusal>> => {
    const content = contentOf(input);
    if (await closedReference(context, content, []))
      return refused("project_reference_unavailable");
    const { organisationId, userId } = askerOf(context);
    const id = parseProjectId(
      `project_${uuidOfHex(
        await sha256Hex(`project:${organisationId}:${userId}:${context.key}`),
      )}`,
    );
    if (!id.ok) throw new Error("project_id_invalid");
    const projectId = id.value;
    const stop = await sendCommand(context, {
      kind: "create_project",
      operationId: await stepId(context.key),
      projectId,
      content,
    });
    return stop ?? { kind: "done", outcome: { projectId } };
  },
});

function contentOf(
  input: Readonly<{
    name: string;
    brief: string;
    references: Static<typeof REFERENCES>;
  }>,
): ProjectContent {
  const content = parseProjectContent(input);
  if (content === null) throw new Error("project_content_invalid");
  return content;
}

type Edited = Readonly<{ projectId: ProjectId; changed: boolean }>;

type EditInput = Readonly<{
  projectId: ProjectId;
  revision: number;
  name: string | null;
  brief: string | null;
  references: Static<typeof REFERENCES> | null;
}>;

async function openEdit(context: StepContext, input: EditInput) {
  const project = await readProject(
    context.scope.database,
    askerOf(context),
    input.projectId,
  );
  if (project === null || project.access.role === "viewer")
    return refused("project_unavailable");
  const content = parseProjectContent({
    name: input.name ?? project.name,
    brief: input.brief ?? project.brief,
    references: input.references ?? project.references,
  });
  if (content === null) return refused("project_request_invalid");
  const same = {
    name: content.name === project.name,
    brief: content.brief === project.brief,
    references:
      JSON.stringify(content.references) === JSON.stringify(project.references),
  };
  const unchanged = same.name && same.brief && same.references;
  if (!unchanged && project.revision !== input.revision)
    return refused("project_conflict");
  return (await closedReference(context, content, project.references))
    ? refused("project_reference_unavailable")
    : ({ kind: "open", project, content, same, unchanged } as const);
}

export const projectEdit = defineOperation({
  id: "project.edit",
  title: { en: "Edit a project", ja: "プロジェクトを編集" },
  description:
    "Change the name, the brief or the records of one project. Give projectId from projects_read and revision from project_read. Give null for each part that stays. references replaces the whole list: send the references of project_read back, without the ones to remove and with the new ones. In a shared project, every member and every chat of it gets the change.",
  words: {
    en: "rename the project, change the brief, update the instructions of the project, add a record to the project, remove a file from the project",
    ja: "プロジェクト名を変える、概要を変更、プロジェクトの指示を更新、記録を追加する、ファイルを外す",
  },
  ...PROJECT_STEP,
  repeat: "value",
  input: Type.Object(
    {
      projectId: PROJECT_ID,
      revision: REVISION,
      name: orNull(NAME),
      brief: orNull(BRIEF),
      references: orNull(REFERENCES),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { projectId: PROJECT_ID, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal, Edited>> => {
    const opened = await openEdit(context, input);
    if (opened.kind === "refused") return opened;
    const { project, content, same, unchanged } = opened;
    const facts = [
      same.name
        ? writtenFact(LABELS.project, project.name)
        : writtenChange(LABELS.name, project.name, content.name),
      ...(same.brief
        ? []
        : [
            {
              label: LABELS.brief,
              before: project.brief === "" ? null : project.brief,
              after: content.brief === "" ? NONE : content.brief,
              written: true,
            } satisfies OperationFact,
          ]),
      ...(same.references
        ? []
        : [recordsFact(project.references, content.references)]),
    ];
    return unchanged
      ? {
          kind: "unchanged",
          facts,
          outcome: { projectId: project.id, changed: false },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The project is changed."
        : "The project had these values already.",
    ja: ({ changed }) =>
      changed
        ? "プロジェクトを変更しました。"
        : "プロジェクトはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Edited, Refusal>> => {
    const opened = await openEdit(context, input);
    if (opened.kind === "refused") return opened;
    const { project, content, unchanged } = opened;
    const stop = unchanged
      ? null
      : await sendCommand(context, {
          kind: "edit_project",
          operationId: await stepId(context.key),
          projectId: project.id,
          expectedProjectRevision: project.revision,
          content,
        });
    return (
      stop ?? {
        kind: "done",
        outcome: { projectId: project.id, changed: !unchanged },
      }
    );
  },
});

async function openDeletion(context: StepContext, projectId: ProjectId) {
  const { database, organisationId } = context.scope;
  const project = await readProject(database, askerOf(context), projectId);
  if (project === null || (project.access.role ?? "owner") !== "owner")
    return refused("project_unavailable");
  const block = await readDeletionBlock(database, organisationId, projectId);
  return block === null ? ({ kind: "open", project } as const) : notSent(block);
}

export const projectDelete = defineOperation({
  id: "project.delete",
  title: { en: "Delete a project", ja: "プロジェクトを削除" },
  description:
    "Delete one project that this person owns. Give projectId from projects_read. The private chats in it go to the default project and stay. A project with shared chats or with other Cases, and the default project, cannot be deleted. The brief and the list of records do not come back.",
  words: {
    en: "delete the project, remove this project, close the project folder",
    ja: "プロジェクトを削除する、プロジェクトを消す",
  },
  ...PROJECT_STEP,
  repeat: "value",
  readBack: "projects_read",
  input: Type.Object(
    { projectId: PROJECT_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { projectId: PROJECT_ID },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { projectId },
  ): Promise<OperationCard<Refusal>> => {
    const opened = await openDeletion(context, projectId);
    if (opened.kind === "unavailable") throw new Error("project_not_read");
    return opened.kind === "refused"
      ? opened
      : {
          kind: "card",
          facts: [
            writtenFact(LABELS.project, opened.project.name),
            {
              label: LABELS.chats,
              before: null,
              after: {
                en: "Private chats go to the default project",
                ja: "非公開チャットは既定のプロジェクトへ移動",
              },
            },
          ],
        };
  },
  say: {
    en: () => "The project is deleted.",
    ja: () => "プロジェクトを削除しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { projectId },
  ): Promise<OperationRun<Created, Refusal>> => {
    const opened = await openDeletion(context, projectId);
    if (opened.kind !== "open") return opened;
    const { revision, access } = opened.project;
    const stop = await sendCommand(context, {
      kind: "delete_project",
      operationId: await stepId(context.key),
      projectId,
      expectedProjectRevision: revision,
      expectedAccessRevision: access.accessRevision,
    });
    return stop ?? { kind: "done", outcome: { projectId } };
  },
});

type DefaultSet = Readonly<{
  projectId: ProjectId;
  before: ProjectId | null;
  changed: boolean;
}>;

async function openDefault(context: StepContext, projectId: ProjectId) {
  const { projects, defaultProjectId } = await readProjectDirectory(
    context.scope.database,
    askerOf(context),
  );
  const project = projects.find(({ id }) => id === projectId);
  if (project === undefined) return refused("project_unavailable");
  const now = projects.find(({ id }) => id === defaultProjectId) ?? null;
  const same = defaultProjectId === projectId;
  return !same && project.access.role !== "owner"
    ? refused("default_project_ineligible")
    : ({ kind: "open", project, now, same } as const);
}

export const projectSetDefault = defineOperation({
  id: "project.set_default",
  title: { en: "Set the default project", ja: "既定のプロジェクトを設定" },
  description:
    "Choose the default project of the shop: new chats and new Cases of every member go there. Give projectId from projects_read. It must be a shared project that this person owns. The chats that exist stay where they are.",
  words: {
    en: "make this the default project, new chats go to, change the default project",
    ja: "既定のプロジェクトにする、新しいチャットの入れ先を変える",
  },
  ...PROJECT_STEP,
  repeat: "value",
  readBack: "projects_read",
  input: Type.Object(
    { projectId: PROJECT_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      projectId: PROJECT_ID,
      before: orNull(PROJECT_ID),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "project.set_default",
    input: (_input, { before }) =>
      before === null ? null : { projectId: before },
  },
  card: async (
    context: StepContext,
    { projectId },
  ): Promise<OperationCard<Refusal, DefaultSet>> => {
    const opened = await openDefault(context, projectId);
    if (opened.kind === "refused") return opened;
    const { project, now, same } = opened;
    const facts = [
      now === null
        ? writtenFact(LABELS.defaultProject, project.name)
        : writtenChange(LABELS.defaultProject, now.name, project.name),
    ];
    return same
      ? {
          kind: "unchanged",
          facts,
          outcome: { projectId, before: projectId, changed: false },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "New chats go to this project now."
        : "This was the default project already.",
    ja: ({ changed }) =>
      changed
        ? "新しいチャットはこのプロジェクトに入ります。"
        : "すでに既定のプロジェクトです。",
  },
  run: async (
    context: OperationContext<Env>,
    { projectId },
  ): Promise<OperationRun<DefaultSet, Refusal>> => {
    const opened = await openDefault(context, projectId);
    if (opened.kind === "refused") return opened;
    const pointer = await readDefaultProject(
      context.scope.database,
      context.scope.organisationId,
    );
    const stop = opened.same
      ? null
      : await sendCommand(context, {
          kind: "set_default_project",
          operationId: await stepId(context.key),
          projectId,
          expectedDefaultRevision: pointer.revision,
        });
    return (
      stop ?? {
        kind: "done",
        outcome: {
          projectId,
          before: opened.now?.id ?? null,
          changed: !opened.same,
        },
      }
    );
  },
});

const CASE_REFUSALS = {
  case_not_found: {
    status: 404,
    words: {
      en: "You cannot open this Case. Nothing changed.",
      ja: "このケースは開けません。変更していません。",
    },
    agent: "Use a caseId of project_read or agent_work_read.",
  },
  case_project_conflict: {
    status: 409,
    words: {
      en: "The Case moved in the meantime. Nothing changed. Look at its project and try again.",
      ja: "ケースはすでに移動しています。変更していません。確認してからもう一度お試しください。",
    },
  },
  case_running: {
    status: 409,
    words: {
      en: "The Case works now. Wait until it is ready. Nothing changed.",
      ja: "ケースは処理中です。終わるまでお待ちください。変更していません。",
    },
    agent:
      "This is also the answer for the Case that you work in. Tell the person to move it when you are ready.",
  },
  case_work_unfinished: {
    status: 409,
    words: {
      en: "The Case waits for an answer or has messages that wait. Finish them first. Nothing changed.",
      ja: "ケースに返答待ちか送信待ちのメッセージがあります。先に終わらせてください。変更していません。",
    },
  },
  case_destination_unavailable: {
    status: 409,
    words: {
      en: "The Case cannot go to this project. Use a project that you can change. Nothing changed.",
      ja: "このプロジェクトには移動できません。変更できるプロジェクトを選んでください。変更していません。",
    },
    agent:
      "A Case without a chat goes to a shared project where the person is an owner or an editor, or to the default project.",
  },
  case_move_requires_audience_review: {
    status: 409,
    words: {
      en: "This Case is a shared chat. Share the chat in the other project to move it. Nothing changed.",
      ja: "このケースは共有チャットです。移動するには、別のプロジェクトに共有してください。変更していません。",
    },
    agent: "Use chat_share with the other project.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type CaseRefusal = keyof typeof CASE_REFUSALS;

type CaseMoved = Readonly<{
  caseId: string;
  projectId: ProjectId;
  from: ProjectId | null;
  changed: boolean;
}>;

async function openCase(
  context: StepContext,
  { caseId, projectId }: Readonly<{ caseId: string; projectId: ProjectId }>,
) {
  const scope = askerOf(context);
  const id = parseCaseId(caseId);
  if (!id.ok) return refused("case_not_found");
  const [placement, directory] = await Promise.all([
    readCaseProject(context.scope, scope, id.value),
    readProjectDirectory(context.scope.database, scope),
  ]);
  if (placement === null) return refused("case_not_found");
  const from = placement.projectId;
  const place = placeFact(directory, from, projectId);
  if (place === null) return refused("case_destination_unavailable");
  return {
    kind: "open",
    id: id.value,
    revision: placement.revision,
    place,
    outcome: {
      caseId,
      projectId,
      from: place.before === null ? null : from,
      changed: placement.projectId !== projectId,
    },
  } as const;
}

async function caseFact(
  context: StepContext,
  caseId: CaseId,
): Promise<OperationFact> {
  const titles = await listVisibleChatTitles(
    context.scope.database,
    askerOf(context),
    [caseId],
  );
  const title = titles.get(caseId);
  return title === undefined
    ? { label: LABELS.work, before: null, after: caseId }
    : writtenFact(LABELS.work, title);
}

export const caseMove = defineOperation({
  id: "case.move",
  title: { en: "Move a Case to a project", ja: "ケースをプロジェクトに移動" },
  description:
    "File one Case in another project: the work of an agent from Slack, from mail, from an approval or from a private chat. Give caseId from project_read or agent_work_read, and projectId from projects_read. The Case keeps its content, and its readers do not change. For a Portal chat, chat_move also sets its position in the list.",
  words: {
    en: "move this case to the project, file the Slack work under, put the case in another project",
    ja: "ケースをプロジェクトに移す、別のプロジェクトに入れる",
  },
  refusals: CASE_REFUSALS,
  subject: ({ caseId }) => ({ type: "case", id: caseId }),
  authority: AUTHORITY,
  content: {
    scope: "organisation:projects",
    reaches: "organisation",
    readers: projectReaders,
  },
  level: 1,
  repeat: "value",
  readBack: "project_read",
  input: Type.Object(
    { caseId: RECORD_ID, projectId: PROJECT_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      caseId: RECORD_ID,
      projectId: PROJECT_ID,
      from: orNull(PROJECT_ID),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "case.move",
    input: ({ caseId }, { from }) =>
      from === null ? null : { caseId, projectId: from },
  },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<CaseRefusal, CaseMoved>> => {
    const opened = await openCase(context, input);
    if (opened.kind === "refused") return opened;
    const { id, place, outcome } = opened;
    const facts = [await caseFact(context, id), place];
    return outcome.changed
      ? { kind: "card", facts }
      : { kind: "unchanged", facts, outcome };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The Case is in the other project now."
        : "The Case was in this project already.",
    ja: ({ changed }) =>
      changed
        ? "ケースを別のプロジェクトに移動しました。"
        : "ケースはすでにこのプロジェクトにあります。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<CaseMoved, CaseRefusal>> => {
    const opened = await openCase(context, input);
    if (opened.kind === "refused") return opened;
    const { id, revision, outcome } = opened;
    if (!outcome.changed) return { kind: "done", outcome };
    const { scope, now, key } = context;
    const moved = await moveCase(
      scope,
      askerOf(context).userId,
      id,
      {
        kind: "move_case",
        operationId: await stepId(key),
        expectedRevision: revision,
        projectId: input.projectId,
      },
      now,
    );
    if (moved.kind === "rejected") return notMoved(moved.code);
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome };
  },
});

function notMoved(
  code: Variant<CaseProjectResult, "rejected">["code"],
): Exclude<OperationRun<never, CaseRefusal>, { kind: "done" }> {
  return code === "case_operation_conflict"
    ? { kind: "unavailable" }
    : refused(code);
}

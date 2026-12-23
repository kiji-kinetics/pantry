import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { chatScopeOf } from "@kiji-kinetics/operations/read-member";
import { readProjectDirectory } from "@kiji-kinetics/conversation/chat/projects";
import { listVisibleChatTitles } from "@kiji-kinetics/conversation/chat/store";
import { listProjectMembers } from "@kiji-kinetics/conversation/projects/access";
import { listProjectCases } from "@kiji-kinetics/conversation/projects/case-moves";
import { observeProjects } from "@kiji-kinetics/conversation/projects/references";
import { isProjectId, type ProjectReference } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { Type } from "typebox";

const PROJECTS = 60;
const REFERENCES = 40;
const CASES = 40;
const MEMBERS = 40;

const ROLE = oneOf(["owner", "editor", "viewer"]);

/** The projects of the person who asks, as the chat list shows them. */
export const projectsRead = defineRead({
  id: "projects.read",
  title: { en: "Projects", ja: "プロジェクト一覧" },
  description:
    "Read the projects that this person can open: the name, the start of the brief, whether it is shared, and how many records it refers to. isDefault marks the project where new chats go. For the members, the records and the chats of one project, call project_read with its projectId.",
  words: {
    en: "projects, which projects do we have, shared project, my projects, project folder, default project",
    ja: "プロジェクト一覧、どんなプロジェクトがありますか、共有プロジェクト、自分のプロジェクト、既定のプロジェクト",
  },
  role: "admin",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "project", id: null }),
  view: Type.Object({
    ...boundedList(
      "projects",
      Type.Object({
        projectId: RECORD_ID,
        name: writtenText("member", 200),
        brief: writtenText("member", 300),
        isDefault: Type.Boolean(),
        shared: Type.Boolean(),
        yourRole: ROLE,
        records: Type.Integer({ minimum: 0 }),
        changedAt: ISO_TIME,
      }),
      PROJECTS,
    ),
  }),
  run: async (context: ReadContext<Env>) => {
    const { projects, defaultProjectId } = await readProjectDirectory(
      context.scope.database,
      chatScopeOf(context),
    );
    return {
      kind: "found",
      view: {
        projects: projects.map((project) => ({
          projectId: project.id,
          name: project.name,
          brief: project.brief,
          isDefault: project.id === defaultProjectId,
          shared: project.access.kind === "shared",
          yourRole: project.access.role ?? "owner",
          records: project.references.length,
          changedAt: isoTime(project.updatedAt),
        })),
        more: false,
      },
    };
  },
});

/** One project with its members, its records and the work filed in it. */
export const projectRead = defineRead({
  id: "project.read",
  title: { en: "One project", ja: "プロジェクトの内容" },
  description:
    "Read one project of this person: the brief that its chats get, its members, the records that it refers to, and the chats and other Cases that are filed in it, newest first. Give the projectId of projects_read. chatId is for chat_read, and caseId is for agent_work_steps_read. A title is null when the work did not start in a chat that this person can open.",
  words: {
    en: "brief of the project, who is in the project, members of a project, records of the project, chats in the project, what is this project about",
    ja: "プロジェクトの概要、プロジェクトのメンバー、誰が参加している、参照している記録、プロジェクトのチャット、何のプロジェクト",
  },
  role: "admin",
  readers: "asker",
  input: Type.Object({ projectId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ projectId }) => ({ type: "project", id: projectId }),
  view: Type.Object({
    projectId: RECORD_ID,
    name: writtenText("member", 200),
    brief: writtenText("member", 8000),
    members: Type.Object({
      ...boundedList(
        "people",
        Type.Object({ name: writtenText("member", 200), role: ROLE }),
        MEMBERS,
      ),
    }),
    records: Type.Object({
      ...boundedList(
        "references",
        Type.Object({
          kind: oneOf(["bakery_run", "commerce_record", "case_entry", "file"]),
          label: writtenText("outside", 300),
          id: RECORD_ID,
        }),
        REFERENCES,
      ),
    }),
    ...boundedList(
      "work",
      Type.Object({
        caseId: RECORD_ID,
        chatId: orNull(RECORD_ID),
        title: orNull(writtenText("outside", 200)),
        origin: CODE_WORD,
        filedAt: ISO_TIME,
      }),
      CASES,
    ),
  }),
  run: async (context: ReadContext<Env>, { projectId }) => {
    const { env, scope, now } = context;
    const reader = chatScopeOf(context);
    if (!isProjectId(projectId)) return { kind: "missing" };
    const directory = await readProjectDirectory(scope.database, reader);
    const stored = directory.projects.filter(({ id }) => id === projectId);
    const [[project], members, cases] = await Promise.all([
      observeProjects(env, scope, reader, stored, now),
      listProjectMembers(scope.database, reader, projectId),
      listProjectCases(scope, reader, projectId),
    ]);
    if (project === undefined || members === null || cases === null)
      return { kind: "missing" };
    const filed = cases.slice(0, CASES);
    const titles = await listVisibleChatTitles(
      scope.database,
      reader,
      filed.map(({ caseId }) => caseId),
    );
    return {
      kind: "found",
      view: {
        projectId,
        name: project.name,
        brief: project.brief,
        members: {
          people: members.map(({ displayName, role }) => ({
            name: displayName,
            role,
          })),
          more: false,
        },
        records: {
          references: project.references.map((reference) => ({
            kind: reference.kind,
            label: reference.label,
            id: referenceId(reference),
          })),
          more: false,
        },
        work: filed.map((entry) => ({
          caseId: entry.caseId,
          chatId: entry.conversationId,
          title: titles.get(entry.caseId) ?? null,
          origin: entry.origin,
          filedAt: isoTime(entry.filedAt),
        })),
        more: cases.length > filed.length,
      },
    };
  },
});

function referenceId(reference: ProjectReference): string {
  switch (reference.kind) {
    case "bakery_run":
    case "commerce_record":
      return reference.id;
    case "case_entry":
      return reference.caseId;
    case "file":
      return reference.providerFileId;
    default:
      return assertNever(reference);
  }
}

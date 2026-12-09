import React from "react";
import { Popover } from "@base-ui/react/popover";
import { Box, ChevronDown, ShieldCheck, X } from "lucide-react";
import { assertNever } from "@kiji-kinetics/std";
import type { WorkspaceNavigationGroupName } from "@kiji-kinetics/ui/route";
import {
  workspaceAreaLabel,
  workspacePageText,
} from "@kiji-kinetics/ui/page-names";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import type {
  Project,
  ProjectDirectory,
  ProjectSnapshot,
  ChatContextDetails,
} from "@kiji-kinetics/control-api";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import { bakerySurfaceForOrganisation } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import { useScreenChipDecision } from "./screen-chip";
import { KITCHEN_SURFACE, type PortalPage } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import { CHAT_MESSAGES, type ChatText } from "./chat-messages";

const CONTEXT_MESSAGES = defineMessages({
  en: {
    contextPending: "Context updates with the next message",
    chatContext: "Chat context",
    chipLabel: (label: string) => `Chat context: ${label}`,
    closeChatContext: "Close chat context",
    currentView: "Current view",
    activeWork: "Active work",
    permissionsApply: "Workspace permissions apply",
    loadingKitchen: "Loading Kitchen…",
    kitchenUnavailable: "Kitchen unavailable",
    kitchenCancelled: "Kitchen cancelled",
    kitchenExcluded: "Kitchen excluded",
    kitchenStale: "Kitchen stale",
    stale: " · stale",
    origin: {
      saved: "saved",
      business: "business",
      file: "file",
    } satisfies Record<SourceOrigin, string>,
    revision: (revision: string) => `Revision ${revision}`,
    digest: (digest: string, time: string) =>
      `Digest ${digest} · observed ${time}`,
    kitchenLoads: "Kitchen loads when needed",
    kitchenExcludedNext: "Kitchen context excluded from your next message",
    projectPending: "Project context updates with the next message.",
    projectPreparing: "Preparing project context…",
    projectFailed:
      "Project context preparation did not finish. Retry the message.",
    nextWorkspace: "Your next message will use workspace context.",
    nextProject:
      "Your next message will use this project’s brief and references.",
    projectReady: "Context for the latest message is ready.",
    projectContext: "Project context",
    projectName: (name: string) => `Project: ${name}`,
    referencesUnavailable: "Some project references are unavailable.",
    stopPrevious:
      "Your next message will stop using the previous project’s brief and references.",
    useInstead: (name: string) =>
      `Your next message will use ${name}’s brief and references in place of the previous project’s context.`,
    staysWithChat: "Messages, attachments and findings stay with this chat.",
  },
  ja: {
    contextPending: "次のメッセージでコンテキストを更新します",
    chatContext: "チャットのコンテキスト",
    chipLabel: (label) => `チャットのコンテキスト: ${label}`,
    closeChatContext: "チャットのコンテキストを閉じる",
    currentView: "表示中の画面",
    activeWork: "実行中の作業",
    permissionsApply: "ワークスペースの権限が適用されます",
    loadingKitchen: "キッチンを読み込み中…",
    kitchenUnavailable: "キッチンを利用できません",
    kitchenCancelled: "キッチンの読み込みを中止",
    kitchenExcluded: "キッチンを除外",
    kitchenStale: "キッチン（古い情報）",
    stale: " · 古い情報",
    origin: { saved: "保存済み", business: "業務データ", file: "ファイル" },
    revision: (revision) => `リビジョン ${revision}`,
    digest: (digest, time) => `ダイジェスト ${digest} · ${time}に取得`,
    kitchenLoads: "必要なときにキッチンを読み込みます",
    kitchenExcludedNext:
      "次のメッセージには、キッチンのコンテキストを含めません",
    projectPending:
      "プロジェクトのコンテキストは、次のメッセージで更新されます。",
    projectPreparing: "プロジェクトのコンテキストを準備しています…",
    projectFailed:
      "プロジェクトのコンテキストの準備が完了しませんでした。メッセージを再試行してください。",
    nextWorkspace:
      "次のメッセージでは、ワークスペースのコンテキストを使います。",
    nextProject:
      "次のメッセージでは、このプロジェクトの概要と参考資料を使います。",
    projectReady: "最新のメッセージのコンテキストは準備できています。",
    projectContext: "プロジェクトのコンテキスト",
    projectName: (name) => `プロジェクト: ${name}`,
    referencesUnavailable: "プロジェクトの参考資料の一部を利用できません。",
    stopPrevious:
      "次のメッセージからは、前のプロジェクトの概要と参考資料を使いません。",
    useInstead: (name) =>
      `次のメッセージでは、前のプロジェクトのコンテキストの代わりに、${name}の概要と参考資料を使います。`,
    staysWithChat:
      "メッセージ、添付ファイル、調べた内容はこのチャットに残ります。",
  },
});

type ContextText = (typeof CONTEXT_MESSAGES)["en"];
type SourceOrigin = Variant<ChatContextDetails, "observed">["source"]["origin"];

export type ChatWorkspaceContext = Readonly<{
  organisation: string;
  workspace: string;
  area: WorkspaceNavigationGroupName;
  view: string;
  /** The page of the view, which names it in the Portal's language. */
  page?: PortalPage;
}>;

/**
 * Whether the next message lets the agent load Kitchen. The composer
 * chip decides (Plan 87 phase 2): with the chip off on the Kitchen page, the
 * message keeps the Kitchen out.
 */
type ChatBakeryContext = "included" | "excluded";

type Props = Readonly<{
  organisationId: string;
  context: ChatWorkspaceContext;
  conversation: Chat | null;
  projects: ProjectDirectory | null;
}>;

export function ChatContextChip({
  organisationId,
  context,
  conversation,
  projects,
}: Props): React.ReactNode {
  const language = useLanguage();
  const chat = CHAT_MESSAGES[language];
  const text = CONTEXT_MESSAGES[language];
  const chip = useScreenChipDecision(conversation);
  const bakery: ChatBakeryContext =
    chip.screen?.page === KITCHEN_SURFACE && !chip.attached
      ? "excluded"
      : "included";
  const observations = confirmedContexts(conversation);
  const active = activeConfirmedContext(observations, conversation);
  const label = confirmedContextLabel(
    active,
    organisationId,
    bakery,
    language,
    text,
  );
  const projectState = projectContextState(conversation, projects);
  const projectLabel =
    projectState.kind === "pending"
      ? text.contextPending
      : projectState.desired?.name;
  const view =
    context.page === undefined
      ? context.view
      : workspacePageText(context.page, language).navigationLabel;
  return (
    <Popover.Root>
      <Popover.Trigger
        className="chat-context-chip"
        aria-label={text.chipLabel(
          projectLabel === undefined ? label : `${label} · ${projectLabel}`,
        )}
      >
        <span>
          {projectLabel === undefined ? label : `${label} · ${projectLabel}`}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={8}
          align="start"
          collisionPadding={12}
          collisionAvoidance={{ side: "flip", align: "shift" }}
          className="chat-context-positioner"
        >
          <Popover.Popup className="chat-context-popup">
            <div className="chat-context-heading">
              <Popover.Title>{text.chatContext}</Popover.Title>
              <Popover.Close aria-label={text.closeChatContext}>
                <X size={15} aria-hidden="true" />
              </Popover.Close>
            </div>
            <p className="chat-context-scope">
              {context.organisation} · {context.workspace}
            </p>
            <dl>
              <dt>{text.currentView}</dt>
              <dd>
                {workspaceAreaLabel(context.area, language)} · {view}
              </dd>
            </dl>
            {active !== null ? (
              <dl aria-live="polite">
                <dt>{text.activeWork}</dt>
                <dd>{label}</dd>
              </dl>
            ) : null}
            {observations
              .filter(isSourceObservation)
              .slice(-8)
              .map(renderSourceObservation.bind(null, language, text))}
            {active?.kind === "failed" || active?.kind === "cancelled" ? (
              <p role="status">{CHAT_TEXTS.in(language, active.message)}</p>
            ) : null}
            <p className="chat-context-source">
              <Box size={14} aria-hidden="true" />
              <span>{bakeryContextDescription(bakery, text)}</span>
            </p>
            {renderProjectContext(conversation, projects, chat, text)}
            <p className="chat-context-source">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>{text.permissionsApply}</span>
            </p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function confirmedContexts(
  conversation: Chat | null,
): readonly ChatContextDetails[] {
  if (conversation === null) return [];
  const requestId =
    conversation.work.kind === "ready"
      ? latestUserRequestId(conversation.timeline)
      : conversation.work.requestId;
  const contexts: Readonly<{
    createdAt: number;
    details: ChatContextDetails;
  }>[] = [];
  for (const event of conversation.timeline) {
    if (
      event.requestId === requestId &&
      (event.kind === "context" ||
        event.kind === "activity" ||
        event.kind === "progress") &&
      event.contextDetails !== undefined
    )
      contexts.push({
        createdAt: event.createdAt,
        details: event.contextDetails,
      });
  }
  return contexts.sort(compareContextTime).map(contextDetails);
}

function compareContextTime(
  first: Readonly<{ createdAt: number }>,
  second: Readonly<{ createdAt: number }>,
): number {
  return first.createdAt - second.createdAt;
}
function contextDetails(
  context: Readonly<{ details: ChatContextDetails }>,
): ChatContextDetails {
  return context.details;
}

function latestUserRequestId(timeline: Chat["timeline"]): string | undefined {
  for (let index = timeline.length - 1; index >= 0; index -= 1)
    if (timeline[index]?.kind === "user") return timeline[index]?.requestId;
  return undefined;
}

function activeConfirmedContext(
  contexts: readonly ChatContextDetails[],
  conversation: Chat | null,
): ChatContextDetails | null {
  const terminal = new Set<string>();
  let latest: ChatContextDetails | null = null;
  for (const context of [...contexts].reverse()) {
    if (context.kind !== "observed" && context.kind !== "preparing")
      terminal.add(context.effectId);
    if (
      context.kind === "preparing" &&
      !terminal.has(context.effectId) &&
      conversation?.work.kind === "running"
    )
      return context;
    if (context.kind === "preparing") continue;
    if (latest === null) latest = context;
  }
  return latest;
}

function confirmedContextLabel(
  context: ChatContextDetails | null,
  organisationId: string,
  bakery: ChatBakeryContext,
  language: Language,
  text: ContextText,
): string {
  if (context === null) return workspaceAreaLabel("Workspace", language);
  switch (context.kind) {
    case "preparing":
      return text.loadingKitchen;
    case "failed":
      return text.kitchenUnavailable;
    case "cancelled":
      return text.kitchenCancelled;
    case "observed":
      return workspaceAreaLabel(context.area, language);
    case "ready": {
      if (bakery === "excluded") return text.kitchenExcluded;
      const surface = bakerySurfaceForOrganisation(organisationId);
      return surface !== null &&
        surface.surfaceSessionId() === context.surfaceSessionId &&
        surface.surfaceEpoch() === context.surfaceEpoch
        ? workspaceAreaLabel("kitchen", language)
        : text.kitchenStale;
    }
    default:
      return assertNever(context);
  }
}

function isSourceObservation(
  context: ChatContextDetails,
): context is Variant<ChatContextDetails, "observed"> {
  return context.kind === "observed";
}

function renderSourceObservation(
  language: Language,
  text: ContextText,
  context: Variant<ChatContextDetails, "observed">,
): React.ReactNode {
  const source = context.source;
  const stale =
    source.origin !== "saved" && Date.now() - source.observedAt > 5 * 60_000;
  return (
    <dl key={`${source.id}:${source.digest}`}>
      <dt>
        {workspaceAreaLabel(context.area, language)} ·{" "}
        {text.origin[source.origin]}
        {stale ? text.stale : ""}
      </dt>
      <dd>
        {source.id}
        <br />
        {text.revision(source.revision)}
        <br />
        {text.digest(
          source.digest.slice(0, 12),
          new Date(source.observedAt).toLocaleTimeString(portalLocale()),
        )}
      </dd>
    </dl>
  );
}

function bakeryContextDescription(
  context: ChatBakeryContext,
  text: ContextText,
): string {
  switch (context) {
    case "included":
      return text.kitchenLoads;
    case "excluded":
      return text.kitchenExcludedNext;
    default:
      return assertNever(context, "Unknown Kitchen attachment state");
  }
}

type ProjectContextState = Readonly<{ desired: Project | null }> &
  (
    | Readonly<{
        kind: "next_message" | "preparing" | "failed";
        snapshot: null;
      }>
    | Readonly<{
        kind: "accepted" | "pending";
        snapshot: ProjectSnapshot;
      }>
  );
function projectContextState(
  conversation: Chat | null,
  projects: ProjectDirectory | null,
): ProjectContextState {
  if (conversation === null)
    return { kind: "next_message", desired: null, snapshot: null };
  const placement = conversation.placement;
  const snapshot = conversation.projectContext;
  const applied = snapshot?.layer;
  const desired =
    placement === undefined || placement === null
      ? null
      : (projects?.projects.find(
          projectWithId.bind(null, placement.projectId),
        ) ?? null);
  const active =
    conversation.work.kind === "running" ||
    conversation.work.kind === "cancelling";
  const changed =
    placement !== null &&
    (applied?.membershipRevision !== placement.membershipRevision ||
      (applied?.kind === "project" &&
        applied.contentRevision !== desired?.contentRevision));
  if (changed && snapshot !== null)
    return { kind: "pending", desired, snapshot };
  if (active && snapshot === null)
    return { kind: "preparing", desired, snapshot };
  if (conversation.work.kind === "failed" && snapshot === null)
    return { kind: "failed", desired, snapshot };
  if (snapshot === null) return { kind: "next_message", desired, snapshot };
  return { kind: "accepted", desired, snapshot };
}
function projectStateDescription(
  state: ProjectContextState,
  text: ContextText,
): string {
  switch (state.kind) {
    case "pending":
      return text.projectPending;
    case "preparing":
      return text.projectPreparing;
    case "failed":
      return text.projectFailed;
    case "next_message":
      return state.desired === null ? text.nextWorkspace : text.nextProject;
    case "accepted":
      return text.projectReady;
    default:
      return assertNever(state);
  }
}
function renderProjectContext(
  conversation: Chat | null,
  projects: ProjectDirectory | null,
  chat: ChatText,
  text: ContextText,
): React.ReactNode {
  if (conversation === null) return null;
  const state = projectContextState(conversation, projects);
  const applied = state.snapshot?.layer;
  return (
    <section className="project-context" aria-label={text.projectContext}>
      <strong>
        {text.projectName(state.desired?.name ?? chat.defaultProject)}
      </strong>
      <p role="status">{projectStateDescription(state, text)}</p>
      {applied?.kind === "project" &&
      applied.references.some(isUnavailableReference) ? (
        <p role="note">{text.referencesUnavailable}</p>
      ) : null}
      {state.kind === "pending" ? (
        <p>
          {state.desired === null
            ? text.stopPrevious
            : text.useInstead(state.desired.name)}
        </p>
      ) : null}
      <p>{text.staysWithChat}</p>
    </section>
  );
}
function isUnavailableReference(
  observation: Variant<
    NonNullable<ProjectSnapshot["layer"]>,
    "project"
  >["references"][number],
): boolean {
  return observation.kind !== "available";
}
function projectWithId(id: string, project: { id: string }): boolean {
  return project.id === id;
}

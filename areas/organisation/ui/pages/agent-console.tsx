import { Select } from "@kiji-kinetics/ui/select";
import { Button, EmptyState, SideDrawer } from "@kiji-kinetics/ui/index";
import React from "react";
import { Link, useLocation } from "react-router";
import { pageLink } from "@kiji-kinetics/ui/page-address";
import { brainAddress, brainAddressSearch } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import {
  ArrowRight,
  CircleAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";

import type {
  AgentDefinition,
  AgentInstallation,
  AgentOperationsSnapshot,
  CueBinding,
  ScheduleBinding,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { Skill } from "@kiji-kinetics/control-api";
import {
  Notice,
  StatusChip,
  TechnicalDetails,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import { AgentDetail } from "./agent-detail";
import {
  activateAgentSteps,
  activeInstallationsForDefinition,
  areaById,
  agentCueBindings,
  agentScheduleBindings,
  attachedSkillRefs,
  definitionById,
  installationsForDefinition,
  openProposalsForDefinition,
  readFormList,
  readFormText,
  type AgentOperationMutationState,
  type AgentOperationRunner,
  type AgentOperationStep,
  type AgentOperationSubmitter,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import { DocumentEditor, type AgentRevisionLoader } from "./agent-documents";
import { AgentModal } from "./agent-modal";
import "./agent-rows.css";
import {
  agentStarterTemplates,
  starterTemplateById,
  type AgentStarterTemplate,
} from "./agent-templates";
import {
  AGENT_MESSAGES,
  agentCapabilities,
  agentMessages,
  CapabilityChoices,
  capabilityLabel,
  cueTriggerLabel,
  lifecycleChip,
  MutationFeedback,
  renderChoiceItem,
  scheduleTriggerLabel,
} from "./agent-console-parts";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { AgentSkillRef } from "@kiji-kinetics/control-api";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { humanizeIdentifier } from "@kiji-kinetics/ui/formatting";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";

const MESSAGES = defineMessages({
  en: {
    createAgent: "Create agent",
    roleReviewsOnly:
      "Your role can review agent activity. An owner or admin can change the agent setup.",
    pageDescription: "Choose when agents run and what needs your approval.",
    agentViews: "Agent views",
    yourAgents: "Your agents",
    work: { recent: "Recent work", history: "Work history" },
    viewAllWork: "View all work",
    noAgentsYet: "No agents yet",
    ownerCreatesFirst: "An owner or admin can create the first agent.",
    createFirstAgent: "Create your first agent",
    createFirstAgentDetail:
      "Agents watch your workspace and prepare work for review. Start from a template, or write one from scratch.",
    useTemplate: (name: string) => `Use ${name} template`,
    noAutomaticTriggers: "No automatic triggers",
    noCommerceTools: "No commerce tools",
    activate: "Activate",
    configure: "Configure",
    viewAgent: "View agent",
    notActiveYet: "Not active yet.",
    activeIn: (areas: string) => `Active in ${areas}`,
    manualOnly: "Manual only",
    triggersEnabled: "Triggers enabled",
    hasSuggestedChanges: (name: string) => `${name} has suggested changes`,
    updatesReady: (count: number) =>
      `${count} ${count === 1 ? "instruction or skill update is" : "instruction or skill updates are"} ready for review.`,
    reviewChanges: "Review changes",
    isNotActiveYet: (name: string) => `${name} is not active yet`,
    activateToWork:
      "Activate it to let it work. You can change what it reads and does later.",
    chooseWhenRuns: (name: string) => `Choose when ${name} runs automatically`,
    runManuallyNow:
      "You can run it manually now. Add an event or schedule to automate its work.",
    chooseTriggers: "Choose triggers",
    noAgentWork: "No agent work yet.",
    agentRequest: "Agent request",
    caseOpen: "Open",
    resultsAwaiting: (count: number) =>
      `${count} ${count === 1 ? "result" : "results"} awaiting delivery`,
    resultsDelivered: (count: number) =>
      `${count} ${count === 1 ? "result" : "results"} delivered`,
    noResultsYet: "No results delivered yet",
    createAgentDescription:
      "The agent starts at once, with the access that you choose.",
    startFromTemplate: "Start from a template",
    startFrom: "Start from",
    blank: "Blank",
    sensitivity: {
      ordinary: "Ordinary",
      sensitive: "Sensitive",
    } as Readonly<Record<string, string>>,
    createSkill: "Create skill",
    title: "Title",
    sensitivityLabel: "Sensitivity",
    name: "Name",
    role: "Role",
    purpose: "Purpose",
    starterSkill: "Starter skill",
    alsoCreateSkill: "Also create this skill and attach it",
    skillTitle: "Skill title",
    skillInstructions: "Skill instructions",
    agentCreated: "Agent created.",
    skills: "Skills",
    noSkillsYet: "No skills yet",
    skillsDescription: "Skills are reusable instructions any agent can follow.",
    editSkill: (title: string) => `Edit ${title}`,
    publishSkillUpdate: "Publish skill update",
    notAttached: " · not attached to any agent",
    usedBy: (names: string) => ` · used by ${names}`,
    version: (revision: number) => ` · version ${revision}`,
  },
  ja: {
    createAgent: "エージェントを作成",
    roleReviewsOnly:
      "あなたの役割では、エージェントのアクティビティを確認できます。エージェントの設定を変更できるのは、オーナーまたは管理者です。",
    pageDescription: "エージェントが動く時間と、承認が必要な操作を選びます。",
    agentViews: "エージェントの表示",
    yourAgents: "あなたのエージェント",
    work: { recent: "最近の作業", history: "作業の履歴" },
    viewAllWork: "すべての作業を見る",
    noAgentsYet: "エージェントはまだありません",
    ownerCreatesFirst:
      "最初のエージェントは、オーナーまたは管理者が作成できます。",
    createFirstAgent: "最初のエージェントを作成",
    createFirstAgentDetail:
      "エージェントはワークスペースを見守り、確認用の作業を準備します。テンプレートから始めるか、一から書いてください。",
    useTemplate: (name) => `テンプレート「${name}」を使う`,
    noAutomaticTriggers: "自動のトリガーなし",
    noCommerceTools: "販売のツールなし",
    activate: "有効にする",
    configure: "設定",
    viewAgent: "エージェントを見る",
    notActiveYet: "まだ有効ではありません。",
    activeIn: (areas) => `${areas} で有効`,
    manualOnly: "手動のみ",
    triggersEnabled: "トリガー有効",
    hasSuggestedChanges: (name) => `${name} から変更の提案があります`,
    updatesReady: (count) => `指示またはスキルの更新${count}件が確認待ちです。`,
    reviewChanges: "変更を確認",
    isNotActiveYet: (name) => `${name} はまだ有効ではありません`,
    activateToWork:
      "有効にすると作業を始めます。読み取る内容と行う操作は、あとで変更できます。",
    chooseWhenRuns: (name) => `${name} が自動で動くタイミングを選んでください`,
    runManuallyNow:
      "今は手動で実行できます。作業を自動にするには、イベントかスケジュールを追加してください。",
    chooseTriggers: "トリガーを選ぶ",
    noAgentWork: "エージェントの作業はまだありません。",
    agentRequest: "エージェントへの依頼",
    caseOpen: "進行中",
    resultsAwaiting: (count) => `結果${count}件が送信待ち`,
    resultsDelivered: (count) => `結果${count}件を送信済み`,
    noResultsYet: "まだ結果は送信されていません",
    createAgentDescription:
      "エージェントは、選んだアクセス権ですぐに動き始めます。",
    startFromTemplate: "テンプレートから始める",
    startFrom: "テンプレート",
    blank: "空白",
    sensitivity: { ordinary: "通常", sensitive: "機密" },
    createSkill: "スキルを作成",
    title: "タイトル",
    sensitivityLabel: "機密性",
    name: "名前",
    role: "役割",
    purpose: "目的",
    starterSkill: "最初のスキル",
    alsoCreateSkill: "このスキルも作成して追加する",
    skillTitle: "スキルのタイトル",
    skillInstructions: "スキルの指示",
    agentCreated: "エージェントを作成しました。",
    skills: "スキル",
    noSkillsYet: "スキルはまだありません",
    skillsDescription:
      "スキルは、どのエージェントも使える再利用できる指示です。",
    editSkill: (title) => `${title} を編集`,
    publishSkillUpdate: "スキルの更新を公開",
    notAttached: " · どのエージェントにも未追加",
    usedBy: (names) => ` · 使用: ${names}`,
    version: (revision) => ` · バージョン ${revision}`,
  },
});

type ConsoleMessages = (typeof MESSAGES)["en"];

/** The messages for code outside a component, such as a row of the list. */
function currentMessages(): ConsoleMessages {
  return MESSAGES[portalLanguage()];
}

type AgentsPageProps = {
  readonly organisationId: string;
  readonly snapshot: AgentOperationsSnapshot;
  readonly submit: AgentOperationSubmitter;
  readonly run: AgentOperationRunner;
  readonly mutation: AgentOperationMutationState;
  readonly canConfigure: boolean;
  readonly loadRevisions: AgentRevisionLoader;
  /** The Activity tab, where the whole history of agent work is. */
  readonly activityHref?: string;
  /** The tabs of the page, shown under its heading. */
  readonly tabs?: React.ReactNode;
};

type ConsoleView =
  | { readonly kind: "list" }
  | { readonly kind: "agent"; readonly agentDefinitionId: string };

/** Creation flows render as modals layered over the current view. */
type ConsoleDraft =
  | { readonly kind: "none" }
  | { readonly kind: "agent"; readonly templateId: string | null }
  | { readonly kind: "skill" };

const LIST_VIEW: ConsoleView = { kind: "list" };
const NO_DRAFT: ConsoleDraft = { kind: "none" };

export function AgentsPage(props: AgentsPageProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const [view, setView] = React.useState<ConsoleView>(LIST_VIEW);
  const [draft, setDraft] = React.useState<ConsoleDraft>(NO_DRAFT);
  const resolved = resolveConsoleView(view, props.snapshot);
  const viewContent = React.useRef<HTMLDivElement>(null);
  const previousView = React.useRef(resolved);
  React.useEffect(
    focusConsoleView.bind(null, viewContent, previousView, resolved),
    [resolved],
  );
  return (
    <section className="agents-page" aria-labelledby="portal-page-title">
      <AgentsPageHeading>
        {props.canConfigure && props.snapshot.definitions.length > 0 ? (
          <Button
            variant="primary"
            onClick={showDraft.bind(null, setDraft, {
              kind: "agent",
              templateId: null,
            })}
          >
            <PlusIcon />
            {messages.createAgent}
          </Button>
        ) : null}
      </AgentsPageHeading>
      {props.tabs}
      {props.canConfigure ? null : (
        <Notice tone="neutral" announcement="none">
          {messages.roleReviewsOnly}
        </Notice>
      )}
      <div ref={viewContent}>
        {renderConsoleView(resolved, setView, setDraft, props)}
      </div>
      {renderConsoleDraft(draft, setDraft, props)}
    </section>
  );
}

/** The heading of the Agents page, with an optional action beside it. */
export function AgentsPageHeading(props: {
  readonly children?: React.ReactNode;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  return (
    <header className="agents-page-heading">
      <div>
        <h1 id="portal-page-title" tabIndex={-1}>
          {workspacePageText("agents", language).title}
        </h1>
        <p>{messages.pageDescription}</p>
      </div>
      {props.children}
    </header>
  );
}

/**
 * The tabs of the Agents page: the agents, the work they did, and the runs
 * of their schedules.
 */
export function AgentsTabs(props: {
  readonly active: "agents" | "activity" | "schedules";
  readonly agentsHref: string;
  readonly activityHref: string;
  readonly schedulesHref: string;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const agent = AGENT_MESSAGES[language];
  // With the chat open, a tab changes the page beside the chat.
  const location = useLocation();
  const agents = pageLink(location, props.agentsHref);
  const activity = pageLink(location, props.activityHref);
  const schedules = pageLink(location, props.schedulesHref);
  return (
    <nav className="agent-console-nav" aria-label={messages.agentViews}>
      <Link
        className={
          props.active === "agents"
            ? "console-tab console-tab-active"
            : "console-tab"
        }
        to={agents.to}
        state={agents.state}
        aria-current={props.active === "agents" ? "page" : undefined}
      >
        {workspacePageText("agents", language).title}
      </Link>
      <Link
        className={
          props.active === "activity"
            ? "console-tab console-tab-active"
            : "console-tab"
        }
        to={activity.to}
        state={activity.state}
        aria-current={props.active === "activity" ? "page" : undefined}
      >
        {agent.activity}
      </Link>
      <Link
        className={
          props.active === "schedules"
            ? "console-tab console-tab-active"
            : "console-tab"
        }
        to={schedules.to}
        state={schedules.state}
        aria-current={props.active === "schedules" ? "page" : undefined}
      >
        {agent.schedules}
      </Link>
    </nav>
  );
}

function focusConsoleView(
  content: React.RefObject<HTMLDivElement | null>,
  previous: React.RefObject<ConsoleView>,
  view: ConsoleView,
): void {
  if (previous.current === view) return;
  previous.current = view;
  const heading = content.current?.querySelector<HTMLElement>("h2");
  if (heading === null || heading === undefined) return;
  heading.tabIndex = -1;
  heading.focus();
}

function renderConsoleDraft(
  draft: ConsoleDraft,
  setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>,
  props: AgentsPageProps,
): React.ReactNode {
  switch (draft.kind) {
    case "none":
      return null;
    case "agent":
      return (
        <NewAgentModal
          {...props}
          templateId={draft.templateId}
          setDraft={setDraft}
        />
      );
    case "skill":
      return <NewSkillModal {...props} setDraft={setDraft} />;
    default:
      return assertNever(draft, "Unhandled agent console view");
  }
}

function showDraft(
  setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>,
  draft: ConsoleDraft,
): void {
  setDraft(draft);
}

function resolveConsoleView(
  view: ConsoleView,
  snapshot: AgentOperationsSnapshot,
): ConsoleView {
  if (
    view.kind === "agent" &&
    definitionById(snapshot, view.agentDefinitionId) === null
  ) {
    return LIST_VIEW;
  }
  return view;
}

function renderConsoleView(
  view: ConsoleView,
  setView: React.Dispatch<React.SetStateAction<ConsoleView>>,
  setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>,
  props: AgentsPageProps,
): React.ReactNode {
  switch (view.kind) {
    case "list":
      return <AgentListView {...props} setView={setView} setDraft={setDraft} />;
    case "agent": {
      const definition = definitionById(props.snapshot, view.agentDefinitionId);
      if (definition === null) return null;
      return (
        <AgentDetail
          snapshot={props.snapshot}
          definition={definition}
          submit={props.submit}
          run={props.run}
          mutation={props.mutation}
          canConfigure={props.canConfigure}
          loadRevisions={props.loadRevisions}
          onBack={showView.bind(null, setView, LIST_VIEW)}
        />
      );
    }
    default:
      return assertNever(view, "Unhandled agent console view");
  }
}

function showView(
  setView: React.Dispatch<React.SetStateAction<ConsoleView>>,
  view: ConsoleView,
): void {
  setView(view);
}

type ConsoleViewProps = AgentsPageProps & {
  readonly setView: React.Dispatch<React.SetStateAction<ConsoleView>>;
  readonly setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>;
};

function PlusIcon(): React.ReactNode {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M7 2.5v9M2.5 7h9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AgentListView(props: ConsoleViewProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <div className="agent-console">
      <AgentAttention {...props} />
      {props.snapshot.definitions.length === 0 ? (
        <AgentBlankState {...props} />
      ) : (
        <section className="agent-roster" aria-labelledby="agent-roster-title">
          <h2 id="agent-roster-title">{messages.yourAgents}</h2>
          <ul className="agent-rows">
            {props.snapshot.definitions.map(renderAgentRow.bind(null, props))}
          </ul>
        </section>
      )}
      <div className="agent-recent-work">
        <AgentActivity
          cases={props.snapshot.activeCases.slice(0, 3)}
          title="recent"
          activityHref={props.activityHref}
        />
        {props.snapshot.activeCases.length > 0 &&
        props.activityHref !== undefined ? (
          <Link className="agent-text-action" to={props.activityHref}>
            {messages.viewAllWork} <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function AgentBlankState(props: ConsoleViewProps): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  if (!props.canConfigure) {
    return (
      <EmptyState
        title={messages.noAgentsYet}
        description={messages.ownerCreatesFirst}
        icon={<AgentBlankIcon />}
      />
    );
  }
  return (
    <div className="agent-blank-state">
      <EmptyState
        title={messages.createFirstAgent}
        description={messages.createFirstAgentDetail}
        icon={<AgentBlankIcon />}
        actions={
          <Button
            variant="primary"
            onClick={showDraft.bind(null, props.setDraft, {
              kind: "agent",
              templateId: null,
            })}
          >
            <PlusIcon />
            {messages.createAgent}
          </Button>
        }
      />
      <div className="template-row">
        {agentStarterTemplates(language).map(
          renderTemplateCard.bind(null, props, messages),
        )}
      </div>
    </div>
  );
}

function AgentBlankIcon(): React.ReactNode {
  return (
    <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="4" y="8" width="16" height="12" rx="3" />
        <path d="M12 4v4M9 14h.01M15 14h.01" />
      </svg>
  );
}

function renderTemplateCard(
  props: ConsoleViewProps,
  messages: ConsoleMessages,
  template: AgentStarterTemplate,
): React.ReactNode {
  return (
    <button
      type="button"
      className="template-card"
      aria-label={messages.useTemplate(template.name)}
      key={template.templateId}
      onClick={showDraft.bind(null, props.setDraft, {
        kind: "agent",
        templateId: template.templateId,
      })}
    >
      <h3>{template.name}</h3>
      <p>{template.tagline}</p>
    </button>
  );
}

/** One agent: its job, when it runs, and which tools it has. */
function renderAgentRow(
  props: ConsoleViewProps,
  definition: AgentDefinition,
): React.ReactNode {
  const installations = activeInstallationsForDefinition(
    props.snapshot,
    definition.agentDefinitionId,
  );
  const cues = agentCueBindings(
    props.snapshot,
    definition.agentDefinitionId,
  ).filter(bindingCanRun.bind(null, props.snapshot, installations));
  const schedules = agentScheduleBindings(
    props.snapshot,
    definition.agentDefinitionId,
  ).filter(bindingCanRun.bind(null, props.snapshot, installations));
  const triggers = [
    ...cues.map(cueTriggerLabel),
    ...schedules.map(scheduleTriggerLabel),
  ];
  const capabilities = Array.from(
    new Set(installations.flatMap(installationCapabilities)),
  );
  const status = agentCardStatus(
    props.snapshot,
    definition,
    installations,
    cues.length + schedules.length,
  );
  const messages = currentMessages();
  return (
    <li className="agent-row" key={definition.agentDefinitionId}>
      <div className="agent-row-main">
        <h3>
          {definition.displayName}
          {/* The triggers of a running agent say that it runs. */}
          {status.kind === "success" ? null : <StatusChip status={status} />}
        </h3>
        <p>{definition.purpose}</p>
        <p className="agent-row-facts">
          <span title={agentAssignmentSummary(props.snapshot, installations)}>
            <Zap size={15} aria-hidden="true" />
            {triggers.length === 0
              ? messages.noAutomaticTriggers
              : triggers.join(" · ")}
          </span>
          <span>
            <ShieldCheck size={15} aria-hidden="true" />
            {capabilities.length === 0
              ? messages.noCommerceTools
              : capabilities.map(capabilityLabel).join(" · ")}
          </span>
        </p>
      </div>
      <span className="agent-card-actions">
        {props.canConfigure &&
        definition.lifecycle === "active" &&
        !installations.some(hasActiveArea.bind(null, props.snapshot)) &&
        !installationsForDefinition(
          props.snapshot,
          definition.agentDefinitionId,
        ).some(installationIsSuspended) ? (
          <button
            type="button"
            className="agent-text-action"
            disabled={props.mutation.kind === "submitting"}
            onClick={activateAgent.bind(null, props, definition)}
          >
            {messages.activate}
            <span className="visually-hidden"> {definition.displayName}</span>
          </button>
        ) : null}
        <button
          type="button"
          className="agent-text-action"
          onClick={showView.bind(null, props.setView, {
            kind: "agent",
            agentDefinitionId: definition.agentDefinitionId,
          })}
        >
          {props.canConfigure ? messages.configure : messages.viewAgent}
          <span className="visually-hidden"> {definition.displayName}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}

function bindingCanRun(
  snapshot: AgentOperationsSnapshot,
  installations: readonly AgentInstallation[],
  binding: CueBinding | ScheduleBinding,
): boolean {
  if (
    !binding.enabled ||
    areaById(snapshot, binding.areaId)?.lifecycle !== "active"
  )
    return false;
  const installation = installations.find(
    installationHasId.bind(null, binding.installationId),
  );
  return (
    installation?.areaAssignments.some(
      assignmentHasArea.bind(null, binding.areaId),
    ) ?? false
  );
}

function installationHasId(
  id: string,
  installation: AgentInstallation,
): boolean {
  return installation.installationId === id;
}

function assignmentHasArea(
  areaId: string,
  assignment: AgentInstallation["areaAssignments"][number],
): boolean {
  return assignment.areaId === areaId;
}

function installationCapabilities(
  installation: AgentInstallation,
): readonly string[] {
  return installation.grantedCapabilities;
}

function installationIsSuspended(installation: AgentInstallation): boolean {
  return installation.lifecycle === "suspended";
}

function agentAssignmentSummary(
  snapshot: AgentOperationsSnapshot,
  installations: readonly AgentInstallation[],
): string {
  const names = new Set<string>();
  for (const installation of installations) {
    for (const assignment of installation.areaAssignments) {
      const area = areaById(snapshot, assignment.areaId);
      if (area?.lifecycle === "active") names.add(area.name);
    }
  }
  const messages = currentMessages();
  return names.size === 0
    ? messages.notActiveYet
    : messages.activeIn(Array.from(names).join(", "));
}

function hasActiveArea(
  snapshot: AgentOperationsSnapshot,
  installation: AgentInstallation,
): boolean {
  for (const assignment of installation.areaAssignments) {
    if (areaById(snapshot, assignment.areaId)?.lifecycle === "active")
      return true;
  }
  return false;
}

function agentCardStatus(
  snapshot: AgentOperationsSnapshot,
  definition: AgentDefinition,
  installations: readonly AgentInstallation[],
  triggerCount: number,
): StatusChipStatus {
  const messages = currentMessages();
  if (definition.lifecycle === "archived")
    return lifecycleChip(definition.lifecycle);
  if (
    installations.length === 0 &&
    installationsForDefinition(snapshot, definition.agentDefinitionId).some(
      installationIsSuspended,
    )
  ) {
    return lifecycleChip("suspended");
  }
  if (!installations.some(hasActiveArea.bind(null, snapshot)))
    return { kind: "warning", label: agentMessages().notActive };
  if (triggerCount === 0)
    return { kind: "neutral", label: messages.manualOnly };
  return { kind: "success", label: messages.triggersEnabled };
}

function AgentAttention(props: ConsoleViewProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  for (const definition of props.snapshot.definitions) {
    const proposals = openProposalsForDefinition(props.snapshot, definition);
    if (proposals.length > 0) {
      return (
        <div className="agent-attention">
          <CircleAlert size={20} aria-hidden="true" />
          <div>
            <h2>{messages.hasSuggestedChanges(definition.displayName)}</h2>
            <p>{messages.updatesReady(proposals.length)}</p>
          </div>
          <button
            type="button"
            className="agent-attention-action"
            onClick={showView.bind(null, props.setView, {
              kind: "agent",
              agentDefinitionId: definition.agentDefinitionId,
            })}
          >
            {messages.reviewChanges}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      );
    }
  }
  if (!props.canConfigure) return null;
  for (const definition of props.snapshot.definitions) {
    if (definition.lifecycle !== "active") continue;
    const installations = activeInstallationsForDefinition(
      props.snapshot,
      definition.agentDefinitionId,
    );
    if (
      installations.length === 0 &&
      installationsForDefinition(
        props.snapshot,
        definition.agentDefinitionId,
      ).some(installationIsSuspended)
    )
      continue;
    const assigned = installations.some(
      hasActiveArea.bind(null, props.snapshot),
    );
    const enabled = [
      ...agentCueBindings(props.snapshot, definition.agentDefinitionId),
      ...agentScheduleBindings(props.snapshot, definition.agentDefinitionId),
    ].some(bindingCanRun.bind(null, props.snapshot, installations));
    if (assigned && enabled) continue;
    if (!assigned) {
      // One press makes the agent active. Its area and tools can be changed
      // on its own page.
      const formKey = activateFormKey(definition.agentDefinitionId);
      return (
        <>
          <div className="agent-attention">
            <CircleAlert size={20} aria-hidden="true" />
            <div>
              <h2>{messages.isNotActiveYet(definition.displayName)}</h2>
              <p>{messages.activateToWork}</p>
            </div>
            <button
              type="button"
              className="agent-attention-action"
              disabled={props.mutation.kind === "submitting"}
              onClick={activateAgent.bind(null, props, definition)}
            >
              {agent.activate(definition.displayName)}
            </button>
          </div>
          <MutationFeedback mutation={props.mutation} formKey={formKey} />
        </>
      );
    }
    return (
      <div className="agent-attention">
        <CircleAlert size={20} aria-hidden="true" />
        <div>
          <h2>{messages.chooseWhenRuns(definition.displayName)}</h2>
          <p>{messages.runManuallyNow}</p>
        </div>
        <button
          type="button"
          className="agent-attention-action"
          onClick={showView.bind(null, props.setView, {
            kind: "agent",
            agentDefinitionId: definition.agentDefinitionId,
          })}
        >
          {messages.chooseTriggers}
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }
  return null;
}

function activateFormKey(agentDefinitionId: string): string {
  return `activate:${agentDefinitionId}`;
}

function activateAgent(
  props: Pick<AgentsPageProps, "run" | "snapshot">,
  definition: AgentDefinition,
): void {
  void props.run(
    activateFormKey(definition.agentDefinitionId),
    agentMessages().isActive(definition.displayName),
    props.snapshot,
    activateAgentSteps(() => definition),
    null,
  );
}

function AgentActivity(props: {
  readonly cases: readonly AgentOperationsSnapshot["activeCases"][number][];
  readonly title: keyof ConsoleMessages["work"];
  /** The Activity tab. Each row opens its Case there. */
  readonly activityHref?: string;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <section className="agent-work" aria-labelledby="agent-activity-title">
      <h2 id="agent-activity-title">{messages.work[props.title]}</h2>
      {props.cases.length === 0 ? (
        <p className="agent-work-empty">{messages.noAgentWork}</p>
      ) : (
        <div className="agent-work-list">
          {props.cases.map(
            renderAgentCase.bind(null, messages, props.activityHref),
          )}
        </div>
      )}
    </section>
  );
}

function renderAgentCase(
  messages: ConsoleMessages,
  activityHref: string | undefined,
  agentCase: AgentOperationsSnapshot["activeCases"][number],
): React.ReactNode {
  const content = (
    <>
      <span className="agent-work-copy">
        <span className="agent-work-title">
          {agentCase.purpose.replace(/<@[A-Z0-9]+>/g, "").trim() ||
            messages.agentRequest}
        </span>
        <span className="agent-work-result">
          {caseResultLabel(messages, agentCase)}
        </span>
      </span>
      <StatusChip status={caseStatus(messages, agentCase.lifecycle)} />
    </>
  );
  if (activityHref === undefined) {
    return (
      <div className="agent-work-row" key={agentCase.caseId}>
        {content}
      </div>
    );
  }
  return (
    <AgentCaseLink
      key={agentCase.caseId}
      href={agentCaseHref(activityHref, agentCase.caseId)}
    >
      {content}
    </AgentCaseLink>
  );
}

function AgentCaseLink(props: {
  readonly href: string;
  readonly children: React.ReactNode;
}): React.ReactNode {
  // With the chat open, a row changes the page beside the chat.
  const link = pageLink(useLocation(), props.href);
  return (
    <Link className="agent-work-row" to={link.to} state={link.state}>
      {props.children}
      <ArrowRight className="agent-work-open" size={16} aria-hidden="true" />
    </Link>
  );
}

/** The Case in the Activity tab, where its Timeline shows the work. */
export function agentCaseHref(activityHref: string, caseId: string): string {
  const query = activityHref.indexOf("?");
  const path = query === -1 ? activityHref : activityHref.slice(0, query);
  const search = query === -1 ? "" : activityHref.slice(query);
  return `${path}${brainAddressSearch(brainAddress("activity", { caseId }), search)}`;
}

function caseStatus(
  messages: ConsoleMessages,
  lifecycle: AgentOperationsSnapshot["activeCases"][number]["lifecycle"],
): StatusChipStatus {
  switch (lifecycle) {
    case "open":
      return { kind: "neutral", label: messages.caseOpen };
    case "waiting":
      return {
        kind: "warning",
        label: COMMON_MESSAGES[portalLanguage()].workState.waiting,
      };
    default:
      return assertNever(lifecycle, "Unhandled agent console view");
  }
}

function caseResultLabel(
  messages: ConsoleMessages,
  agentCase: AgentOperationsSnapshot["activeCases"][number],
): string {
  if (agentCase.outputs.pending > 0)
    return messages.resultsAwaiting(agentCase.outputs.pending);
  if (agentCase.outputs.settled > 0)
    return messages.resultsDelivered(agentCase.outputs.settled);
  return messages.noResultsYet;
}

function NewAgentModal(
  props: AgentsPageProps & {
    readonly templateId: string | null;
    readonly setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>;
  },
): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const common = COMMON_MESSAGES[language];
  const template = starterTemplateById(props.templateId, language);
  const busy = props.mutation.kind === "submitting";
  const close = showDraft.bind(null, props.setDraft, NO_DRAFT);
  return (
    <AgentModal
      title={messages.createAgent}
      description={messages.createAgentDescription}
      close={close}
      footer={
        <>
          <MutationFeedback
            mutation={props.mutation}
            formKey={NEW_AGENT_FORM_KEY}
          />
          <button
            type="button"
            className="modal-secondary-button"
            onClick={close}
          >
            {common.cancel}
          </button>
          <button
            type="submit"
            form={NEW_AGENT_FORM_KEY}
            className="modal-primary-button"
            disabled={busy}
          >
            {messages.createAgent}
          </button>
        </>
      }
    >
      <div
        className="template-chip-row"
        role="group"
        aria-label={messages.startFromTemplate}
      >
        <span>{messages.startFrom}</span>
        {agentStarterTemplates(language).map(
          renderTemplateChip.bind(null, props),
        )}
        <button
          type="button"
          className={
            template === null ? "console-tab console-tab-active" : "console-tab"
          }
          onClick={showDraft.bind(null, props.setDraft, {
            kind: "agent",
            templateId: null,
          })}
        >
          {messages.blank}
        </button>
      </div>
      <NewAgentForm
        key={template?.templateId ?? "blank"}
        template={template}
        busy={busy}
        snapshot={props.snapshot}
        run={props.run}
        mutation={props.mutation}
        onCreated={close}
      />
    </AgentModal>
  );
}

function renderTemplateChip(
  props: {
    readonly templateId: string | null;
    readonly setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>;
  },
  template: AgentStarterTemplate,
): React.ReactNode {
  return (
    <button
      type="button"
      key={template.templateId}
      className={
        props.templateId === template.templateId
          ? "console-tab console-tab-active"
          : "console-tab"
      }
      onClick={showDraft.bind(null, props.setDraft, {
        kind: "agent",
        templateId: template.templateId,
      })}
    >
      {template.name}
    </button>
  );
}

const NEW_SKILL_FORM_KEY = "skill-create";
const SENSITIVITY_VALUES = ["ordinary", "sensitive"] as const;

function sensitivityLabel(messages: ConsoleMessages, value: string): string {
  return messages.sensitivity[value] ?? humanizeIdentifier(value);
}


function NewSkillModal(
  props: AgentsPageProps & {
    readonly setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>;
  },
): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const sensitivities = SENSITIVITY_VALUES.map((value) => ({
    value,
    label: sensitivityLabel(messages, value),
  }));
  const busy = props.mutation.kind === "submitting";
  const close = showDraft.bind(null, props.setDraft, NO_DRAFT);
  return (
    <AgentModal
      title={messages.createSkill}
      description={null}
      close={close}
      footer={
        <>
          <MutationFeedback
            mutation={props.mutation}
            formKey={NEW_SKILL_FORM_KEY}
          />
          <button
            type="button"
            className="modal-secondary-button"
            onClick={close}
          >
            {COMMON_MESSAGES[language].cancel}
          </button>
          <button
            type="submit"
            form={NEW_SKILL_FORM_KEY}
            className="modal-primary-button"
            disabled={busy}
          >
            {messages.createSkill}
          </button>
        </>
      }
    >
      <form
        id={NEW_SKILL_FORM_KEY}
        className="stacked-form"
        onSubmit={submitNewSkill.bind(null, props.submit, close)}
      >
        <div className="form-grid">
          <label>
            <span>{messages.title}</span>
            <input name="title" required minLength={2} />
          </label>
          <label>
            <span>{messages.sensitivityLabel}</span>
            <Select.Root
              name="sensitivity"
              items={sensitivities}
              defaultValue="ordinary"
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{sensitivities.map(renderChoiceItem)}</Select.Popup>
            </Select.Root>
          </label>
        </div>
        <label>
          <span>{AGENT_MESSAGES[language].instructions}</span>
          <textarea name="markdownBody" required minLength={1} rows={8} />
        </label>
      </form>
    </AgentModal>
  );
}

function submitNewSkill(
  submit: AgentOperationSubmitter,
  close: () => void,
  event: React.FormEvent<HTMLFormElement>,
): void {
  void submit(NEW_SKILL_FORM_KEY, "create_skill", event).then(
    closeWhenCreated.bind(null, close),
  );
}

/** Closes a drawer once its create succeeded. */
export function closeWhenCreated(close: () => void, created: boolean): void {
  if (created) close();
}

const NEW_AGENT_FORM_KEY = "new-agent";

function NewAgentForm(props: {
  readonly template: AgentStarterTemplate | null;
  readonly busy: boolean;
  readonly snapshot: AgentOperationsSnapshot;
  readonly run: AgentOperationRunner;
  readonly mutation: AgentOperationMutationState;
  readonly onCreated: () => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  return (
    <form
      id={NEW_AGENT_FORM_KEY}
      className="stacked-form"
      onSubmit={submitNewAgent.bind(null, props)}
    >
      <div className="form-grid">
        <label>
          <span>{messages.name}</span>
          <input
            name="displayName"
            required
            minLength={2}
            defaultValue={props.template?.agent.displayName ?? ""}
          />
        </label>
        <label>
          <span>{messages.role}</span>
          <input
            name="role"
            required
            minLength={2}
            defaultValue={props.template?.agent.role ?? ""}
          />
        </label>
      </div>
      <label>
        <span>{messages.purpose}</span>
        <input
          name="purpose"
          required
          minLength={2}
          defaultValue={props.template?.agent.purpose ?? ""}
        />
      </label>
      <label>
        <span>{agent.instructions}</span>
        <textarea
          name="instructions"
          required
          rows={9}
          defaultValue={props.template?.agent.instructions ?? ""}
        />
      </label>
      <CapabilityChoices
        name="requestedCapabilities"
        capabilities={agentCapabilities()}
        selected={props.template?.requestedCapabilities ?? []}
        disabled={props.busy}
      />
      {props.template?.skill === undefined ||
      props.template.skill === null ? null : (
        <fieldset className="agent-starter-skill">
          <legend>{messages.starterSkill}</legend>
          <label className="agent-starter-skill-toggle">
            <input
              type="checkbox"
              name="includeSkill"
              defaultChecked
              disabled={props.busy}
            />
            <span>{messages.alsoCreateSkill}</span>
          </label>
          <label>
            <span>{messages.skillTitle}</span>
            <input
              name="skillTitle"
              defaultValue={props.template.skill.title}
            />
          </label>
          <label>
            <span>{messages.skillInstructions}</span>
            <textarea
              name="skillBody"
              rows={6}
              defaultValue={props.template.skill.markdownBody}
            />
          </label>
        </fieldset>
      )}
    </form>
  );
}

function submitNewAgent(
  props: {
    readonly snapshot: AgentOperationsSnapshot;
    readonly run: AgentOperationRunner;
    readonly onCreated: () => void;
  },
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const displayName = readFormText(values, "displayName");
  const role = readFormText(values, "role");
  const purpose = readFormText(values, "purpose");
  const instructions = readFormText(values, "instructions");
  if (
    displayName === null ||
    role === null ||
    purpose === null ||
    instructions === null
  )
    return;
  const requestedCapabilities = readFormList(values, "requestedCapabilities");
  const skillTitle = readFormText(values, "skillTitle");
  const skillBody = readFormText(values, "skillBody");
  const includeSkill =
    values.get("includeSkill") === "on" &&
    skillTitle !== null &&
    skillBody !== null;
  const steps: AgentOperationStep[] = [];
  if (includeSkill) {
    steps.push({
      kind: "create_skill",
      build: () => ({
        kind: "create_skill",
        title: skillTitle,
        sensitivity: "ordinary",
        markdownBody: skillBody,
      }),
    });
  }
  steps.push({
    kind: "create_agent_definition",
    build: (current, initial) => ({
      kind: "create_agent_definition",
      displayName,
      role,
      purpose,
      instructions,
      requestedCapabilities,
      skillRefs: includeSkill ? newSkillRefs(current, initial) : [],
    }),
  });
  // A new agent is active at once, with the tools the person chose for it.
  steps.push(...activateAgentSteps(newDefinition));
  void props
    .run(
      NEW_AGENT_FORM_KEY,
      currentMessages().agentCreated,
      props.snapshot,
      steps,
      event.currentTarget,
    )
    .then(navigateWhenCreated.bind(null, props.onCreated));
}

function navigateWhenCreated(onCreated: () => void, created: boolean): void {
  if (created) onCreated();
}

/** The agent that the run created: the one the first snapshot did not have. */
function newDefinition(
  current: AgentOperationsSnapshot,
  initial: AgentOperationsSnapshot,
): AgentDefinition | null {
  const known = new Set(
    initial.definitions.map((definition) => definition.agentDefinitionId),
  );
  return (
    current.definitions.find(
      (definition) => !known.has(definition.agentDefinitionId),
    ) ?? null
  );
}

function newSkillRefs(
  current: AgentOperationsSnapshot,
  initial: AgentOperationsSnapshot,
): readonly AgentSkillRef[] {
  const known = new Set(initial.skills.map((skill) => skill.skillId));
  return current.skills
    .filter((skill) => !known.has(skill.skillId))
    .map((skill) => ({
      skillId: skill.skillId,
      revision: skill.currentRevision.revision,
    }));
}

/**
 * The skills that agents follow. The Knowledge page shows it as its Skills
 * view, so it has no page heading of its own.
 */
export function SkillsLibraryPage(props: AgentsPageProps): React.ReactNode {
  const [draft, setDraft] = React.useState<ConsoleDraft>(NO_DRAFT);
  return (
    <>
      <SkillsLibraryView {...props} setDraft={setDraft} />
      {renderConsoleDraft(draft, setDraft, props)}
    </>
  );
}

function SkillsLibraryView(
  props: AgentsPageProps & {
    readonly setDraft: React.Dispatch<React.SetStateAction<ConsoleDraft>>;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  const busy = props.mutation.kind === "submitting";
  // The skill whose editor is open in the drawer.
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const editing = props.canConfigure
    ? (props.snapshot.skills.find((skill) => skill.skillId === editingId) ??
      null)
    : null;
  const closeEditor = (): void => setEditingId(null);
  return (
    <div className="agent-console">
      {/* The Skills tab names the view: the heading is for a screen reader. */}
      <h2 className="visually-hidden">{messages.skills}</h2>
      <div className="agent-library-heading">
        {props.canConfigure ? (
          <Button
            onClick={showDraft.bind(null, props.setDraft, { kind: "skill" })}
          >
            <PlusIcon />
            {messages.createSkill}
          </Button>
        ) : null}
      </div>
      {props.snapshot.skills.length === 0 ? (
        <EmptyState
          title={messages.noSkillsYet}
          description={messages.skillsDescription}
        />
      ) : (
        <ul className="agent-rows">
          {props.snapshot.skills.map(
            renderSkill.bind(null, props, messages, editing, setEditingId),
          )}
        </ul>
      )}
      <SideDrawer
        open={editing !== null}
        title={editing === null ? "" : messages.editSkill(editing.title)}
        close={closeEditor}
        footer={
          editing === null ? undefined : (
            <Button
              variant="primary"
              type="submit"
              form={skillFormId(editing)}
              disabled={busy}
            >
              {messages.publishSkillUpdate}
            </Button>
          )
        }
      >
        {editing === null ? null : (
          <div className="side-drawer-body">
            <DocumentEditor
              key={editing.skillId}
              formKey={skillFormKey(editing)}
              formId={skillFormId(editing)}
              operation="publish_skill_revision"
              hidden={[
                { name: "skillId", value: editing.skillId },
                {
                  name: "expectedRevision",
                  value: String(editing.currentRevision.revision),
                },
              ]}
              fieldName="markdownBody"
              label={agent.instructions}
              submitLabel={messages.publishSkillUpdate}
              currentBody={editing.currentRevision.markdownBody}
              currentRevision={editing.currentRevision.revision}
              rows={14}
              submit={props.submit}
              mutation={props.mutation}
              busy={busy}
              history={{
                target: { kind: "skill", id: editing.skillId },
                load: props.loadRevisions,
              }}
              onPublished={closeEditor}
            />
          </div>
        )}
      </SideDrawer>
    </div>
  );
}

function skillFormKey(skill: Skill): string {
  return `skill:${skill.skillId}`;
}

function skillFormId(skill: Skill): string {
  return `skill-edit-${skill.skillId}`;
}

function renderSkill(
  props: AgentsPageProps,
  messages: ConsoleMessages,
  editing: Skill | null,
  setEditingId: React.Dispatch<React.SetStateAction<string | null>>,
  skill: Skill,
): React.ReactNode {
  const usedBy = props.snapshot.definitions
    .filter((definition) =>
      attachedSkillRefs(definition).some(
        (ref) => ref.skillId === skill.skillId,
      ),
    )
    .map((definition) => definition.displayName);
  return (
    <li className="agent-row" key={skill.skillId}>
      <div className="agent-row-main">
        <h3>
          {skill.title}
          {/* A published skill is the normal state: only another one is marked. */}
          {skill.lifecycle === "published" ? null : (
            <StatusChip status={lifecycleChip(skill.lifecycle)} />
          )}
        </h3>
        <p>
          {sensitivityLabel(messages, skill.sensitivity)}
          {usedBy.length === 0
            ? messages.notAttached
            : messages.usedBy(usedBy.join(", "))}
          {messages.version(skill.currentRevision.revision)}
        </p>
        {props.canConfigure ? null : (
          <TechnicalDetails summary={agentMessages().showContents}>
            <pre className="agent-document-preview">
              {skill.currentRevision.markdownBody}
            </pre>
          </TechnicalDetails>
        )}
      </div>
      {props.canConfigure ? (
        <span className="agent-card-actions">
          <Button onClick={() => setEditingId(skill.skillId)}>
            {agentMessages().edit}
            <span className="visually-hidden"> {skill.title}</span>
          </Button>
          {editing?.skillId === skill.skillId ? null : (
            <MutationFeedback
              mutation={props.mutation}
              formKey={skillFormKey(skill)}
            />
          )}
        </span>
      ) : null}
    </li>
  );
}

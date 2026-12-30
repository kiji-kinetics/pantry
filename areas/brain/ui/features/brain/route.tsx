import {
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import {
  acceptedRevision,
  openCandidate,
  type SurfaceRecord,
} from "@kiji-kinetics/control-api";
import React from "react";

import { useNavigate } from "react-router";

import {
  brainItemsToReview,
  type EvalRunView,
  type EvalView,
  type MemoryCommand,
  type MemoryRevisionView,
  type MemoryView,
} from "@kiji-kinetics/control-api";

import type { AgentDefinition } from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { Skill } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { refreshBrainSummary, useBrainSummary } from "../../brain-summary";
import { Notice } from "@kiji-kinetics/ui/page-components";
import {
  chatRouteState,
  isPrimaryNavigationClick,
} from "@kiji-kinetics/ui/page-address";
import {
  brainAddress,
  useBrainNavigation,
  type BrainAddress,
  type BrainSection,
  type BrainView,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import {
  lastBrainRead,
  memoryErrorMessage,
  NO_AGENT_KNOWLEDGE,
  readAgentKnowledge,
  readEvalRuns,
  readEvals,
  readMemories,
  sendMemoryCommand,
  type BrainTransport,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/api";
import { ContextView, type ContextLinks } from "./context";
import { BrainReadState, EvalsPanel } from "./evals";
import { ActivityPanel } from "./execution";
import {
  KnowledgeView,
  knowledgeRowId,
  MEMORY_DETAIL_TITLE_ID,
  type KnowledgeLinks,
  type MemoryDecisionKind,
  type MemoryDraft,
  type MemoryReviewProps,
  type TeachLink,
} from "./knowledge";
import { LearningView } from "./learning";
import {
  learningFlow,
  learningLog,
  type LearningEvent,
} from "./learning-model";
import { revisionContent } from "./model";
import { BrainOverview } from "./overview";
import { useSeenRecords, type SeenRecords } from "./seen";
import "./styles.css";

const MESSAGES = defineMessages({
  en: {
    savedForReview:
      "Saved for review. It is not in use until someone accepts it.",
    decided: {
      accept: "Accepted. The agent uses this memory where it applies.",
      reject: "Declined. The agent will not use it.",
      revoke: "Revoked. The agent stops using it in new work.",
    } satisfies Record<MemoryDecisionKind, string>,
    loading: "Loading what the agents have learned",
    views: "Knowledge views",
    tabs: {
      overview: "Overview",
      knowledge: "Knowledge",
      skills: "Skills",
      learning: "Learning",
      evals: "Tests",
      context: "Context",
    },
  },
  ja: {
    savedForReview: "確認用に保存しました。誰かが承認するまで使われません。",
    decided: {
      accept:
        "承認しました。エージェントは該当する場面でこのメモリーを使います。",
      reject: "却下しました。エージェントは使いません。",
      revoke: "取り消しました。新しい作業では使われません。",
    },
    loading: "エージェントが学んだことを読み込んでいます",
    views: "ナレッジの表示",
    tabs: {
      overview: "概要",
      knowledge: "ナレッジ",
      skills: "スキル",
      learning: "学習",
      evals: "テスト",
      context: "コンテキスト",
    },
  },
});

type BrainContent =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      memories: readonly MemoryView[];
      evals: readonly EvalView[] | null;
      playbooks: readonly Skill[];
      agents: readonly AgentDefinition[];
      runs: Readonly<Record<string, readonly EvalRunView[]>>;
    }>;

const NO_RUNS: Readonly<Record<string, readonly EvalRunView[]>> = {};

function lastBrainContent(organisationId: string): BrainContent {
  const last = lastBrainRead(organisationId);
  if (last === null) return { kind: "loading" };
  return {
    kind: "ready",
    memories: last.memories,
    evals: last.evals,
    playbooks: NO_AGENT_KNOWLEDGE.playbooks,
    agents: NO_AGENT_KNOWLEDGE.agents,
    runs: NO_RUNS,
  };
}

type MemoryFeedback = Readonly<{
  memoryId: string;
  tone: "success" | "warning";
  message: string;
}>;

type BrainRouteViewProps = MemoryReviewProps &
  Readonly<{
    section: BrainSection;
    content: BrainContent;
    address: BrainAddress;
    href: (address: BrainAddress) => string;
    onOpen: (address: BrainAddress) => void;
    feedback: MemoryFeedback | null;
    toDecide: number | null;
    seen: SeenRecords;
    onSeen: (key: string, changedAt: number | null) => void;
    agentsHref: string | null;
    onOpenAgents: () => void;
    contextLinks: ContextLinks | null;
    onOpenPage: (href: string) => void;
    teach: TeachLink | null;
    skills: React.ReactNode;
    evals: React.ReactNode;
    activity: React.ReactNode;
    onReload: () => void;
  }>;

export function BrainRoute(props: {
  readonly section: BrainSection;
  readonly organisationId: string;
  readonly canManage: boolean;
  readonly transport: BrainTransport;
  readonly agentsHref?: string;
  readonly contextLinks?: ContextLinks;
  readonly chatHref?: string;
  readonly skills: React.ReactNode;
}): React.ReactNode {
  const [content, setContent] = React.useState<BrainContent>({
    kind: "loading",
  });
  const { address, href, open } = useBrainNavigation(props.section);
  const navigate = useNavigate();
  const { seen, markOpened } = useSeenRecords(props.organisationId);
  const agentsHref = props.agentsHref ?? null;
  const chatHref = props.chatHref ?? null;
  const summary = useBrainSummary(props.organisationId);
  const [busyMemoryId, setBusyMemoryId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<MemoryDraft | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = React.useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = React.useState<MemoryFeedback | null>(null);
  const request = React.useRef(0);

  const load = React.useCallback(async (): Promise<void> => {
    const current = (request.current += 1);
    try {
      const [memories, evals, agentKnowledge] = await Promise.all([
        readMemories(props.transport, props.organisationId),
        readEvals(props.transport, props.organisationId).catch(() => null),
        readAgentKnowledge(props.transport, props.organisationId),
      ]);
      const runs: Record<string, readonly EvalRunView[]> = {};
      await Promise.all(
        (evals ?? []).map(async (entry) => {
          runs[entry.evalId] = await readEvalRuns(
            props.transport,
            props.organisationId,
            entry.evalId,
          ).catch(() => []);
        }),
      );
      if (request.current === current)
        setContent({ kind: "ready", memories, evals, ...agentKnowledge, runs });
      void refreshBrainSummary(props.organisationId, props.transport.read);
    } catch (error) {
      if (request.current === current)
        setContent({
          kind: "failed",
          message: memoryErrorMessage(error, portalLanguage()),
        });
    }
  }, [props.organisationId, props.transport]);

  React.useEffect(() => {
    setContent(lastBrainContent(props.organisationId));
    void load();
  }, [load, props.organisationId]);

  const send = React.useCallback(
    async (
      memory: MemoryView,
      command: MemoryCommand | null,
      done: string,
    ): Promise<void> => {
      if (command === null || busyMemoryId !== null) return;
      setBusyMemoryId(memory.memoryId);
      setFeedback(null);
      try {
        await sendMemoryCommand(props.transport, props.organisationId, command);
        setDraft(null);
        setConfirmingRevoke(null);
        setFeedback({
          memoryId: memory.memoryId,
          tone: "success",
          message: done,
        });
      } catch (error) {
        setFeedback({
          memoryId: memory.memoryId,
          tone: "warning",
          message: memoryErrorMessage(error, portalLanguage()),
        });
      }
      await load();
      setBusyMemoryId(null);
    },
    [busyMemoryId, load, props.organisationId, props.transport],
  );

  const edited =
    draft === null || content.kind !== "ready"
      ? undefined
      : content.memories.find((memory) => memory.memoryId === draft.memoryId);
  useSurfacePlace({
    page: "knowledge",
    tab:
      address.view === "activity"
        ? null
        : { open: address.view, show: (tab) => open(brainAddress(tab)) },
    unsaved:
      edited !== undefined &&
      JSON.stringify(draft) !== JSON.stringify(startDraft(edited)),
  });
  useSurfaceRecord(props.section, openBrainRecord(address));

  return (
    <BrainRouteView
      section={props.section}
      content={content}
      address={address}
      href={href}
      onOpen={(next) => {
        setFeedback(null);
        open(next);
      }}
      canManage={props.canManage}
      busyMemoryId={busyMemoryId}
      draft={draft}
      confirmingRevoke={confirmingRevoke}
      feedback={feedback}
      toDecide={summary === null ? null : brainItemsToReview(summary)}
      seen={seen}
      onSeen={markOpened}
      agentsHref={agentsHref}
      onOpenAgents={() => {
        if (agentsHref !== null) void navigate(agentsHref);
      }}
      contextLinks={props.contextLinks ?? null}
      onOpenPage={(page) => void navigate(page)}
      teach={
        chatHref === null
          ? null
          : {
              chatHref,
              onOpenChat: () =>
                void navigate(chatHref, {
                  state: chatRouteState(
                    window.location.pathname,
                    window.location.search,
                  ),
                }),
            }
      }
      skills={props.skills}
      evals={
        <EvalsPanel
          organisationId={props.organisationId}
          canManage={props.canManage}
          transport={props.transport}
          memories={content.kind === "ready" ? content.memories : []}
          links={{
            selectedEvalId: address.evalId,
            evalHref: (evalId) => href(brainAddress("evals", { evalId })),
            onSelectEval: (evalId) => open(brainAddress("evals", { evalId })),
            caseHref: (caseId) => href(brainAddress("activity", { caseId })),
            onOpenCase: (caseId) => open(brainAddress("activity", { caseId })),
            seen,
            onSeen: markOpened,
          }}
          onMemoryChanged={() => void load()}
        />
      }
      activity={
        <ActivityPanel
          organisationId={props.organisationId}
          transport={props.transport}
          caseId={address.caseId}
          nodeId={address.nodeId}
          onOpen={(caseId, nodeId) =>
            open(brainAddress("activity", { caseId, nodeId }))
          }
        />
      }
      onReload={() => void load()}
      onDecide={(memory, decision) =>
        void send(
          memory,
          decisionCommand(memory, decision),
          MESSAGES[portalLanguage()].decided[decision],
        )
      }
      onEdit={(memory) => setDraft(startDraft(memory))}
      onDraftChange={setDraft}
      onDraftCancel={() => setDraft(null)}
      onDraftSubmit={(memory) =>
        void send(
          memory,
          draft === null ? null : editCommand(memory, draft),
          MESSAGES[portalLanguage()].savedForReview,
        )
      }
      onConfirmRevoke={setConfirmingRevoke}
    />
  );
}

function openBrainRecord(address: BrainAddress): SurfaceRecord | null {
  const { memoryId, evalId, caseId } = address;
  if (memoryId !== null)
    return { kind: "memory", id: memoryId, label: memoryId };
  if (evalId !== null) return { kind: "eval", id: evalId, label: evalId };
  return caseId === null ? null : { kind: "case", id: caseId, label: caseId };
}

function commandId(): string {
  return `memory_${crypto.randomUUID()}`;
}

function decisionCommand(
  memory: MemoryView,
  decision: MemoryDecisionKind,
): MemoryCommand | null {
  const target =
    decision === "revoke" ? acceptedRevision(memory) : openCandidate(memory);
  if (target === null) return null;
  return {
    commandId: commandId(),
    expectedRevision: memory.headRevision,
    kind: decision,
    memoryId: memory.memoryId,
    revision: target.revision,
  };
}

function editedRevision(memory: MemoryView): MemoryRevisionView | null {
  return openCandidate(memory) ?? acceptedRevision(memory);
}

function startDraft(memory: MemoryView): MemoryDraft | null {
  const base = editedRevision(memory);
  if (base === null) return null;
  return {
    memoryId: memory.memoryId,
    statement: base.statement,
    timezone: base.validity.timezone,
    effectiveFrom: base.validity.effectiveFrom,
    effectiveUntil: base.validity.effectiveUntil ?? "",
  };
}

function editCommand(
  memory: MemoryView,
  draft: MemoryDraft,
): MemoryCommand | null {
  const base = editedRevision(memory);
  if (base === null) return null;
  const content = revisionContent(base);
  return {
    commandId: commandId(),
    expectedRevision: memory.headRevision,
    kind: "propose",
    memoryId: memory.memoryId,
    submission: "shared_review",
    content: {
      ...content,
      statement: draft.statement.trim(),
      validity: {
        ...content.validity,
        timezone: draft.timezone.trim(),
        effectiveFrom: draft.effectiveFrom,
        effectiveUntil:
          draft.effectiveUntil === "" ? null : draft.effectiveUntil,
      },
    },
  };
}

function BrainRouteView(props: BrainRouteViewProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const focusNext = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    if (focusNext.current === null) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });
  if (
    props.content.kind !== "ready" &&
    (props.address.view === "skills" || props.address.view === "activity")
  ) {
    return (
      <div className="brain-page">
        <KnowledgeTabs {...props} />
        {props.address.view === "skills" ? props.skills : props.activity}
      </div>
    );
  }
  if (props.content.kind === "loading" || props.content.kind === "failed")
    return (
      <BrainReadState
        content={props.content}
        loading={messages.loading}
        onReload={props.onReload}
      />
    );
  const { memories, evals, playbooks, agents, runs } = props.content;
  const { address } = props;
  const log = learningLog(memories, evals ?? [], runs);
  const eventAddress = (event: LearningEvent): BrainAddress =>
    event.target.kind === "memory"
      ? brainAddress("knowledge", { memoryId: event.target.memoryId })
      : brainAddress("evals", { evalId: event.target.evalId });
  const memoryAddress = (memoryId: string | null): BrainAddress =>
    brainAddress("knowledge", { memoryId, state: address.state });
  const links: KnowledgeLinks = {
    memoryHref: (memoryId) => props.href(memoryAddress(memoryId)),
    onSelectMemory: (memoryId) => {
      if (memoryId !== null) focusNext.current = MEMORY_DETAIL_TITLE_ID;
      else if (address.memoryId !== null)
        focusNext.current = knowledgeRowId({
          kind: "memory",
          id: address.memoryId,
        });
      props.onOpen(memoryAddress(memoryId));
    },
    evalHref: (evalId) => props.href(brainAddress("evals", { evalId })),
    onOpenEval: (evalId) => props.onOpen(brainAddress("evals", { evalId })),
    agentsHref: props.agentsHref,
    onOpenAgents: props.onOpenAgents,
    skillsHref: props.href(brainAddress("skills")),
    onOpenSkills: () => props.onOpen(brainAddress("skills")),
  };
  return (
    <div className="brain-page">
      <KnowledgeTabs {...props} />
      {props.feedback === null ? null : (
        <Notice tone={props.feedback.tone} announcement="polite">
          {props.feedback.message}
        </Notice>
      )}
      {address.view === "overview" ? (
        <BrainOverview
          memories={memories}
          evals={evals}
          toDecide={props.toDecide}
          canManage={props.canManage}
          seen={props.seen}
          onSeen={props.onSeen}
          links={links}
          stateHref={(state) =>
            props.href(brainAddress("knowledge", { state }))
          }
          onState={(state) =>
            props.onOpen(brainAddress("knowledge", { state }))
          }
          evalsHref={props.href(brainAddress("evals"))}
          onOpenEvals={() => props.onOpen(brainAddress("evals"))}
        />
      ) : address.view === "learning" ? (
        <LearningView
          flow={learningFlow(memories, evals ?? [], runs)}
          log={log}
          knowledgeHref={(inUse) =>
            props.href(
              brainAddress("knowledge", { state: inUse ? "in_use" : null }),
            )
          }
          onOpenKnowledge={(inUse) =>
            props.onOpen(
              brainAddress("knowledge", { state: inUse ? "in_use" : null }),
            )
          }
          evalsHref={props.href(brainAddress("evals"))}
          onOpenEvals={() => props.onOpen(brainAddress("evals"))}
          eventHref={(event) => props.href(eventAddress(event))}
          onOpenEvent={(event) => {
            if (event.target.kind === "memory")
              focusNext.current = MEMORY_DETAIL_TITLE_ID;
            props.onOpen(eventAddress(event));
          }}
        />
      ) : address.view === "skills" ? (
        props.skills
      ) : address.view === "evals" ? (
        props.evals
      ) : address.view === "activity" ? (
        props.activity
      ) : address.view === "context" ? (
        <ContextView links={props.contextLinks} onOpenPage={props.onOpenPage} />
      ) : (
        <KnowledgeView
          {...props}
          {...links}
          memories={memories}
          evals={evals}
          playbooks={playbooks}
          agents={agents}
          selectedMemoryId={address.memoryId}
          state={address.state}
          stateHref={(state) =>
            props.href(brainAddress("knowledge", { state }))
          }
          onState={(state) =>
            props.onOpen(brainAddress("knowledge", { state }))
          }
          caseHref={(caseId) =>
            props.href(brainAddress("activity", { caseId }))
          }
          onOpenCase={(caseId) => {
            focusNext.current = "brain-activity";
            props.onOpen(brainAddress("activity", { caseId }));
          }}
        />
      )}
    </div>
  );
}

function KnowledgeTabs(props: BrainRouteViewProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.section !== "knowledge") return null;
  const tabs = messages.tabs;
  return (
    <nav className="brain-tabs" aria-label={messages.views}>
      <BrainTab {...props} target="overview" label={tabs.overview} />
      <BrainTab {...props} target="knowledge" label={tabs.knowledge} />
      <BrainTab {...props} target="skills" label={tabs.skills} />
      <BrainTab {...props} target="learning" label={tabs.learning} />
      <BrainTab {...props} target="evals" label={tabs.evals} />
      <BrainTab {...props} target="context" label={tabs.context} />
    </nav>
  );
}

function BrainTab(
  props: BrainRouteViewProps & {
    readonly target: BrainView;
    readonly label: string;
  },
): React.ReactNode {
  const target = brainAddress(props.target);
  return (
    <a
      className="brain-tab"
      href={props.href(target)}
      aria-current={props.address.view === props.target ? "page" : undefined}
      onClick={(event) => {
        if (!isPrimaryNavigationClick(event)) return;
        event.preventDefault();
        props.onOpen(target);
      }}
    >
      {props.label}
    </a>
  );
}

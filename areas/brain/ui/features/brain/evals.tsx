import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import {
  acceptedRevision,
  openCandidate,
  leadRevision,
} from "@kiji-kinetics/control-api";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import {
  evalConfigurationVerdict,
  type EvalCommand,
  type EvalConfiguration,
  type EvalRevisionView,
  type EvalRoute,
  type EvalRunResult,
  type EvalRunView,
  type EvalScenario,
  type EvalTaskResult,
  type EvalView,
  type MemoryView,
} from "@kiji-kinetics/control-api";

import { refreshBrainSummary } from "../../brain-summary";
import { isPrimaryNavigationClick } from "@kiji-kinetics/ui/page-address";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
import {
  EmptyState,
  Notice,
  PageSkeleton,
  RecoverableError,
  StatusChip,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import {
  evalErrorMessage,
  memoryErrorMessage,
  readEvalRuns,
  readEvalSenderChoices,
  readEvals,
  cancelEvalRun,
  sendEvalCommand,
  startEvalRun,
  type EvalRunRequest,
  sendMemoryCommand,
  type BrainTransport,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/api";
import { ScenarioEditor, type SenderChoices } from "./eval-editor";
import {
  scenarioDraft,
  scenariosFromDrafts,
  type ScenarioDraft,
} from "./eval-editor-model";
import {
  arrivalLabel,
  configurationLabel,
  criterionLabel,
  EVAL_ROUTES,
  evalStatuses,
  isRunInProgress,
  outcomeLabel,
  progressLabel,
  routeLabel,
  runStatus,
  taskNote,
  taskStatus,
  verdictSentence,
} from "./evals-model";
import { knowledgeRowId, KnowledgeRows } from "./knowledge";
import { evalRow, rowsForReview, type KnowledgeRow } from "./knowledge-model";

import { RecordClose } from "./record-close";
import type { SeenRecords } from "./seen";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { BRAIN_MESSAGES } from "./brain-messages";

const MESSAGES = defineMessages({
  en: {
    contactsFailed:
      "Pantry could not read the verified contacts of this mailbox. You can change a scenario and keep its sender.",
    savedForReview:
      "Saved for review. Runs keep the reviewed scenarios until someone accepts the change.",
    runStarted: "The run started. Results appear here when it finishes.",
    runCancelled:
      "The run was cancelled. A scenario that had started runs to its end.",
    memoryAccepted:
      "Accepted. The agent now uses the proposed memory where it applies.",
    decided: {
      accept: "Accepted. Runs now use these scenarios and expected results.",
      reject: "Declined. Nothing changed for runs.",
      revoke: "Revoked. This eval is no longer run.",
    } satisfies Record<EvalDecision, string>,
    loading: "Loading evals",
    evals: "Evals",
    evalDetails: "Eval details",
    closeEval: "Close this eval",
    evalUnavailable: "This eval is not available to you.",
    noEvals: "No evals yet",
    noEvalsDetail:
      "When you correct an email reply, the agent may propose an eval with the memory it learned. It appears here for review.",
    triesReplies:
      "Tries the replies of one mailbox agent. No email is drafted or sent.",
    proposedChange: "Proposed change",
    runsKeepReviewed:
      "Runs keep the reviewed scenarios until someone accepts this change.",
    behaviourUnderTest: "Behaviour under test",
    mustStayTheSame: "Must stay the same",
    arrives: "Arrives",
    expected: "Expected",
    theMessage: "The message",
    acceptScenarios: "Accept these scenarios",
    acceptChange: "Accept the change",
    editScenariosFirst: "Edit scenarios first",
    revokeEval: "Revoke this eval",
    editScenarios: "Edit scenarios",
    runsOf: (title: string) => `Runs of ${title}`,
    runs: "Runs",
    loadingRuns: "Loading runs.",
    noRun: "No run yet.",
    noCandidate: "None. Run with the memory in use only.",
    models: "Models to run on",
    compareWith: "Compare with a proposed memory",
    runNote:
      "A run uses the token budget of the mailbox. A model that is not set up shows as “Could not run”. Kiji Pantry never moves a scenario to another model.",
    run: "Run",
    started: (time: string, progress: string | null) =>
      `Started ${time}${progress === null ? "." : `. ${progress}.`}`,
    cancelRun: "Cancel the run",
    openExecution: "Open its execution",
    routeName: (route: string) => `${route}. `,
    cellLabel: (route: string, configuration: string) =>
      `${route}, ${configuration.toLowerCase()}`,
    comparedCaption: "The same request, with and without the proposed memory",
    currentCaption: "The same request, with the memory in use",
    scenario: "Scenario",
    oneObservation:
      "A model can answer the same request differently. One run is one observation, not a proof.",
    acceptMemory: "Accept the proposed memory",
    criteriaMet: (met: number, total: number) => `${met} of ${total}`,
    withCriteria: (status: string, met: string) => `${status} · ${met}`,
    runResult: "Run result",
    taskMeta: (scenario: string, route: string, configuration: string) =>
      `${scenario} · ${route} · ${configuration.toLowerCase()}`,
    whatTheAgentDid: "What the agent did",
    outcome: (outcome: string) => `${outcome}.`,
    met: "Met",
    notMet: "Not met",
  },
  ja: {
    contactsFailed:
      "Pantry はこのメールボックスの確認済みの連絡先を読み込めませんでした。シナリオを変更しても、送信者はそのまま残ります。",
    savedForReview:
      "確認用に保存しました。変更が承認されるまで、実行には確認済みのシナリオを使います。",
    runStarted: "実行を開始しました。終わると、ここに結果が表示されます。",
    runCancelled:
      "実行をキャンセルしました。すでに始まったシナリオは最後まで実行されます。",
    memoryAccepted:
      "承認しました。エージェントは該当する場面で、提案されたメモリーを使います。",
    decided: {
      accept:
        "承認しました。今後の実行では、このシナリオと期待する結果を使います。",
      reject: "却下しました。実行には何も変更はありません。",
      revoke: "取り消しました。このテストは実行されなくなります。",
    },
    loading: "テストを読み込んでいます",
    evals: "テスト",
    evalDetails: "テストの詳細",
    closeEval: "このテストを閉じる",
    evalUnavailable: "このテストは表示できません。",
    noEvals: "テストはまだありません",
    noEvalsDetail:
      "メールの返信を修正すると、エージェントが学んだメモリーとともにテストを提案することがあります。提案はここに表示され、確認を待ちます。",
    triesReplies:
      "1つのメールボックスのエージェントの返信を試します。メールの下書きも送信もしません。",
    proposedChange: "提案された変更",
    runsKeepReviewed:
      "この変更が承認されるまで、実行には確認済みのシナリオを使います。",
    behaviourUnderTest: "テストする動作",
    mustStayTheSame: "変わってはいけない動作",
    arrives: "受信日時",
    expected: "期待する結果",
    theMessage: "メッセージ",
    acceptScenarios: "このシナリオを承認",
    acceptChange: "変更を承認",
    editScenariosFirst: "先にシナリオを編集",
    revokeEval: "このテストを取り消す",
    editScenarios: "シナリオを編集",
    runsOf: (title) => `${title}の実行`,
    runs: "実行",
    loadingRuns: "実行を読み込んでいます。",
    noRun: "まだ実行はありません。",
    noCandidate: "なし。使用中のメモリーだけで実行します。",
    models: "実行するモデル",
    compareWith: "提案中のメモリーと比べる",
    runNote:
      "実行には、メールボックスのトークンの予算を使います。未設定のモデルは「実行できません」と表示されます。Kiji Pantry がシナリオを別のモデルに移すことはありません。",
    run: "実行",
    started: (time, progress) =>
      `開始: ${time}${progress === null ? "" : `。${progress}`}`,
    cancelRun: "実行をキャンセル",
    openExecution: "実行の記録を開く",
    routeName: (route) => `${route}。`,
    cellLabel: (route, configuration) => `${route}、${configuration}`,
    comparedCaption: "同じリクエストを、提案中のメモリーあり・なしで比べた結果",
    currentCaption: "同じリクエストを、使用中のメモリーで実行した結果",
    scenario: "シナリオ",
    oneObservation:
      "モデルは同じリクエストに違う答えを返すことがあります。1回の実行は1つの観察で、証明ではありません。",
    acceptMemory: "提案されたメモリーを承認",
    criteriaMet: (met, total) => `${total}件中${met}件`,
    withCriteria: (status, met) => `${status} · ${met}`,
    runResult: "実行の結果",
    taskMeta: (scenario, route, configuration) =>
      `${scenario} · ${route} · ${configuration}`,
    whatTheAgentDid: "エージェントの動作",
    outcome: (outcome) => `${outcome}。`,
    met: "満たした結果",
    notMet: "満たさなかった結果",
  },
});

type EvalsMessages = (typeof MESSAGES)["en"];

function evalsMessages(): EvalsMessages {
  return MESSAGES[portalLanguage()];
}

type EvalsContent =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; evals: readonly EvalView[] }>;

type EvalRunsContent =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; runs: readonly EvalRunView[] }>;

/** What a person chose for the next run of one Eval. */
type EvalRunChoice = Readonly<{
  routes: readonly EvalRoute[];
  /** The Memory whose proposed version is compared, or "" for none. */
  candidateMemoryId: string;
}>;

type EvalFeedback = Readonly<{
  tone: "success" | "warning";
  message: string;
}>;

type EvalDecision = "accept" | "reject" | "revoke";

/** The scenarios that a person edits, for one Eval. */
type EvalEditing = Readonly<{
  evalId: string;
  drafts: readonly ScenarioDraft[];
  /** The person typed in the form after it opened. */
  changed: boolean;
  /** What a person must correct before the scenarios can be saved. */
  problem: string | null;
}>;

/** Where the Evals view leads, and what the address selects in it. */
type EvalsLinks = Readonly<{
  /** The Eval of the address. It can name one this person cannot read. */
  selectedEvalId: string | null;
  evalHref: (evalId: string | null) => string;
  onSelectEval: (evalId: string | null) => void;
  /** The Activity view of the Case that holds a run. */
  caseHref: (caseId: string) => string;
  onOpenCase: (caseId: string) => void;
  seen: SeenRecords;
  onSeen: (key: string, changedAt: number | null) => void;
}>;

const EVAL_DETAIL_TITLE_ID = "brain-eval-detail-title";

type EvalsPanelViewProps = EvalsLinks &
  Readonly<{
    editing: EvalEditing | null;
    senders: Readonly<Record<string, SenderChoices>>;
    onEdit: (target: EvalView) => void;
    onDraftsChange: (drafts: readonly ScenarioDraft[]) => void;
    onDraftsSave: (target: EvalView) => void;
    onDraftsCancel: () => void;
  }> &
  Readonly<{
    content: EvalsContent;
    runs: Readonly<Record<string, EvalRunsContent>>;
    choices: Readonly<Record<string, EvalRunChoice>>;
    memories: readonly MemoryView[];
    canManage: boolean;
    busy: boolean;
    confirmingRevoke: string | null;
    feedback: EvalFeedback | null;
    onReload: () => void;
    onDecide: (target: EvalView, decision: EvalDecision) => void;
    onConfirmRevoke: (evalId: string | null) => void;
    onChoice: (evalId: string, choice: EvalRunChoice) => void;
    onStart: (target: EvalView) => void;
    onCancel: (target: EvalView, run: EvalRunView) => void;
    onAcceptMemory: (run: EvalRunResult) => void;
  }>;

const DEFAULT_CHOICE: EvalRunChoice = {
  routes: ["pantry_platform"],
  candidateMemoryId: "",
};

const POLL_MS = 4_000;

/**
 * The reviewed checks of agent behaviour, and their runs.
 *
 * An eval is a small set of situations with the behaviour expected in each.
 * A run tries the agent on them with the memory in use and, when chosen,
 * with one proposed memory in place of the one it would replace. The
 * proposed memory is seen inside the run only.
 */
export function EvalsPanel(props: {
  readonly organisationId: string;
  readonly canManage: boolean;
  readonly transport: BrainTransport;
  readonly memories: readonly MemoryView[];
  readonly links: EvalsLinks;
  readonly onMemoryChanged: () => void;
}): React.ReactNode {
  const { organisationId, transport } = props;
  const [editing, setEditing] = React.useState<EvalEditing | null>(null);
  useSurfacePlace({ page: "knowledge", unsaved: editing?.changed === true });
  const [senders, setSenders] = React.useState<Record<string, SenderChoices>>(
    {},
  );
  const [content, setContent] = React.useState<EvalsContent>({
    kind: "loading",
  });
  const [runs, setRuns] = React.useState<Record<string, EvalRunsContent>>({});
  const [choices, setChoices] = React.useState<Record<string, EvalRunChoice>>(
    {},
  );
  const [busy, setBusy] = React.useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = React.useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = React.useState<EvalFeedback | null>(null);
  const request = React.useRef(0);

  const loadRuns = React.useCallback(
    async (evalId: string): Promise<void> => {
      try {
        const read = await readEvalRuns(transport, organisationId, evalId);
        setRuns((earlier) => ({
          ...earlier,
          [evalId]: { kind: "ready", runs: read },
        }));
      } catch (error) {
        setRuns((earlier) => ({
          ...earlier,
          [evalId]: {
            kind: "failed",
            message: evalErrorMessage(error, portalLanguage()),
          },
        }));
      }
    },
    [organisationId, transport],
  );

  const load = React.useCallback(async (): Promise<void> => {
    const current = (request.current += 1);
    try {
      const evals = await readEvals(transport, organisationId);
      if (request.current !== current) return;
      setContent({ kind: "ready", evals });
      // The navigation shows what waits, so it follows each read of the Evals.
      void refreshBrainSummary(organisationId, transport.read);
      await Promise.all(
        evals
          .filter((entry) => acceptedRevision(entry) !== null)
          .map((entry) => loadRuns(entry.evalId)),
      );
    } catch (error) {
      if (request.current === current)
        setContent({
          kind: "failed",
          message: evalErrorMessage(error, portalLanguage()),
        });
    }
  }, [loadRuns, organisationId, transport]);

  React.useEffect(() => {
    setContent({ kind: "loading" });
    setRuns({});
    void load();
  }, [load]);

  // An Eval that a link names is on screen as soon as the Evals are read, and
  // the keyboard goes to its title. When the record closes, the keyboard
  // returns to the row that opened it.
  const shown = content.kind === "ready";
  const { selectedEvalId } = props.links;
  const closed = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    if (!shown) return;
    if (selectedEvalId !== null) {
      document.getElementById(EVAL_DETAIL_TITLE_ID)?.focus();
      closed.current = selectedEvalId;
      return;
    }
    if (closed.current !== null)
      document
        .getElementById(knowledgeRowId({ kind: "evals", id: closed.current }))
        ?.focus();
    closed.current = null;
  }, [selectedEvalId, shown]);

  // The editor closes when another Eval is selected.
  React.useEffect(() => {
    setEditing((current) =>
      current !== null && current.evalId !== selectedEvalId ? null : current,
    );
  }, [selectedEvalId]);

  const loadSenders = React.useCallback(
    async (evalId: string): Promise<void> => {
      setSenders((earlier) => ({ ...earlier, [evalId]: { kind: "loading" } }));
      try {
        const choices = await readEvalSenderChoices(
          transport,
          organisationId,
          evalId,
        );
        setSenders((earlier) => ({
          ...earlier,
          [evalId]: { kind: "ready", choices },
        }));
      } catch {
        setSenders((earlier) => ({
          ...earlier,
          [evalId]: {
            kind: "failed",
            message: evalsMessages().contactsFailed,
          },
        }));
      }
    },
    [organisationId, transport],
  );

  // A run in progress is read again until it settles.
  const inProgress = Object.entries(runs)
    .filter(
      ([, state]) => state.kind === "ready" && state.runs.some(isRunInProgress),
    )
    .map(([evalId]) => evalId)
    .join(",");
  React.useEffect(() => {
    if (inProgress === "") return;
    const timer = window.setInterval(() => {
      for (const evalId of inProgress.split(",")) void loadRuns(evalId);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [inProgress, loadRuns]);

  const act = React.useCallback(
    async (
      work: () => Promise<unknown>,
      done: string,
      after: () => Promise<void>,
      failure: (
        error: unknown,
        language: Language,
      ) => string = evalErrorMessage,
    ): Promise<void> => {
      if (busy) return;
      setBusy(true);
      setFeedback(null);
      try {
        await work();
        setConfirmingRevoke(null);
        setFeedback({ tone: "success", message: done });
      } catch (error) {
        setFeedback({
          tone: "warning",
          message: failure(error, portalLanguage()),
        });
      }
      // The page is read again either way: a refused request usually means
      // someone else changed the record.
      await after();
      setBusy(false);
    },
    [busy],
  );

  return (
    <EvalsPanelView
      {...props.links}
      editing={editing}
      senders={senders}
      onEdit={(target) => {
        const base = openCandidate(target) ?? acceptedRevision(target);
        if (base === null) return;
        setFeedback(null);
        setEditing({
          evalId: target.evalId,
          drafts: base.scenarios.map(scenarioDraft),
          changed: false,
          problem: null,
        });
        void loadSenders(target.evalId);
      }}
      onDraftsChange={(drafts) =>
        setEditing((current) =>
          current === null
            ? null
            : { ...current, drafts, changed: true, problem: null },
        )
      }
      onDraftsCancel={() => setEditing(null)}
      onDraftsSave={(target) => {
        const base = openCandidate(target) ?? acceptedRevision(target);
        if (editing === null || base === null) return;
        const built = scenariosFromDrafts(editing.drafts);
        if (!built.ok) {
          setEditing({ ...editing, problem: built.message });
          return;
        }
        void act(
          async () => {
            await sendEvalCommand(transport, organisationId, {
              commandId: commandId("eval"),
              evalId: target.evalId,
              expectedRevision: target.headRevision,
              kind: "revise",
              content: {
                title: base.title,
                subject: base.subject,
                scenarios: built.scenarios,
                evidence: base.evidence,
                sourceCaseId: base.sourceCaseId,
              },
            });
            setEditing(null);
          },
          evalsMessages().savedForReview,
          load,
        );
      }}
      content={content}
      runs={runs}
      choices={choices}
      memories={props.memories}
      canManage={props.canManage}
      busy={busy}
      confirmingRevoke={confirmingRevoke}
      feedback={feedback}
      onReload={() => void load()}
      onDecide={(target, decision) => {
        const command = decisionCommand(target, decision);
        if (command !== null)
          void act(
            () => sendEvalCommand(transport, organisationId, command),
            evalsMessages().decided[decision],
            load,
          );
      }}
      onConfirmRevoke={setConfirmingRevoke}
      onChoice={(evalId, choice) =>
        setChoices((earlier) => ({ ...earlier, [evalId]: choice }))
      }
      onStart={(target) => {
        const request = runRequest(
          target,
          choices[target.evalId] ?? DEFAULT_CHOICE,
          props.memories,
        );
        if (request !== null)
          void act(
            () => startEvalRun(transport, organisationId, request),
            evalsMessages().runStarted,
            () => loadRuns(target.evalId),
            runErrorMessage,
          );
      }}
      onCancel={(target, run) =>
        void act(
          () =>
            cancelEvalRun(transport, organisationId, target.evalId, run.runId),
          evalsMessages().runCancelled,
          () => loadRuns(target.evalId),
          runErrorMessage,
        )
      }
      onAcceptMemory={(run) => {
        const candidate = candidateOf(run);
        const memory = props.memories.find(
          (entry) => entry.memoryId === candidate?.memoryId,
        );
        if (candidate === null || memory === undefined) return;
        void act(
          () =>
            sendMemoryCommand(transport, organisationId, {
              commandId: commandId("memory"),
              expectedRevision: memory.headRevision,
              kind: "accept",
              memoryId: memory.memoryId,
              revision: candidate.revision,
            }),
          evalsMessages().memoryAccepted,
          async () => props.onMemoryChanged(),
          memoryErrorMessage,
        );
      }}
    />
  );
}

/** A run is an operation: when it refuses, it says why in its own words. */
function runErrorMessage(error: unknown, language: Language): string {
  return (
    operationRefusalWords(error)?.[language] ??
    evalErrorMessage(error, language)
  );
}

function commandId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function decisionCommand(
  target: EvalView,
  decision: EvalDecision,
): EvalCommand | null {
  const revision =
    decision === "revoke" ? acceptedRevision(target) : openCandidate(target);
  if (revision === null) return null;
  return {
    commandId: commandId("eval"),
    evalId: target.evalId,
    expectedRevision: target.headRevision,
    kind: decision,
    revision: revision.revision,
  };
}

function runRequest(
  target: EvalView,
  choice: EvalRunChoice,
  memories: readonly MemoryView[],
): EvalRunRequest | null {
  const accepted = acceptedRevision(target);
  if (accepted === null || choice.routes.length === 0) return null;
  const memory = memories.find(
    (entry) => entry.memoryId === choice.candidateMemoryId,
  );
  const proposed = memory === undefined ? null : openCandidate(memory);
  return {
    evalId: target.evalId,
    revision: accepted.revision,
    routes: choice.routes,
    candidate:
      memory !== undefined && proposed !== null
        ? { memoryId: memory.memoryId, revision: proposed.revision }
        : null,
  };
}

/** The proposed memory version a run tried, or null. */
function candidateOf(
  run: EvalRunView,
): Readonly<{ memoryId: string; revision: number }> | null {
  for (const configuration of run.configurations)
    if (configuration.kind === "candidate") return configuration.memory;
  return null;
}

/**
 * A Brain read that is not ready: its skeleton while it loads, or its failure
 * with a retry. The Knowledge page and the Tests view show the same.
 */
export function BrainReadState(props: {
  readonly content:
    | Readonly<{ kind: "loading" }>
    | Readonly<{ kind: "failed"; message: string }>;
  readonly loading: string;
  readonly onReload: () => void;
}): React.ReactNode {
  const shared = useMessages(BRAIN_MESSAGES);
  if (props.content.kind === "loading")
    return <PageSkeleton label={props.loading} />;
  return (
    <RecoverableError
      message={props.content.message}
      action={
        <button className="secondary" type="button" onClick={props.onReload}>
          {shared.tryAgain}
        </button>
      }
    />
  );
}

/** The panel without its data lifecycle, for previews. */
function EvalsPanelView(props: EvalsPanelViewProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.content.kind === "loading" || props.content.kind === "failed")
    return (
      <BrainReadState
        content={props.content}
        loading={messages.loading}
        onReload={props.onReload}
      />
    );
  const evals = props.content.evals;
  const selected =
    props.selectedEvalId === null
      ? null
      : (evals.find((entry) => entry.evalId === props.selectedEvalId) ?? null);
  const present = (row: KnowledgeRow | null): row is KnowledgeRow =>
    row !== null;
  const rows = rowsForReview(evals.map(evalRow).filter(present));
  return (
    <section className="brain-evals" aria-labelledby="brain-evals">
      <h2 className="visually-hidden" id="brain-evals" tabIndex={-1}>
        {messages.evals}
      </h2>
      {props.feedback === null ? null : (
        <Notice tone={props.feedback.tone} announcement="polite">
          {props.feedback.message}
        </Notice>
      )}
      {props.selectedEvalId !== null ? (
        <section className="brain-record" aria-label={messages.evalDetails}>
          <RecordClose
            href={props.evalHref(null)}
            label={messages.closeEval}
            onClose={() => props.onSelectEval(null)}
          />
          {selected === null ? (
            <p className="brain-muted" id={EVAL_DETAIL_TITLE_ID} tabIndex={-1}>
              {messages.evalUnavailable}
            </p>
          ) : (
            <EvalRecord {...props} target={selected} />
          )}
        </section>
      ) : // The tab names the list, so it has no heading of its own.
      rows.length === 0 ? (
        <EmptyState title={messages.noEvals} detail={messages.noEvalsDetail} />
      ) : (
        <KnowledgeRows
          label={messages.evals}
          rows={rows}
          seen={props.seen}
          showKind={false}
          onSeen={props.onSeen}
          links={{
            // This list holds Evals only.
            memoryHref: () => props.evalHref(null),
            onSelectMemory: () => undefined,
            evalHref: props.evalHref,
            onOpenEval: props.onSelectEval,
            agentsHref: null,
            onOpenAgents: () => undefined,
            skillsHref: props.evalHref(null),
            onOpenSkills: () => undefined,
          }}
        />
      )}
    </section>
  );
}

function EvalRecord(
  props: EvalsPanelViewProps & { readonly target: EvalView },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(BRAIN_MESSAGES);
  const { target } = props;
  const editing =
    props.editing?.evalId === target.evalId ? props.editing : null;
  // When the form closes, the keyboard returns to the title of the record.
  const isEditing = editing !== null;
  const wasEditing = React.useRef(isEditing);
  React.useLayoutEffect(() => {
    if (wasEditing.current && !isEditing)
      document.getElementById(EVAL_DETAIL_TITLE_ID)?.focus();
    wasEditing.current = isEditing;
  }, [isEditing]);
  const lead = leadRevision(target);
  if (lead === null) return null;
  const accepted = acceptedRevision(target);
  const candidate = openCandidate(target);
  return (
    <div className="brain-memory">
      <header className="brain-memory-head">
        <div className="brain-memory-chips">
          {evalStatuses(target).map((status) => (
            <StatusChip key={status.label} status={status} />
          ))}
        </div>
        <h3
          className="brain-memory-statement"
          id={EVAL_DETAIL_TITLE_ID}
          tabIndex={-1}
        >
          {lead.title}
        </h3>
        <p className="brain-muted">{messages.triesReplies}</p>
      </header>
      {editing !== null ? (
        <ScenarioEditor
          drafts={editing.drafts}
          senders={props.senders[target.evalId] ?? { kind: "loading" }}
          busy={props.busy}
          problem={editing.problem}
          onChange={props.onDraftsChange}
          onSave={props.onDraftsSave.bind(null, target)}
          onCancel={props.onDraftsCancel}
        />
      ) : (
        <>
          <ScenarioList revision={lead} />
          {accepted !== null && candidate !== null ? (
            <section className="brain-replacement">
              <h4>{messages.proposedChange}</h4>
              <p className="brain-muted">{messages.runsKeepReviewed}</p>
              <ScenarioList revision={candidate} />
            </section>
          ) : null}
          <EvalActions {...props} />
          {accepted === null ? null : (
            <EvalRuns {...props} revision={accepted} />
          )}
        </>
      )}
      <a
        className="brain-link brain-record-case"
        href={props.caseHref(lead.sourceCaseId)}
        onClick={(event) => {
          if (!isPrimaryNavigationClick(event)) return;
          event.preventDefault();
          props.onOpenCase(lead.sourceCaseId);
        }}
      >
        {shared.openTheCase}
      </a>
    </div>
  );
}

function ScenarioList(props: {
  readonly revision: EvalRevisionView;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <ol className="brain-scenarios">
      {props.revision.scenarios.map((scenario) => (
        <li key={scenario.scenarioId} className="brain-scenario">
          <div className="brain-memory-chips">
            <StatusChip
              status={
                scenario.role === "target"
                  ? { kind: "info", label: messages.behaviourUnderTest }
                  : { kind: "neutral", label: messages.mustStayTheSame }
              }
            />
          </div>
          <p className="brain-scenario-title">{scenario.title}</p>
          <dl className="commerce-facts">
            <div>
              <dt>{messages.arrives}</dt>
              <dd>{arrivalLabel(scenario.message)}</dd>
            </div>
            <div>
              <dt>{messages.expected}</dt>
              <dd>
                <ul className="brain-criteria">
                  {scenario.criteria.map((criterion) => (
                    <li key={criterion.criterionId}>
                      {criterionLabel(criterion)}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
          <p className="brain-scenario-subject">{scenario.message.subject}</p>
          <details className="support-details">
            <summary>{messages.theMessage}</summary>
            <p className="brain-scenario-body">{scenario.message.body}</p>
          </details>
        </li>
      ))}
    </ol>
  );
}

function EvalActions(
  props: EvalsPanelViewProps & { readonly target: EvalView },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(BRAIN_MESSAGES);
  const { target } = props;
  const candidate = openCandidate(target);
  const accepted = acceptedRevision(target);
  if (candidate === null && accepted === null) return null;
  if (!props.canManage)
    return candidate === null ? null : (
      <p role="status" className="brain-muted">
        {shared.waitingForDecision}
      </p>
    );
  if (candidate !== null)
    return (
      <div className="proposal-decision">
        <button
          type="button"
          className="connection-primary-action"
          disabled={props.busy}
          onClick={props.onDecide.bind(null, target, "accept")}
        >
          {accepted === null ? messages.acceptScenarios : messages.acceptChange}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={props.busy}
          onClick={props.onEdit.bind(null, target)}
        >
          {messages.editScenariosFirst}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={props.busy}
          onClick={props.onDecide.bind(null, target, "reject")}
        >
          {shared.decline}
        </button>
      </div>
    );
  return props.confirmingRevoke === target.evalId ? (
    <div className="proposal-decision">
      <button
        type="button"
        className="danger"
        disabled={props.busy}
        onClick={props.onDecide.bind(null, target, "revoke")}
      >
        {messages.revokeEval}
      </button>
      <button
        type="button"
        className="secondary"
        disabled={props.busy}
        onClick={props.onConfirmRevoke.bind(null, null)}
      >
        {shared.keepIt}
      </button>
    </div>
  ) : (
    <div className="proposal-decision">
      <button
        type="button"
        className="secondary"
        disabled={props.busy}
        onClick={props.onEdit.bind(null, target)}
      >
        {messages.editScenarios}
      </button>
      <button
        type="button"
        className="secondary"
        disabled={props.busy}
        onClick={props.onConfirmRevoke.bind(null, target.evalId)}
      >
        {shared.revoke}
      </button>
    </div>
  );
}

function EvalRuns(
  props: EvalsPanelViewProps & {
    readonly target: EvalView;
    readonly revision: EvalRevisionView;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { target } = props;
  const state = props.runs[target.evalId] ?? { kind: "loading" };
  return (
    <section
      className="brain-runs"
      aria-label={messages.runsOf(props.revision.title)}
    >
      <h4>{messages.runs}</h4>
      {props.canManage ? <RunForm {...props} /> : null}
      {state.kind === "loading" ? (
        <p role="status" className="brain-muted">
          {messages.loadingRuns}
        </p>
      ) : state.kind === "failed" ? (
        <Notice tone="warning" announcement="polite">
          {state.message}
        </Notice>
      ) : state.runs.length === 0 ? (
        <p className="brain-muted">{messages.noRun}</p>
      ) : (
        <ol className="brain-run-list">
          {state.runs.map((run) => (
            <li key={run.runId}>
              <RunCard {...props} run={run} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function RunForm(
  props: EvalsPanelViewProps & { readonly target: EvalView },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { target } = props;
  const choice = props.choices[target.evalId] ?? DEFAULT_CHOICE;
  const proposals = props.memories.filter(
    (memory) => openCandidate(memory) !== null,
  );
  const candidates = [
    { value: "", label: messages.noCandidate },
    ...proposals.map((memory) => ({
      value: memory.memoryId,
      label: openCandidate(memory)?.statement.slice(0, 90),
    })),
  ];
  const id = `brain-run-${target.evalId}`;
  return (
    <form
      className="brain-form brain-run-form"
      onSubmit={(event) => {
        event.preventDefault();
        props.onStart(target);
      }}
    >
      <fieldset className="brain-run-routes">
        <legend>{messages.models}</legend>
        {EVAL_ROUTES.map((route) => (
          <label key={route} className="brain-check">
            <input
              type="checkbox"
              checked={choice.routes.includes(route)}
              disabled={
                !choice.routes.includes(route) && choice.routes.length >= 3
              }
              onChange={(event) =>
                props.onChoice(target.evalId, {
                  ...choice,
                  routes: event.target.checked
                    ? [...choice.routes, route]
                    : choice.routes.filter((entry) => entry !== route),
                })
              }
            />
            {routeLabel(route)}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor={`${id}-candidate`}>{messages.compareWith}</label>
        <Select.Root
          items={candidates}
          value={choice.candidateMemoryId}
          onValueChange={(value) => {
            if (value !== null)
              props.onChoice(target.evalId, {
                ...choice,
                candidateMemoryId: value,
              });
          }}
        >
          <Select.Trigger id={`${id}-candidate`}>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {candidates.map((item) => (
              <Select.Item key={item.value} value={item.value}>
                {item.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </div>
      <p className="brain-muted">{messages.runNote}</p>
      <div className="proposal-decision">
        <button
          type="submit"
          className="connection-primary-action"
          disabled={props.busy || choice.routes.length === 0}
        >
          {messages.run}
        </button>
      </div>
    </form>
  );
}

function RunCard(
  props: EvalsPanelViewProps & {
    readonly target: EvalView;
    readonly run: EvalRunView;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { run, target } = props;
  const tried = target.revisions.find(
    (revision) => revision.revision === run.eval.revision,
  );
  return (
    <article className="brain-run">
      <header className="brain-run-head">
        <StatusChip status={runStatus(run)} />
        <span className="brain-muted">
          {messages.started(
            formatAbsoluteTime(run.startedAt),
            isRunInProgress(run) ? progressLabel(run) : null,
          )}
        </span>
      </header>
      {isRunInProgress(run) ? (
        props.canManage ? (
          <div className="proposal-decision">
            <button
              type="button"
              className="secondary"
              disabled={props.busy}
              onClick={props.onCancel.bind(null, target, run)}
            >
              {messages.cancelRun}
            </button>
          </div>
        ) : null
      ) : (
        <RunResult {...props} run={run} scenarios={tried?.scenarios ?? []} />
      )}
      <p>
        <a
          className="brain-link"
          href={props.caseHref(run.caseId)}
          onClick={(event) => {
            if (!isPrimaryNavigationClick(event)) return;
            event.preventDefault();
            props.onOpenCase(run.caseId);
          }}
        >
          {messages.openExecution}
        </a>
      </p>
    </article>
  );
}

function RunResult(
  props: EvalsPanelViewProps & {
    readonly run: EvalRunResult;
    readonly scenarios: readonly EvalScenario[];
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { run } = props;
  const compared = run.configurations.some(
    (configuration) => configuration.kind === "candidate",
  );
  const configurations: readonly EvalConfiguration["kind"][] = compared
    ? ["current", "candidate"]
    : ["current"];
  const candidate = candidateOf(run);
  const memory = props.memories.find(
    (entry) => entry.memoryId === candidate?.memoryId,
  );
  // The proposed version can be accepted from here while it is still the
  // open proposal, and only when it passed on a model that ran.
  const acceptable =
    props.canManage &&
    candidate !== null &&
    memory !== undefined &&
    openCandidate(memory)?.revision === candidate.revision &&
    run.routes.some(
      (route) => evalConfigurationVerdict(run, "candidate", route) === "passed",
    );
  // A row for each scenario of the version that ran, then for any scenario
  // that only the results name.
  const scenarioIds = [
    ...props.scenarios.map((scenario) => scenario.scenarioId),
    ...run.tasks.map((task) => task.scenarioId),
  ].filter((id, index, all) => all.indexOf(id) === index);
  const taskOf = (
    scenarioId: string,
    route: EvalRoute,
    configuration: EvalConfiguration["kind"],
  ): EvalTaskResult | null =>
    run.tasks.find(
      (task) =>
        task.scenarioId === scenarioId &&
        task.route === route &&
        task.configuration === configuration,
    ) ?? null;
  // A model that ran no scenario has one reason. The summary states it one
  // time, and each of its cells keeps the mark only.
  const sharedNote = (route: EvalRoute): string | null => {
    const notes = run.tasks
      .filter((task) => task.route === route)
      .map(taskNote);
    const first = notes[0] ?? null;
    return first !== null && notes.every((note) => note === first)
      ? first
      : null;
  };
  const routeName = (route: EvalRoute): string =>
    run.routes.length > 1 ? messages.routeName(routeLabel(route)) : "";
  // The assessed task whose result the drawer shows, or null.
  const [shown, setShown] = React.useState<EvalTaskResult | null>(null);
  return (
    <>
      <ul className="brain-run-summary">
        {run.routes.flatMap((route) => {
          const note = sharedNote(route);
          return note !== null
            ? [
                <li key={route}>
                  {routeName(route)}
                  {note}
                </li>,
              ]
            : configurations.map((configuration) => (
                <li key={`${route}:${configuration}`}>
                  {routeName(route)}
                  {verdictSentence(run, configuration, route)}
                </li>
              ));
        })}
      </ul>
      <table className="brain-run-table">
        <caption>
          {compared ? messages.comparedCaption : messages.currentCaption}
        </caption>
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              {messages.scenario}
            </th>
            {run.routes.map((route) => (
              <th key={route} scope="colgroup" colSpan={configurations.length}>
                {routeLabel(route)}
              </th>
            ))}
          </tr>
          <tr>
            {run.routes.flatMap((route) =>
              configurations.map((configuration) => (
                <th key={`${route}:${configuration}`} scope="col">
                  {configurationLabel(configuration)}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {scenarioIds.map((scenarioId) => (
            <tr key={scenarioId}>
              <th scope="row">
                {props.scenarios.find(
                  (scenario) => scenario.scenarioId === scenarioId,
                )?.title ?? scenarioId}
              </th>
              {run.routes.flatMap((route, group) =>
                configurations.map((configuration, index) => (
                  <td
                    key={`${route}:${configuration}`}
                    className={
                      group > 0 && index === 0 ? "brain-run-group" : undefined
                    }
                    data-label={messages.cellLabel(
                      routeLabel(route),
                      configurationLabel(configuration),
                    )}
                  >
                    <TaskCell
                      task={taskOf(scenarioId, route, configuration)}
                      showNote={sharedNote(route) === null}
                      onOpen={setShown}
                    />
                  </td>
                )),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="brain-muted">{messages.oneObservation}</p>
      <TaskDrawer {...props} task={shown} close={setShown.bind(null, null)} />
      {acceptable ? (
        <div className="proposal-decision">
          <button
            type="button"
            className="connection-primary-action"
            disabled={props.busy}
            onClick={props.onAcceptMemory.bind(null, run)}
          >
            {messages.acceptMemory}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** The chip of an assessed task, with how many expected results it met. */
function assessedStatus(task: EvalTaskResult): StatusChipStatus {
  const words = evalsMessages();
  const status = taskStatus(task);
  const criteria = task.outcome.criteria ?? [];
  const met = words.criteriaMet(
    criteria.filter((result) => result.met).length,
    criteria.length,
  );
  return { ...status, label: words.withCriteria(status.label, met) };
}

function TaskCell(props: {
  readonly task: EvalTaskResult | null;
  /** False when the summary of the run states the note for the whole model. */
  readonly showNote: boolean;
  readonly onOpen: (task: EvalTaskResult) => void;
}): React.ReactNode {
  const { task } = props;
  const note = props.showNote ? taskNote(task) : null;
  const status = taskStatus(task);
  return (
    <div className="brain-task">
      {task !== null && task.outcome.kind === "assessed" ? (
        <button
          type="button"
          className="brain-task-open"
          aria-haspopup="dialog"
          onClick={props.onOpen.bind(null, task)}
        >
          <StatusChip status={assessedStatus(task)} />
        </button>
      ) : (
        <StatusChip status={status} />
      )}
      {note === null ? null : <p className="brain-muted">{note}</p>}
    </div>
  );
}

/** What the agent did in one assessed task, beside the table. */
function TaskDrawer(
  props: EvalsPanelViewProps & {
    readonly run: EvalRunResult;
    readonly scenarios: readonly EvalScenario[];
    readonly task: EvalTaskResult | null;
    readonly close: () => void;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { task } = props;
  const assessed =
    task !== null && task.outcome.kind === "assessed" ? task : null;
  const scenario =
    assessed === null
      ? undefined
      : props.scenarios.find(
          (entry) => entry.scenarioId === assessed.scenarioId,
        );
  const criteria = (met: boolean) =>
    (assessed?.outcome.criteria ?? [])
      .filter((result) => result.met === met)
      .map((result) => {
        const criterion = scenario?.criteria.find(
          (entry) => entry.criterionId === result.criterionId,
        );
        return (
          <li key={result.criterionId}>
            {criterion === undefined
              ? result.criterionId
              : criterionLabel(criterion)}
          </li>
        );
      });
  const met = criteria(true);
  const notMet = criteria(false);
  return (
    <SideDrawer
      open={assessed !== null}
      title={messages.runResult}
      close={props.close}
    >
      {assessed === null || assessed.outcome.kind !== "assessed" ? null : (
        <div className="side-drawer-body brain-task-result">
          <p className="brain-muted">
            {messages.taskMeta(
              scenario?.title ?? assessed.scenarioId,
              routeLabel(assessed.route),
              configurationLabel(assessed.configuration),
            )}
          </p>
          <StatusChip status={assessedStatus(assessed)} />
          <h3>{messages.whatTheAgentDid}</h3>
          <p>
            {messages.outcome(
              outcomeLabel(assessed.outcome.observation.outcome),
            )}
          </p>
          {assessed.outcome.observation.reply === null ? null : (
            <p className="brain-scenario-body">
              {assessed.outcome.observation.reply}
            </p>
          )}
          {met.length === 0 ? null : (
            <>
              <h3>{messages.met}</h3>
              <ul className="brain-criteria">{met}</ul>
            </>
          )}
          {notMet.length === 0 ? null : (
            <>
              <h3>{messages.notMet}</h3>
              <ul className="brain-criteria">{notMet}</ul>
            </>
          )}
          <p>
            <a
              className="brain-link"
              href={props.caseHref(props.run.caseId)}
              onClick={(event) => {
                if (!isPrimaryNavigationClick(event)) return;
                event.preventDefault();
                props.close();
                props.onOpenCase(props.run.caseId);
              }}
            >
              {messages.openExecution}
            </a>
          </p>
        </div>
      )}
    </SideDrawer>
  );
}

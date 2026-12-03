import type { ClaudeConnectionState } from "./claude-connection";
import type {
  FirstOperationalTask,
  OnboardingActivation,
} from "@kiji-kinetics/contracts";
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { Link } from "react-router";
import { toast } from "sonner";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  isActiveIntegrationAccount,
  isSlackAccount,
  mutationBlocked,
} from "./settings-support";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { AI_ACCOUNT_MESSAGES, aiSourceLabel } from "./ai-account";
import type { CommerceSystem, SetupFormDefaults } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { IntegrationAccount, OrganisationCodexConnection, OrganisationInferenceSelection, ReadinessAssessment } from "@kiji-kinetics/control-api/portal/settings";
import {
  accountMatchesWorkspace,
  renderActivationProjection,
  renderApprovalAuthenticationReports,
} from "./slack";

const MESSAGES = defineMessages({
  en: {
    readyToStart: "Ready to start",
    readyDetail:
      "Owner, connected services, and Slack updates all check out. Activate this workspace to start operating.",
    recheckingReadiness: "Rechecking readiness…",
    activateWorkspace: "Activate workspace",
    setUpWorkspace: "Set up your workspace",
    setUpDetail:
      "Kiji Pantry checks that an owner is assigned, connected services work, and a Slack channel is ready for team updates.",
    stepsDone: (done: number, total: number) => `${done} of ${total} done`,
    ownerCompletes: "An owner or admin completes these steps.",
    done: "Done",
    /** The steps of the setup, in their order. */
    steps: {
      inference: {
        title: "Choose your AI account",
        detail: "Your Claude or ChatGPT plan, an API key, or Kiji AI.",
        action: "Choose AI account",
      },
      commerce: {
        title: "Choose your commerce system",
        detail: "Products, stock, and orders come from here.",
        action: "Choose commerce system",
      },
      slack: {
        title: "Connect Slack",
        detail:
          "Kiji Pantry sends approval requests and team updates through Slack.",
        action: "Connect Slack",
      },
      channel: {
        title: "Choose a Slack channel",
        detail: "Where updates and approval requests go.",
        action: "Choose a channel",
      },
      updates: {
        title: "Save your Slack update settings",
        detail: "Confirms what Kiji Pantry posts, and where.",
        action: "Save settings",
      },
    },
    /** Why a step waits for an earlier one. */
    waits: { needsSlack: "Needs Slack", needsChannel: "Needs a channel" },
    checksEverything: "Kiji Pantry checks everything",
    checkingNow: "Checking now…",
    runsOnItsOwn: "Runs on its own once the steps above are done.",
    automatic: "Automatic",
    unknownBlocker:
      "A readiness check reported a problem Kiji Pantry cannot name. It usually clears on the next recheck — contact support if it persists.",
    openWorkspaceSettings: "Open workspace settings",
    /**
     * The readiness codes that the steps do not claim. A code with no entry
     * never reaches the page: it is logged and toasted instead, so the
     * checklist only shows sentences it can stand behind.
     */
    blockers: {
      owner_missing: "Assign an active workspace owner.",
      communication_connection_missing: "Connect Slack.",
      communication_destination_missing: "Choose a Slack channel.",
      commerce_system_missing: "Choose Kiji Checkout or Shopify.",
      credential_unresolved: "Reconnect the affected service.",
      webhook_unhealthy:
        "Reconnect the affected service so updates can resume.",
      policy_snapshot_missing: "Save your Slack update settings.",
      cue_snapshot_missing: "Save your Slack update settings.",
      readiness_not_evaluated:
        "Kiji Pantry has not finished checking this workspace yet.",
      environment_conflict:
        "A connected service is a test account while this workspace runs live, or the reverse. Disconnect it, then reconnect with the matching account.",
      placement_missing:
        "Kiji Pantry needs to repair this workspace before it can start. Contact support if this persists.",
    },
  },
  ja: {
    readyToStart: "開始の準備ができました",
    readyDetail:
      "オーナー、接続したサービス、Slack の通知はすべて確認できました。このワークスペースを有効にして運用を始めてください。",
    recheckingReadiness: "準備状況を再確認しています…",
    activateWorkspace: "ワークスペースを有効にする",
    setUpWorkspace: "ワークスペースを設定する",
    setUpDetail:
      "Kiji Pantry は、オーナーが決まっていること、接続したサービスが動くこと、チームへの通知用の Slack チャンネルがあることを確認します。",
    stepsDone: (done, total) => `${total}件中${done}件完了`,
    ownerCompletes: "これらの手順は、オーナーまたは管理者が行います。",
    done: "完了",
    steps: {
      inference: {
        title: "AIアカウントを選ぶ",
        detail: "Claude か ChatGPT のプラン、APIキー、または Kiji AI です。",
        action: "AIアカウントを選ぶ",
      },
      commerce: {
        title: "販売システムを選ぶ",
        detail: "商品、在庫、注文はここから取り込みます。",
        action: "販売システムを選ぶ",
      },
      slack: {
        title: "Slack を接続",
        detail: "Kiji Pantry は Slack で承認の依頼とチームへの通知を送ります。",
        action: "Slack を接続",
      },
      channel: {
        title: "Slack チャンネルを選ぶ",
        detail: "通知と承認の依頼の送り先です。",
        action: "チャンネルを選ぶ",
      },
      updates: {
        title: "Slack の通知設定を保存",
        detail: "Kiji Pantry が何をどこに投稿するかを確定します。",
        action: "設定を保存",
      },
    },
    waits: { needsSlack: "Slack が必要", needsChannel: "チャンネルが必要" },
    checksEverything: "Kiji Pantry がすべてを確認",
    checkingNow: "確認しています…",
    runsOnItsOwn: "上の手順が終わると、自動で実行します。",
    automatic: "自動",
    unknownBlocker:
      "準備状況の確認で、Kiji Pantry が特定できない問題が見つかりました。通常は次の再確認で解消します。続く場合はサポートにお問い合わせください。",
    openWorkspaceSettings: "ワークスペース設定を開く",
    blockers: {
      owner_missing: "有効なワークスペースのオーナーを決めてください。",
      communication_connection_missing: "Slack を接続してください。",
      communication_destination_missing: "Slack チャンネルを選んでください。",
      commerce_system_missing: "Kiji Checkout か Shopify を選んでください。",
      credential_unresolved: "問題のあるサービスを再接続してください。",
      webhook_unhealthy:
        "更新を再開するには、問題のあるサービスを再接続してください。",
      policy_snapshot_missing: "Slack の通知設定を保存してください。",
      cue_snapshot_missing: "Slack の通知設定を保存してください。",
      readiness_not_evaluated:
        "Kiji Pantry はこのワークスペースの確認をまだ終えていません。",
      environment_conflict:
        "このワークスペースは本番で動いていますが、接続したサービスがテスト用のアカウントです（またはその逆です）。接続を解除してから、合うアカウントで再接続してください。",
      placement_missing:
        "開始する前に、Kiji Pantry がこのワークスペースを修復する必要があります。続く場合はサポートにお問い合わせください。",
    },
  },
});

type ActivationMessages = (typeof MESSAGES)["en"];
type BlockerCode = keyof ActivationMessages["blockers"];

export function ActivationBand(props: {
  readonly onActivate: () => Promise<void>;
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly organisationIsActive: boolean;
  readonly readiness: ReadinessAssessment | null;
  readonly activation: OnboardingActivation;
  readonly firstTask: FirstOperationalTask | null;
  readonly supportReference: string | null;
  readonly mutations: MutationLedger;
  readonly live: SetupLiveState;
  readonly canManage: boolean;
  readonly onOpenIntegration: (integrationId: string) => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.organisationIsActive) return null;
  const readiness = props.readiness;
  const evaluating = mutationBlocked(props.mutations, { kind: "readiness" });
  if (readiness?.kind === "ready") {
    /* "Ready to start" is earned: it only headlines the state where readiness
       actually passed, never a list of reasons it hasn't. */
    return (
      <section
        className="portal-band activation-band"
        aria-labelledby="activation-title"
      >
        <div className="setup-ready" role="status">
          <span className="setup-ready-mark" aria-hidden="true">
            ✓
          </span>
          <div>
            <h2 id="activation-title">{messages.readyToStart}</h2>
            <p>{messages.readyDetail}</p>
          </div>
        </div>
        {evaluating ? (
          <p className="readiness-evaluating" role="status">
            {messages.recheckingReadiness}
          </p>
        ) : null}
        {props.canManage ? (
          <Button
            onClick={props.onActivate}
            disabled={
              mutationBlocked(props.mutations, { kind: "activation" }) ||
              props.activation.kind === "running"
            }
          >
            {messages.activateWorkspace}
          </Button>
        ) : null}
        {renderActivationProjection(
          props.activation,
          props.firstTask,
          props.supportReference,
          props.organisationHandle,
          props.workspaceHandle,
        )}
        {renderApprovalAuthenticationReports(readiness.approvalAuthentication)}
      </section>
    );
  }
  return (
    <section
      className="portal-band activation-band"
      aria-labelledby="activation-title"
    >
      <SetupChecklist
        organisationHandle={props.organisationHandle}
        workspaceHandle={props.workspaceHandle}
        readiness={readiness}
        live={props.live}
        evaluating={evaluating}
        canManage={props.canManage}
        onOpenIntegration={props.onOpenIntegration}
      />
      {renderActivationProjection(
        props.activation,
        props.firstTask,
        props.supportReference,
        props.organisationHandle,
        props.workspaceHandle,
      )}
      {readiness === null
        ? null
        : renderApprovalAuthenticationReports(readiness.approvalAuthentication)}
    </section>
  );
}

/**
 * Readiness blockers arrive as an unordered set of codes and used to be
 * narrated three times on one screen (a text list here, cards on Home, and an
 * empty attention band contradicting both). This checklist is now the single
 * narration: a fixed, dependency-ordered step list where an absent blocker
 * code means the step is done, so finished work stays visibly checked off
 * instead of vanishing from a shrinking list.
 */
type SetupStep = {
  /** The step, and the key of its text in the catalogue. */
  readonly id: keyof ActivationMessages["steps"];
  /** Codes that keep this step open; none of them present means done. */
  readonly codes: readonly string[];
  /**
   * Fact on this very page that proves the step done. The readiness
   * assessment lags behind configuration changes, so a step the page can see
   * is finished (a chosen commerce system, a connected Slack account) never
   * waits for the assessment to catch up: live evidence outranks codes.
   */
  readonly live: keyof SetupLiveFacts | null;
  /**
   * Whether the live fact alone proves the step done. A visible connection
   * does; a mere selection (an inference source whose credential the server
   * still has to verify) only proves the step open when absent; the blocker
   * code keeps the final word on done.
   */
  readonly liveSufficient: boolean;
  /** Tile whose panel completes the step. */
  readonly integrationId: string;
  /** Earlier step that must finish first; open steps behind it wait quietly. */
  readonly waitsFor: {
    readonly step: SetupStep["id"];
    readonly note: keyof ActivationMessages["waits"];
  } | null;
};

type SetupLiveFacts = {
  readonly inferenceChosen: boolean;
  readonly commerceChosen: boolean;
  readonly slackConnected: boolean;
  readonly channelChosen: boolean;
};

type SetupLiveState = SetupLiveFacts & {
  readonly inferenceLabel: string | null;
  readonly commerceLabel: string | null;
  readonly slackLabel: string | null;
};

const SETUP_STEPS: readonly SetupStep[] = [
  {
    id: "inference",
    codes: ["runtime_admission_unavailable"],
    live: "inferenceChosen",
    /* A selection is not proof the credential resolves server-side, so the
       readiness code keeps the final word on this step being done. */
    liveSufficient: false,
    integrationId: "codex",
    waitsFor: null,
  },
  {
    id: "commerce",
    codes: ["commerce_system_missing"],
    live: "commerceChosen",
    liveSufficient: true,
    integrationId: "commerce",
    waitsFor: null,
  },
  {
    id: "slack",
    codes: ["communication_connection_missing"],
    live: "slackConnected",
    liveSufficient: true,
    integrationId: "slack",
    waitsFor: null,
  },
  {
    id: "channel",
    codes: ["communication_destination_missing"],
    live: "channelChosen",
    liveSufficient: true,
    integrationId: "slack",
    waitsFor: { step: "slack", note: "needsSlack" },
  },
  {
    id: "updates",
    codes: ["policy_snapshot_missing", "cue_snapshot_missing"],
    live: null,
    liveSufficient: false,
    integrationId: "slack",
    waitsFor: { step: "channel", note: "needsChannel" },
  },
];

/** Codes the guided steps claim; anything else renders as its own issue row. */
const SETUP_STEP_CODES: ReadonlySet<string> = new Set(
  SETUP_STEPS.flatMap(setupStepCodeList),
);

function setupStepCodeList(step: SetupStep): readonly string[] {
  return step.codes;
}

function SetupChecklist(props: {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly readiness: Variant<ReadinessAssessment, "blocked"> | null;
  readonly live: SetupLiveState;
  readonly evaluating: boolean;
  readonly canManage: boolean;
  readonly onOpenIntegration: (integrationId: string) => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const codes =
    props.readiness === null
      ? null
      : new Set(props.readiness.blockers.map(readinessBlockerCode));
  const doneCount = SETUP_STEPS.filter(
    setupStepIsDone.bind(null, codes, props.live),
  ).length;
  const unknownCodes =
    codes === null
      ? ""
      : Array.from(codes)
          .filter(setupCodeIsUnclaimed)
          .filter(setupCodeIsUnknown)
          .join(", ");
  React.useEffect(
    announceUnknownBlockers.bind(null, unknownCodes, messages.unknownBlocker),
    [unknownCodes],
  );
  return (
    <>
      <div className="setup-head">
        <div>
          <h2 id="activation-title">{messages.setUpWorkspace}</h2>
          <p>{messages.setUpDetail}</p>
        </div>
        <p className="setup-progress" role="status">
          {messages.stepsDone(doneCount, SETUP_STEPS.length)}
        </p>
      </div>
      <div className="setup-track" aria-hidden="true">
        <span style={setupTrackFillStyle(doneCount)} />
      </div>
      <ol className="setup-steps">
        {SETUP_STEPS.map(
          renderSetupStep.bind(
            null,
            messages,
            codes,
            props.live,
            props.canManage,
            props.onOpenIntegration,
          ),
        )}
        {renderSetupVerifyRow(messages, props.evaluating || codes === null)}
      </ol>
      {codes === null
        ? null
        : renderSetupIssues(
            messages,
            codes,
            props.organisationHandle,
            props.workspaceHandle,
          )}
      {props.canManage ? null : (
        <p className="setup-manage-note">{messages.ownerCompletes}</p>
      )}
    </>
  );
}

function readinessBlockerCode(blocker: {
  readonly code: string;
  readonly integrationAccountId: string | null;
}): string {
  return blocker.code;
}

function setupTrackFillStyle(doneCount: number): React.CSSProperties {
  return { width: `${(doneCount / SETUP_STEPS.length) * 100}%` };
}

/**
 * Live page facts outrank the readiness assessment in both directions: a step
 * the page can see is finished never renders open because the assessment is
 * stale, and one it can see is unfinished never shows done because an old
 * assessment predates a disconnection. Codes decide only what the page
 * cannot observe directly.
 */
function setupStepIsDone(
  codes: ReadonlySet<string> | null,
  live: SetupLiveState,
  step: SetupStep,
): boolean {
  if (step.live !== null) {
    const observed = live[step.live];
    if (!observed) return false;
    if (step.liveSufficient) return true;
  }
  return codes !== null && step.codes.every(setupCodeAbsent.bind(null, codes));
}

function setupCodeAbsent(codes: ReadonlySet<string>, code: string): boolean {
  return !codes.has(code);
}

type SetupStepState = "done" | "actionable" | "waiting";

function setupStepState(
  codes: ReadonlySet<string> | null,
  live: SetupLiveState,
  step: SetupStep,
): SetupStepState {
  if (setupStepIsDone(codes, live, step)) return "done";
  const dependency =
    step.waitsFor === null
      ? null
      : SETUP_STEPS.find(matchesSetupStep.bind(null, step.waitsFor.step));
  if (
    dependency !== null &&
    dependency !== undefined &&
    !setupStepIsDone(codes, live, dependency)
  )
    return "waiting";
  return "actionable";
}

function matchesSetupStep(id: SetupStep["id"], step: SetupStep): boolean {
  return step.id === id;
}

function renderSetupStep(
  messages: ActivationMessages,
  codes: ReadonlySet<string> | null,
  live: SetupLiveState,
  canManage: boolean,
  onOpenIntegration: (integrationId: string) => void,
  step: SetupStep,
  index: number,
): React.ReactNode {
  const state = setupStepState(codes, live, step);
  const text = messages.steps[step.id];
  return (
    <li key={step.id} className={`setup-step setup-step-${state}`}>
      <span className="setup-step-glyph" aria-hidden="true">
        {state === "done" ? "✓" : index + 1}
      </span>
      <div className="setup-step-main">
        <span className="setup-step-title">{text.title}</span>
        <span className="setup-step-detail">{text.detail}</span>
      </div>
      {renderSetupStepEnd(
        messages,
        state,
        step,
        live,
        canManage,
        onOpenIntegration,
      )}
    </li>
  );
}

/** Done steps name what was chosen when the page knows it. */
function setupStepDoneLabel(
  messages: ActivationMessages,
  live: SetupLiveState,
  step: SetupStep,
): string {
  if (step.id === "inference" && live.inferenceLabel !== null)
    return live.inferenceLabel;
  if (step.id === "commerce" && live.commerceLabel !== null)
    return live.commerceLabel;
  if (step.id === "slack" && live.slackLabel !== null) return live.slackLabel;
  return messages.done;
}

function renderSetupStepEnd(
  messages: ActivationMessages,
  state: SetupStepState,
  step: SetupStep,
  live: SetupLiveState,
  canManage: boolean,
  onOpenIntegration: (integrationId: string) => void,
): React.ReactNode {
  if (state === "done")
    return (
      <span className="setup-step-meta setup-step-meta-done">
        {setupStepDoneLabel(messages, live, step)}
      </span>
    );
  if (state === "waiting")
    return (
      <span className="setup-step-meta">
        {step.waitsFor === null ? null : messages.waits[step.waitsFor.note]}
      </span>
    );
  if (!canManage) return null;
  return (
    <Button
      variant="primary"
      className="setup-step-action"
      onClick={openSetupStepIntegration.bind(
        null,
        onOpenIntegration,
        step.integrationId,
      )}
    >
      {messages.steps[step.id].action}
    </Button>
  );
}

function openSetupStepIntegration(
  onOpenIntegration: (integrationId: string) => void,
  integrationId: string,
): void {
  onOpenIntegration(integrationId);
}

function renderSetupVerifyRow(
  messages: ActivationMessages,
  checking: boolean,
): React.ReactNode {
  return (
    <li className="setup-step setup-step-auto">
      <span className="setup-step-glyph" aria-hidden="true">
        ·
      </span>
      <div className="setup-step-main">
        <span className="setup-step-title">{messages.checksEverything}</span>
        <span className="setup-step-detail">
          {checking ? messages.checkingNow : messages.runsOnItsOwn}
        </span>
      </div>
      <span className="setup-step-meta">{messages.automatic}</span>
    </li>
  );
}

/** Blocker codes outside the guided steps still surface, each exactly once. */
function renderSetupIssues(
  messages: ActivationMessages,
  codes: ReadonlySet<string>,
  organisationHandle: string,
  workspaceHandle: string,
): React.ReactNode {
  const known = Array.from(codes)
    .filter(setupCodeIsUnclaimed)
    .filter(isBlockerCode);
  if (known.length === 0) return null;
  return (
    <ul className="setup-issues" role="status">
      {known.map(
        renderSetupIssue.bind(
          null,
          messages,
          organisationHandle,
          workspaceHandle,
        ),
      )}
    </ul>
  );
}

function setupCodeIsUnclaimed(code: string): boolean {
  return !SETUP_STEP_CODES.has(code);
}

function isBlockerCode(code: string): code is BlockerCode {
  return Object.hasOwn(MESSAGES.en.blockers, code);
}

function setupCodeIsUnknown(code: string): boolean {
  return !isBlockerCode(code);
}

function announceUnknownBlockers(codes: string, message: string): void {
  if (codes.length === 0) return;
  console.warn(`[readiness] Unmapped blocker code(s): ${codes}`);
  toast.warning(message);
}

function renderSetupIssue(
  messages: ActivationMessages,
  organisationHandle: string,
  workspaceHandle: string,
  code: BlockerCode,
): React.ReactNode {
  return (
    <li key={code}>
      {messages.blockers[code]}
      {code === "owner_missing" ? (
        <>
          {" "}
          <Link
            to={workspacePagePath(
              organisationHandle,
              workspaceHandle,
              "settings",
            )}
          >
            {messages.openWorkspaceSettings}
          </Link>
        </>
      ) : null}
    </li>
  );
}

/** The live facts this page can prove without waiting for readiness. */
export function setupLiveState(
  commerceSystem: CommerceSystem | null,
  accounts: readonly IntegrationAccount[],
  setupDefaults: SetupFormDefaults,
  inferenceSelection: OrganisationInferenceSelection,
  codexConnection: OrganisationCodexConnection,
  claudeState: ClaudeConnectionState,
): SetupLiveState {
  const slack = accounts
    .filter(isSlackAccount)
    .filter(isActiveIntegrationAccount);
  const selectedSlack = slack.find(
    accountMatchesWorkspace.bind(null, setupDefaults.workspaceId),
  );
  const inferenceChosen =
    inferenceSelection.kind === "claude_oauth"
      ? claudeState.kind === "ready" &&
        claudeState.view.connection.kind === "connected"
      : inferenceSelection.kind !== "codex_subscription" ||
        codexConnection.kind === "connected";
  return {
    inferenceChosen,
    inferenceLabel: inferenceChosen
      ? aiSourceLabel(
          inferenceSelection.kind,
          AI_ACCOUNT_MESSAGES[portalLanguage()],
        )
      : null,
    commerceChosen: commerceSystem !== null,
    commerceLabel:
      commerceSystem === null
        ? null
        : commerceSystem.kind === "shopify"
          ? "Shopify"
          : "Kiji Checkout",
    slackConnected: slack.length > 0,
    slackLabel: selectedSlack?.displayName ?? slack[0]?.displayName ?? null,
    channelChosen:
      selectedSlack !== undefined && setupDefaults.channelId !== "",
  };
}

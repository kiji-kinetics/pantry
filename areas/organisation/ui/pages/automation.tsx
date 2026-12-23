import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { toast } from "sonner";

import {
  EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  parseAgentOperationsResponse,
  parseAgentRevisionsResponse,
  parseAgentOperationForm as parseOperationForm,
  type ActionLedgerActivity,
  type AgentDocumentRevision,
  type AgentOperationCommand,
  type AgentOperationFormContext,
  type AgentOperationKind,
  type AgentOperationsSnapshot,
  type AgentOperationsTransport,
  type AgentRevisionTarget,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import {
  commerceActionTitle,
  commerceActionStateLabel,
  formatCommerceActionAmount,
} from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { parseTrackingBatchPreviewResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-operations";
import type { CommerceOperationsTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/operations";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  PermissionRequiredPrompt,
  permissionRequiredOf,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import type { ControlErrorKind } from "@kiji-kinetics/control-api/portal/errors";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";
import type { PageContent } from "@kiji-kinetics/control/portal/page-content";
import {
  EmptyState,
  Notice,
  PageSkeleton,
  RecoverableError,
  WorkQueue,
  type WorkItemData,
  type WorkItemState,
} from "@kiji-kinetics/ui/page-components";
import {
  AgentsPage,
  AgentsPageHeading,
  AgentsTabs,
  SkillsLibraryPage,
} from "./agent-console";
import { brainCaseHref } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import { OperationalAreasSection } from "./operational-areas";
import { Button } from "@kiji-kinetics/ui/index";
import { useLocation, useNavigate } from "react-router";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import { OPERATIONS_SECTION_ID } from "@kiji-kinetics/ui/route";
import { AgentSchedulesPanel } from "../features/agent-schedules/route";
import type { BrainTransport } from "@kiji-kinetics/area-brain-contract/ui/features/brain/api";
import {
  runAsync,
  type AgentOperationMutationState,
  type AgentOperationRunner,
  type AgentOperationStep,
  type AgentOperationSubmitter,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import type { TrackingBatchPreview } from "@kiji-kinetics/commerce-control-api";
import type {
  MissingTrackingException,
  TrackingActionTarget,
} from "@kiji-kinetics/control-api";
import type { PermissionRequired } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
export type {
  AgentOperationMutationState,
  AgentOperationRunner,
  AgentOperationSubmitter,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";

type CommerceExceptionsUnavailableReason = Variant<
  AgentOperationsSnapshot["commerceExceptions"],
  "unavailable"
>["reason"];

const MESSAGES = defineMessages({
  en: {
    loadingWork: "Loading automation work",
    refreshingWork: "Refreshing automation work…",
    unavailable: "Automation is unavailable",
    noRecords: "No automation records",
    roleCannotAccess: "Your role cannot access automation configuration.",
    loadFailed: "Automation work could not be loaded.",
    saveForbidden: "Your role can no longer change agent configuration.",
    saveConflict:
      "This changed in another session. The latest version has been loaded.",
    saveFailed: "Agent configuration could not be saved. Try again.",
    saved: {
      create_area: "Area created.",
      publish_responsibility_scope: "Responsibility scope published.",
      create_skill: "Skill created.",
      publish_skill_revision: "Skill updated.",
      create_agent_definition: "Agent created.",
      // Publication records a version; it does not change what a running
      // agent uses, so the receipt must not claim otherwise.
      publish_agent_definition_revision:
        "Version published. Activate it to put it into use.",
      install_agent: "Agent assigned.",
      bind_skill: "Area skill attached.",
      activate_agent_definition_revision:
        "Update activated. New work uses this version.",
      configure_cue_binding: "Signal trigger saved.",
      configure_schedule_binding: "Schedule saved.",
      update_cue_binding: "Trigger updated.",
      update_schedule_binding: "Trigger updated.",
      configure_installation_governance: "Session budget saved.",
      accept_configuration_proposal: "Suggestion accepted and published.",
      dismiss_configuration_proposal: "Suggestion dismissed.",
      dispatch_manual_run: "Run started. It will appear under Activity.",
    } satisfies Record<AgentOperationKind, string>,
    approvalsAndActivity: "Approvals and activity",
    recentActivity: "Recent activity",
    commerceExceptions: "Commerce exceptions",
    noShipmentsNeedAttention: "No shipments need attention.",
    exceptionsUnavailable: {
      commerce_system_unavailable:
        "Connect a commerce system to load actionable exceptions.",
      resolution_unsupported:
        "This commerce system does not support governed tracking attachment yet.",
      entity_plane_unavailable:
        "Commerce exceptions could not be refreshed. Try again.",
    } satisfies Record<CommerceExceptionsUnavailableReason, string>,
    reviewShipments: (count: number) =>
      `Review ${countLabel(count, "shipment")}`,
    checkingShipments: "Checking shipments…",
    tryReviewAgain: "Try review again",
    selectMissingTracking: "Select missing-tracking items",
    chooseShipments:
      "Choose the shipments to fix. Their exact records are frozen when you review.",
    nextStep: "Next step",
    due: "Due",
    fulfillment: "Fulfillment",
    tracking: "Tracking",
    trackingTarget: (order: string, shipment: string) =>
      `Order ${order} · Shipment ${shipment}`,
    previewFailed:
      "The shipments could not be prepared for review. Try review again. Your selection is preserved.",
    readyToFix: (count: number) =>
      `${countLabel(count, "shipment")} ready to fix`,
    checkedAt: (time: string) => `Checked ${time}`,
    reviewFailedShipments: "Review failed shipments",
    fixMoreShipments: "Fix more shipments",
    back: "Back",
    creatingApprovals: "Creating approvals…",
    createApprovals: (count: number) =>
      `Create ${countLabel(count, "approval")}`,
    /** The permission prompt's words for a refused batch of approvals. */
    createApprovalsAction: "Create approvals",
    forTheseShipments: "for these shipments only",
    readyToAttach: (tracking: string) =>
      `Ready to attach tracking ${tracking}.`,
    shipmentChanged:
      "This shipment changed while you were reviewing it, so it was left out.",
    shipmentGone: "Shipment no longer in the inbox",
    approvalsCreated: (count: number) =>
      `${countLabel(count, "approval")} created.`,
    approvalsCreatedWithFailures: (created: number, failed: number) =>
      `${countLabel(created, "approval")} created. ${countLabel(failed, "shipment")} still ${failed === 1 ? "needs" : "need"} attention.`,
    approvals: "Approvals",
    approvalsNeedingDecision: "Approvals needing a decision",
    expiredProposals: "Expired proposals",
    noExpiredProposals: "No expired proposals.",
    refundAmount: "Refund amount:",
    reviewChange: "Review change",
    inspectChange: "Inspect change",
    inspectOutcome: "Inspect outcome",
    engineRecorded: (outcome: string) =>
      `The commerce engine recorded the ${outcome} mutation.`,
    providerResultRecorded: "The provider result is recorded for review.",
    actionSummary: {
      publishListing: "Publish this catalog listing to its sales channel.",
      cancelOrder: "Cancel this customer order.",
      attachTracking:
        "Attach the approved tracking reference and hand this fulfillment to the carrier.",
      other: "Apply this commerce change after approval.",
    },
  },
  ja: {
    loadingWork: "自動化の作業を読み込んでいます",
    refreshingWork: "自動化の作業を更新しています…",
    unavailable: "自動化を表示できません",
    noRecords: "自動化の記録はありません",
    roleCannotAccess: "あなたの役割では、自動化の設定にアクセスできません。",
    loadFailed: "自動化の作業を読み込めませんでした。",
    saveForbidden:
      "あなたの役割では、エージェントの設定を変更できなくなりました。",
    saveConflict:
      "別のセッションで変更されました。最新の内容を読み込みました。",
    saveFailed:
      "エージェントの設定を保存できませんでした。もう一度お試しください。",
    saved: {
      create_area: "エリアを作成しました。",
      publish_responsibility_scope: "担当範囲を公開しました。",
      create_skill: "スキルを作成しました。",
      publish_skill_revision: "スキルを更新しました。",
      create_agent_definition: "エージェントを作成しました。",
      publish_agent_definition_revision:
        "バージョンを公開しました。使うには有効にしてください。",
      install_agent: "エージェントを割り当てました。",
      bind_skill: "エリアのスキルを追加しました。",
      activate_agent_definition_revision:
        "更新を有効にしました。新しい作業からこのバージョンを使います。",
      configure_cue_binding: "シグナルのトリガーを保存しました。",
      configure_schedule_binding: "スケジュールを保存しました。",
      update_cue_binding: "トリガーを更新しました。",
      update_schedule_binding: "トリガーを更新しました。",
      configure_installation_governance: "セッションの予算を保存しました。",
      accept_configuration_proposal: "提案を受け入れて公開しました。",
      dismiss_configuration_proposal: "提案を却下しました。",
      dispatch_manual_run:
        "実行を開始しました。「アクティビティ」に表示されます。",
    },
    approvalsAndActivity: "承認とアクティビティ",
    recentActivity: "最近のアクティビティ",
    commerceExceptions: "販売の例外",
    noShipmentsNeedAttention: "対応が必要な配送はありません。",
    exceptionsUnavailable: {
      commerce_system_unavailable:
        "対応できる例外を読み込むには、販売システムを接続してください。",
      resolution_unsupported:
        "この販売システムは、承認を通した追跡番号の追加にまだ対応していません。",
      entity_plane_unavailable:
        "販売の例外を更新できませんでした。もう一度お試しください。",
    },
    reviewShipments: (count) => `${count}件の配送を確認`,
    checkingShipments: "配送を確認しています…",
    tryReviewAgain: "もう一度確認",
    selectMissingTracking: "追跡番号のない配送を選択",
    chooseShipments:
      "修正する配送を選んでください。確認を始めた時点の記録が固定されます。",
    nextStep: "次の手順",
    due: "期限",
    fulfillment: "出荷",
    tracking: "追跡番号",
    trackingTarget: (order, shipment) => `注文 ${order} · 配送 ${shipment}`,
    previewFailed:
      "配送の確認を準備できませんでした。もう一度確認してください。選んだ配送はそのまま残っています。",
    readyToFix: (count) => `修正できる配送: ${count}件`,
    checkedAt: (time) => `確認日時: ${time}`,
    reviewFailedShipments: "失敗した配送を確認",
    fixMoreShipments: "ほかの配送を修正",
    back: "戻る",
    creatingApprovals: "承認を作成しています…",
    createApprovals: (count) => `承認を${count}件作成`,
    createApprovalsAction: "承認を作成",
    forTheseShipments: "これらの配送だけを対象に",
    readyToAttach: (tracking) => `追跡番号 ${tracking} を追加できます。`,
    shipmentChanged: "確認中にこの配送が変更されたため、対象から外しました。",
    shipmentGone: "この配送は一覧から外れました",
    approvalsCreated: (count) => `承認を${count}件作成しました。`,
    approvalsCreatedWithFailures: (created, failed) =>
      `承認を${created}件作成しました。${failed}件の配送はまだ対応が必要です。`,
    approvals: "承認",
    approvalsNeedingDecision: "判断が必要な承認",
    expiredProposals: "期限切れの提案",
    noExpiredProposals: "期限切れの提案はありません。",
    refundAmount: "返金額:",
    reviewChange: "変更を確認",
    inspectChange: "変更を見る",
    inspectOutcome: "結果を見る",
    engineRecorded: (outcome) =>
      `販売エンジンが ${outcome} の変更を記録しました。`,
    providerResultRecorded: "プロバイダーの結果を、確認用に記録しました。",
    actionSummary: {
      publishListing: "この商品の掲載を販売チャネルに公開します。",
      cancelOrder: "このお客様の注文をキャンセルします。",
      attachTracking:
        "承認済みの追跡番号を追加し、この出荷を配送業者に引き渡します。",
      other: "承認後に、この販売の変更を適用します。",
    },
  },
});

type AutomationMessages = (typeof MESSAGES)["en"];

/** The messages for text that code outside a component writes, such as a read's failure. */
function currentMessages(): AutomationMessages {
  return MESSAGES[portalLanguage()];
}

type AgentOperationsPage =
  | "operations"
  | "agents"
  | "skills"
  /** The operational areas section of Workspace settings. */
  | "areas";

export type AgentOperationsPageContent = PageContent<AgentOperationsSnapshot>;

type RequestRevision = { current: number };
type OperationsContentSetter = React.Dispatch<
  React.SetStateAction<AgentOperationsPageContent>
>;
type OperationMutationSetter = React.Dispatch<
  React.SetStateAction<AgentOperationMutationState>
>;

type AgentOperationsRouteProps = {
  readonly organisationId: string;
  readonly page: AgentOperationsPage;
  readonly canManage: boolean;
  readonly commerceActionBusy: boolean;
  readonly refreshKey: string;
  readonly loadAction: (actionNonce: string) => Promise<void>;
  readonly transport: AgentOperationsTransport;
  readonly commerceOperations: CommerceOperationsTransport;
  /** The Activity tab, which the Agents page links to. */
  readonly activityHref?: string;
  /** The tabs of the Agents page. */
  readonly tabs?: React.ReactNode;
};

export function AgentOperationsRoute(
  props: AgentOperationsRouteProps,
): React.ReactNode {
  const [content, setContent] = React.useState<AgentOperationsPageContent>({
    kind: "loading",
  });
  const [mutation, setMutation] = React.useState<AgentOperationMutationState>({
    kind: "idle",
  });
  const readRevision = React.useRef(0);
  const mutationRevision = React.useRef(0);
  const mutationActive = React.useRef(false);
  React.useEffect(
    beginAgentOperationsLoad.bind(
      null,
      props.organisationId,
      props.transport,
      readRevision,
      mutationRevision,
      mutationActive,
      setContent,
    ),
    [props.organisationId, props.transport, props.refreshKey],
  );
  React.useEffect(
    registerAgentMutationLifetime.bind(
      null,
      mutationRevision,
      mutationActive,
      setMutation,
    ),
    [props.organisationId, props.transport],
  );
  return (
    <AgentOperationsRouteView
      organisationId={props.organisationId}
      page={props.page}
      canManage={props.canManage}
      commerceActionBusy={props.commerceActionBusy}
      refreshKey={props.refreshKey}
      loadAction={props.loadAction}
      transport={props.transport}
      commerceOperations={props.commerceOperations}
      activityHref={props.activityHref}
      tabs={props.tabs}
      content={content}
      mutation={mutation}
      retry={retryAgentOperations.bind(
        null,
        props.organisationId,
        props.transport,
        readRevision,
        mutationRevision,
        mutationActive,
        setContent,
      )}
      submit={submitAgentOperation.bind(
        null,
        props.organisationId,
        props.transport,
        readRevision,
        mutationRevision,
        mutationActive,
        setContent,
        setMutation,
      )}
      run={runAgentOperationSteps.bind(
        null,
        props.organisationId,
        props.transport,
        readRevision,
        mutationRevision,
        mutationActive,
        setContent,
        setMutation,
      )}
      loadRevisions={loadAgentRevisions.bind(
        null,
        props.organisationId,
        props.transport,
      )}
    />
  );
}

/**
 * The Agents page. Its tabs are the agents, the Activity of their work and
 * the runs of their schedules. The address names the tab: "?view=activity"
 * opens Activity and "?view=schedules" opens Schedules.
 */
export function AgentsRoute(
  props: Omit<AgentOperationsRouteProps, "page" | "tabs"> & {
    readonly agentsHref: string;
    readonly activityHref: string;
    readonly schedulesHref: string;
    /** The Activity view. It reads its own records. */
    readonly activity: React.ReactNode;
    /** The reads of the schedule runs and their Cases. */
    readonly runs: BrainTransport;
  },
): React.ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  // With the chat open, the address of the page beside it names the tab.
  const view = new URLSearchParams(pageAddress(location).search).get("view");
  const active =
    view === "activity"
      ? "activity"
      : view === "schedules"
        ? "schedules"
        : "agents";
  useSurfacePlace({
    page: "agents",
    tab: {
      open: active,
      show: (tab) => {
        const link = pageLink(
          location,
          {
            agents: props.agentsHref,
            activity: props.activityHref,
            schedules: props.schedulesHref,
          }[tab],
        );
        void navigate(link.to, { state: link.state });
      },
    },
  });
  const tabs = (
    <AgentsTabs
      active={active}
      agentsHref={props.agentsHref}
      activityHref={props.activityHref}
      schedulesHref={props.schedulesHref}
    />
  );
  if (active === "schedules") {
    return (
      <section className="agents-page" aria-labelledby="portal-page-title">
        <AgentsPageHeading />
        {tabs}
        <AgentSchedulesPanel
          organisationId={props.organisationId}
          operations={props.transport}
          transport={props.runs}
          onOpenCase={(caseId) => {
            const link = pageLink(
              location,
              brainCaseHref(props.activityHref, caseId),
            );
            void navigate(link.to, { state: link.state });
          }}
        />
      </section>
    );
  }
  if (active === "activity") {
    return (
      <section className="agents-page" aria-labelledby="portal-page-title">
        <AgentsPageHeading />
        {tabs}
        {props.activity}
      </section>
    );
  }
  return <AgentOperationsRoute {...props} page="agents" tabs={tabs} />;
}

export function AgentOperationsRouteView(
  props: AgentOperationsRouteProps & {
    readonly content: AgentOperationsPageContent;
    readonly mutation: AgentOperationMutationState;
    readonly retry: () => void;
    readonly submit: AgentOperationSubmitter;
    readonly run: AgentOperationRunner;
    readonly loadRevisions: (
      target: AgentRevisionTarget,
    ) => Promise<readonly AgentDocumentRevision[]>;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  switch (props.content.kind) {
    case "loading":
      return <PageSkeleton label={messages.loadingWork} />;
    case "ready":
      return (
        <>
          {props.content.updating ? (
            <Notice tone="neutral" announcement="polite">
              {messages.refreshingWork}
            </Notice>
          ) : null}
          {props.page === "operations" ? (
            <OperationsPage
              snapshot={props.content.data}
              loadAction={props.loadAction}
              canDecide={props.canManage}
              busy={props.commerceActionBusy}
              organisationId={props.organisationId}
              commerceOperations={props.commerceOperations}
              refresh={props.retry}
            />
          ) : props.page === "areas" ? (
            <OperationalAreasSection
              organisationId={props.organisationId}
              snapshot={props.content.data}
              submit={props.submit}
              mutation={props.mutation}
              canConfigure={props.canManage}
            />
          ) : props.page === "skills" ? (
            <SkillsLibraryPage
              organisationId={props.organisationId}
              snapshot={props.content.data}
              submit={props.submit}
              run={props.run}
              mutation={props.mutation}
              canConfigure={props.canManage}
              loadRevisions={props.loadRevisions}
            />
          ) : (
            <AgentsPage
              organisationId={props.organisationId}
              snapshot={props.content.data}
              submit={props.submit}
              run={props.run}
              mutation={props.mutation}
              canConfigure={props.canManage}
              loadRevisions={props.loadRevisions}
              activityHref={props.activityHref}
              tabs={props.tabs}
            />
          )}
        </>
      );
    case "failed":
      return (
        <RecoverableAutomationError
          problem={props.content.problem}
          retry={props.retry}
        />
      );
    case "unauthorized":
      return (
        <EmptyState
          title={messages.unavailable}
          detail={props.content.reason}
          action={null}
        />
      );
    case "empty":
      return (
        <EmptyState
          title={messages.noRecords}
          detail={props.content.reason}
          action={null}
        />
      );
    default:
      return assertNever(props.content, "Unhandled automation value");
  }
}

function beginAgentOperationsLoad(
  organisationId: string,
  transport: AgentOperationsTransport,
  readRevision: RequestRevision,
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setContent: OperationsContentSetter,
): () => void {
  void loadAgentOperations(
    organisationId,
    transport,
    readRevision,
    mutationRevision,
    mutationActive,
    setContent,
  );
  return invalidateRequest.bind(null, readRevision);
}

function retryAgentOperations(
  organisationId: string,
  transport: AgentOperationsTransport,
  readRevision: RequestRevision,
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setContent: OperationsContentSetter,
): void {
  void loadAgentOperations(
    organisationId,
    transport,
    readRevision,
    mutationRevision,
    mutationActive,
    setContent,
  );
}

async function loadAgentOperations(
  organisationId: string,
  transport: AgentOperationsTransport,
  readRevision: RequestRevision,
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setContent: OperationsContentSetter,
): Promise<void> {
  const revision = ++readRevision.current;
  const operationRevision = mutationRevision.current;
  setContent(refreshingAgentOperationsContent);
  try {
    const snapshot = parseAgentOperationsResponse(
      await transport.read(organisationId),
    );
    if (
      readRevision.current !== revision ||
      mutationRevision.current !== operationRevision ||
      mutationActive.current
    )
      return;
    setContent(readyAgentOperationsContent(snapshot));
  } catch (error) {
    if (
      readRevision.current !== revision ||
      mutationRevision.current !== operationRevision ||
      mutationActive.current
    )
      return;
    setContent(
      agentOperationsFailureContent(controlErrorKind(error), currentMessages()),
    );
  }
}

function loadAgentRevisions(
  organisationId: string,
  transport: AgentOperationsTransport,
  target: AgentRevisionTarget,
): Promise<readonly AgentDocumentRevision[]> {
  return transport
    .readRevisions(organisationId, target)
    .then(parseAgentRevisionsResponse.bind(null, target));
}

async function submitAgentOperation(
  organisationId: string,
  transport: AgentOperationsTransport,
  readRevision: RequestRevision,
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setContent: OperationsContentSetter,
  setMutation: OperationMutationSetter,
  formKey: string,
  operationKind: AgentOperationKind,
  event: React.FormEvent<HTMLFormElement>,
  context?: AgentOperationFormContext,
): Promise<boolean> {
  event.preventDefault();
  const form = event.currentTarget;
  const result = parseOperationForm(operationKind, new FormData(form), context);
  if (!result.ok) {
    setMutation({
      kind: "failed",
      formKey,
      operation: operationKind,
      message: result.message,
      conflict: false,
    });
    return false;
  }
  return runAgentOperationSteps(
    organisationId,
    transport,
    readRevision,
    mutationRevision,
    mutationActive,
    setContent,
    setMutation,
    formKey,
    currentMessages().saved[operationKind],
    EMPTY_AGENT_OPERATIONS_SNAPSHOT,
    [{ kind: operationKind, build: () => result.command }],
    form,
  );
}

async function runAgentOperationSteps(
  organisationId: string,
  transport: AgentOperationsTransport,
  readRevision: RequestRevision,
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setContent: OperationsContentSetter,
  setMutation: OperationMutationSetter,
  formKey: string,
  successMessage: string,
  snapshot: AgentOperationsSnapshot,
  steps: readonly AgentOperationStep[],
  form: HTMLFormElement | null,
): Promise<boolean> {
  const firstStep = steps[0];
  if (firstStep === undefined) return false;
  const revision = ++mutationRevision.current;
  mutationActive.current = true;
  let current = snapshot;
  let activeKind = firstStep.kind;
  setMutation({ kind: "submitting", formKey, operation: activeKind });
  try {
    for (const step of steps) {
      const command = step.build(current, snapshot);
      if (command === null) continue;
      activeKind = step.kind;
      setMutation({ kind: "submitting", formKey, operation: activeKind });
      current = parseAgentOperationsResponse(
        await transport.mutate(
          organisationId,
          command,
          agentOperationIntent(command),
        ),
      );
      if (mutationRevision.current !== revision) return false;
    }
    mutationActive.current = false;
    mutationRevision.current += 1;
    form?.reset();
    setContent(readyAgentOperationsContent(current));
    setMutation({ kind: "succeeded", formKey, message: successMessage });
    return true;
  } catch (error) {
    if (mutationRevision.current !== revision) return false;
    mutationActive.current = false;
    mutationRevision.current += 1;
    const conflict = controlErrorKind(error) === "configuration_conflict";
    setMutation({
      kind: "failed",
      formKey,
      operation: activeKind,
      message: agentOperationFailureMessage(error, currentMessages()),
      conflict,
    });
    if (conflict) {
      void loadAgentOperations(
        organisationId,
        transport,
        readRevision,
        mutationRevision,
        mutationActive,
        setContent,
      );
    }
    return false;
  }
}

function registerAgentMutationLifetime(
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
  setMutation: OperationMutationSetter,
): () => void {
  setMutation({ kind: "idle" });
  return invalidateMutationRequest.bind(null, mutationRevision, mutationActive);
}

function invalidateMutationRequest(
  mutationRevision: RequestRevision,
  mutationActive: { current: boolean },
): void {
  mutationActive.current = false;
  invalidateRequest(mutationRevision);
}

function invalidateRequest(requestRevision: RequestRevision): void {
  requestRevision.current += 1;
}

function refreshingAgentOperationsContent(
  content: AgentOperationsPageContent,
): AgentOperationsPageContent {
  return content.kind === "ready"
    ? { ...content, updating: true }
    : { kind: "loading" };
}

function readyAgentOperationsContent(
  snapshot: AgentOperationsSnapshot,
): Variant<AgentOperationsPageContent, "ready"> {
  return {
    kind: "ready",
    data: snapshot,
    freshness: { kind: "current" },
    updating: false,
  };
}

function agentOperationsFailureContent(
  errorKind: ControlErrorKind | null,
  messages: AutomationMessages,
): Variant<AgentOperationsPageContent, "failed" | "unauthorized"> {
  if (errorKind === "forbidden") {
    return { kind: "unauthorized", reason: messages.roleCannotAccess };
  }
  return {
    kind: "failed",
    problem: messages.loadFailed,
    recovery: { label: COMMON_MESSAGES[portalLanguage()].tryAgain },
  };
}

function RecoverableAutomationError(props: {
  readonly problem: string;
  readonly retry: () => void;
}): React.ReactNode {
  const common = useMessages(COMMON_MESSAGES);
  return (
    <RecoverableError
      message={props.problem}
      action={
        <button type="button" onClick={props.retry}>
          {common.tryAgain}
        </button>
      }
    />
  );
}

function controlErrorKind(error: unknown): ControlErrorKind | null {
  return error instanceof ControlApiError ? error.kind : null;
}

function agentOperationFailureMessage(
  error: unknown,
  messages: AutomationMessages,
): string {
  const kind = controlErrorKind(error);
  if (kind === "forbidden") return messages.saveForbidden;
  if (kind === "configuration_conflict") return messages.saveConflict;
  return messages.saveFailed;
}

function agentOperationIntent(command: AgentOperationCommand): string {
  return `agent-operation:${command.kind}:${JSON.stringify(command)}`;
}

/**
 * A link with the hash of this heading, such as Home's "Review change", moves
 * the heading into view and focus. The section reads its data first, so this
 * also runs when the address with the hash opens the page.
 */
function useHashTarget(id: string): React.RefObject<HTMLHeadingElement | null> {
  const heading = React.useRef<HTMLHeadingElement>(null);
  const location = useLocation();
  React.useEffect(() => {
    if (location.hash !== `#${id}`) return;
    heading.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, [id, location.hash, location.key]);
  return heading;
}

type OperationsPageProps = {
  readonly organisationId: string;
  readonly snapshot: AgentOperationsSnapshot;
  readonly loadAction: (actionNonce: string) => Promise<void>;
  readonly canDecide: boolean;
  readonly busy: boolean;
  readonly commerceOperations: CommerceOperationsTransport;
  readonly refresh: () => void;
};

/**
 * The approvals and the activity below Today. Work shows first: the shipments
 * to fix and the approvals to decide, when there are some. What happened
 * recently is a list of quiet lines. With no work and no activity, the
 * section is not on the page.
 */
function OperationsPage(props: OperationsPageProps): React.ReactNode {
  const heading = useHashTarget(OPERATIONS_SECTION_ID);
  const messages = useMessages(MESSAGES);
  const { commerceExceptions, actionLedger } = props.snapshot;
  const exceptions =
    commerceExceptions.kind !== "unavailable" &&
    commerceExceptions.items.length > 0;
  const approvals = actionLedger.some(actionLedgerNeedsAttention);
  if (!exceptions && actionLedger.length === 0) return null;
  const work = exceptions || approvals;
  return (
    <section
      className={
        work ? "portal-band commerce-panel" : "operations-activity-section"
      }
      aria-labelledby={OPERATIONS_SECTION_ID}
    >
      <div className="section-heading">
        <div>
          <h2 id={OPERATIONS_SECTION_ID} ref={heading} tabIndex={-1}>
            {work ? messages.approvalsAndActivity : messages.recentActivity}
          </h2>
        </div>
      </div>
      {exceptions ? (
        <CommerceExceptionWorkbench
          organisationId={props.organisationId}
          inbox={commerceExceptions}
          transport={props.commerceOperations}
          canResolve={props.canDecide}
          refresh={props.refresh}
        />
      ) : null}
      <OperationsQueue
        actionLedger={actionLedger}
        loadAction={props.loadAction}
        canDecide={props.canDecide}
        busy={props.busy}
      />
    </section>
  );
}

type TrackingResolverState =
  | Readonly<{ kind: "selecting"; selected: readonly string[] }>
  | Readonly<{ kind: "previewing"; selected: readonly string[] }>
  | Readonly<{ kind: "preview"; preview: TrackingBatchPreview }>
  | Readonly<{ kind: "submitting"; preview: TrackingBatchPreview }>
  | Readonly<{
      kind: "complete";
      preview: TrackingBatchPreview;
      proposed: number;
      failed: readonly string[];
      /** The permission that refused the batch; the prompt offers it. */
      permission: PermissionRequired | null;
    }>
  | Readonly<{ kind: "failed"; selected: readonly string[]; message: string }>;

function CommerceExceptionWorkbench(
  props: Readonly<{
    organisationId: string;
    inbox: AgentOperationsSnapshot["commerceExceptions"];
    transport: CommerceOperationsTransport;
    canResolve: boolean;
    refresh: () => void;
  }>,
): React.ReactNode {
  const [state, setState] = React.useState<TrackingResolverState>({
    kind: "selecting",
    selected: [],
  });
  const workbench = React.useRef<HTMLElement>(null);
  const messages = useMessages(MESSAGES);
  React.useEffect(focusTrackingResult.bind(null, workbench, state.kind), [
    state.kind,
  ]);
  if (props.inbox.kind === "unavailable") {
    return (
      <section
        className="commerce-exception-workbench"
        aria-labelledby="commerce-exceptions-title"
      >
        <div className="action-section-heading">
          <h3 id="commerce-exceptions-title">{messages.commerceExceptions}</h3>
        </div>
        <p className="empty-state">
          {messages.exceptionsUnavailable[props.inbox.reason]}
        </p>
      </section>
    );
  }
  return (
    <section
      className="commerce-exception-workbench"
      ref={workbench}
      aria-labelledby="commerce-exceptions-title"
    >
      <div className="action-section-heading">
        <h3 id="commerce-exceptions-title">{messages.commerceExceptions}</h3>
        <span>{props.inbox.items.length}</span>
      </div>
      {props.inbox.items.length === 0 ? (
        <p className="quiet-success">{messages.noShipmentsNeedAttention}</p>
      ) : (
        renderTrackingResolver({
          ...props,
          items: props.inbox.items,
          state,
          setState,
          messages,
        })
      )}
    </section>
  );
}

function renderTrackingResolver(
  props: Readonly<{
    organisationId: string;
    items: readonly MissingTrackingException[];
    transport: CommerceOperationsTransport;
    canResolve: boolean;
    refresh: () => void;
    state: TrackingResolverState;
    setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>;
    messages: AutomationMessages;
  }>,
): React.ReactNode {
  const { messages } = props;
  switch (props.state.kind) {
    case "selecting":
    case "previewing":
    case "failed": {
      const selected = props.state.selected;
      const busy = props.state.kind === "previewing";
      let reviewLabel = messages.reviewShipments(selected.length);
      if (busy) reviewLabel = messages.checkingShipments;
      else if (props.state.kind === "failed")
        reviewLabel = messages.tryReviewAgain;
      return (
        <>
          {props.state.kind === "failed" ? (
            <p className="notice notice-warning" role="alert">
              {props.state.message}
            </p>
          ) : null}
          <fieldset
            className="commerce-exception-selector"
            disabled={!props.canResolve || busy}
          >
            <legend>{messages.selectMissingTracking}</legend>
            <p className="field-hint">{messages.chooseShipments}</p>
            <ul className="commerce-exception-list">
              {props.items.map(
                renderTrackingExceptionChoice.bind(
                  null,
                  messages,
                  selected,
                  props.setState,
                ),
              )}
            </ul>
          </fieldset>
          <div className="commerce-exception-actions">
            <button
              type="button"
              disabled={!props.canResolve || busy || selected.length === 0}
              onClick={beginTrackingBatchPreview.bind(
                null,
                props.organisationId,
                props.transport,
                selected,
                props.setState,
              )}
            >
              {reviewLabel}
            </button>
          </div>
        </>
      );
    }
    case "preview":
    case "submitting":
    case "complete":
      return renderTrackingBatchPreview({ ...props, state: props.state });
    default:
      return assertNever(props.state, "Unhandled automation value");
  }
}

function focusTrackingResult(
  ref: React.RefObject<HTMLElement | null>,
  kind: TrackingResolverState["kind"],
): void {
  let selector: string;
  switch (kind) {
    case "failed":
      selector = '[role="alert"]';
      break;
    case "preview":
      selector = ".commerce-batch-summary";
      break;
    case "complete":
      selector = ".commerce-batch-preview > .notice";
      break;
    default:
      return;
  }
  const result = ref.current?.querySelector<HTMLElement>(selector);
  if (result === null || result === undefined) return;
  result.tabIndex = -1;
  result.focus();
}

function renderTrackingExceptionChoice(
  messages: AutomationMessages,
  selected: readonly string[],
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
  item: MissingTrackingException,
): React.ReactNode {
  const checked = selected.includes(item.exceptionId);
  // The server words the reason and the action (`ORDER_TEXTS`).
  const language = portalLanguage();
  return (
    <li key={item.exceptionId} className="commerce-exception-item">
      <label className="commerce-exception-choice">
        <input
          type="checkbox"
          checked={checked}
          onChange={updateTrackingSelection.bind(
            null,
            item.exceptionId,
            setState,
          )}
        />
        <span>
          <strong>{trackingTargetTitle(messages, item.target)}</strong>
          <span>{ORDER_TEXTS.in(language, item.reason)}</span>
        </span>
      </label>
      <dl className="commerce-exception-facts">
        <div>
          <dt>{messages.nextStep}</dt>
          <dd>{ORDER_TEXTS.in(language, item.recommendedAction.label)}</dd>
        </div>
        <div>
          <dt>{messages.due}</dt>
          <dd>
            <time dateTime={item.dueAt}>
              {formatAbsoluteTime(Date.parse(item.dueAt))}
            </time>
          </dd>
        </div>
        <div>
          <dt>{messages.fulfillment}</dt>
          <dd>
            <code>{item.target.fulfillmentId}</code>
          </dd>
        </div>
        <div>
          <dt>{messages.tracking}</dt>
          <dd>
            <code>{item.target.trackingNumber}</code>
          </dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * Every missing-tracking exception recommends the same action, so the action
 * cannot name the row. The order and shipment can: they are the two things a
 * merchant already recognises, and they differ per row.
 */
function trackingTargetTitle(
  messages: AutomationMessages,
  target: TrackingActionTarget,
): string {
  return messages.trackingTarget(
    withoutIdentifierPrefix(target.orderId, "order"),
    withoutIdentifierPrefix(target.shipmentId, "shipment"),
  );
}

/**
 * Canonical identifiers repeat their own type (`order_1042`), which reads as
 * "Order order_1042" once the noun is already in the title.
 */
function withoutIdentifierPrefix(identifier: string, prefix: string): string {
  return identifier.startsWith(`${prefix}_`)
    ? identifier.slice(prefix.length + 1)
    : identifier;
}

/** An English count: "1 shipment", "2 shipments". */
function countLabel(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function updateTrackingSelection(
  exceptionId: string,
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  setState(
    updateTrackingSelectionState.bind(
      null,
      exceptionId,
      event.currentTarget.checked,
    ),
  );
}

function updateTrackingSelectionState(
  exceptionId: string,
  checked: boolean,
  current: TrackingResolverState,
): TrackingResolverState {
  const selected =
    current.kind === "selecting" ||
    current.kind === "previewing" ||
    current.kind === "failed"
      ? current.selected
      : [];
  const withoutItem = selected.filter(
    isDifferentExceptionId.bind(null, exceptionId),
  );
  return {
    kind: "selecting",
    selected: checked ? [...withoutItem, exceptionId] : withoutItem,
  };
}

function isDifferentExceptionId(
  exceptionId: string,
  candidate: string,
): boolean {
  return candidate !== exceptionId;
}

function beginTrackingBatchPreview(
  organisationId: string,
  transport: CommerceOperationsTransport,
  selected: readonly string[],
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
): void {
  setState({ kind: "previewing", selected });
  void transport
    .previewTrackingBatch(organisationId, selected)
    .then(parseTrackingBatchPreviewResponse)
    .then(setTrackingBatchPreview.bind(null, setState))
    .catch(setTrackingBatchFailure.bind(null, selected, setState));
}

function setTrackingBatchPreview(
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
  preview: TrackingBatchPreview,
): void {
  setState({ kind: "preview", preview });
}

/**
 * A preview failure is a parser or transport fault, and its text names wire
 * fields no merchant can act on. The console keeps the raw fault for a bug
 * report; the page states what failed and the one step that recovers it.
 */
function setTrackingBatchFailure(
  selected: readonly string[],
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
  error: unknown,
): void {
  console.error("[commerce-operations] Tracking batch preview failed", error);
  setState({
    kind: "failed",
    selected,
    message: currentMessages().previewFailed,
  });
}

function renderTrackingBatchPreview(
  props: Readonly<{
    organisationId: string;
    items: readonly MissingTrackingException[];
    transport: CommerceOperationsTransport;
    canResolve: boolean;
    refresh: () => void;
    state: Variant<
      TrackingResolverState,
      "preview" | "submitting" | "complete"
    >;
    setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>;
    messages: AutomationMessages;
  }>,
): React.ReactNode {
  const { messages } = props;
  const valid = props.state.preview.items.filter(isValidTrackingPreviewItem);
  const busy = props.state.kind === "submitting";
  return (
    <div className="commerce-batch-preview">
      <div className="commerce-batch-summary" aria-live="polite">
        <strong>{messages.readyToFix(valid.length)}</strong>
        <span>
          {messages.checkedAt(
            formatAbsoluteTime(Date.parse(props.state.preview.frozenAt)),
          )}
        </span>
      </div>
      <ul className="commerce-exception-list">
        {props.state.preview.items.map(
          renderTrackingPreviewItem.bind(null, messages, props.items),
        )}
      </ul>
      {props.state.kind === "complete" ? (
        <Notice
          tone={props.state.failed.length === 0 ? "success" : "warning"}
          announcement="polite"
        >
          {trackingBatchOutcomeMessage(
            messages,
            props.state.proposed,
            props.state.failed.length,
          )}
        </Notice>
      ) : null}
      {props.state.kind === "complete" && props.state.permission !== null ? (
        <PermissionRequiredPrompt
          organisationId={props.organisationId}
          permission={props.state.permission}
          action={messages.createApprovalsAction}
          grantScope={messages.forTheseShipments}
          language={portalLanguage()}
          onAllowed={submitTrackingBatch.bind(
            null,
            props.organisationId,
            props.transport,
            failedTrackingBatch(props.state),
            props.refresh,
            props.setState,
          )}
          onClose={props.setState.bind(null, {
            ...props.state,
            permission: null,
          })}
        />
      ) : null}
      <div className="commerce-exception-actions">
        {props.state.kind === "complete" ? (
          <button
            type="button"
            onClick={props.setState.bind(null, {
              kind: "selecting",
              selected: props.state.failed,
            })}
          >
            {props.state.failed.length > 0
              ? messages.reviewFailedShipments
              : messages.fixMoreShipments}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={returnToTrackingSelection.bind(
                null,
                props.setState,
                props.state.preview,
              )}
            >
              {messages.back}
            </button>
            <button
              type="button"
              disabled={!props.canResolve || busy || valid.length === 0}
              onClick={submitTrackingBatch.bind(
                null,
                props.organisationId,
                props.transport,
                props.state.preview,
                props.refresh,
                props.setState,
              )}
            >
              {busy
                ? messages.creatingApprovals
                : messages.createApprovals(valid.length)}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function renderTrackingPreviewItem(
  messages: AutomationMessages,
  exceptions: readonly MissingTrackingException[],
  item: TrackingBatchPreview["items"][number],
): React.ReactNode {
  const exception = exceptions.find(
    hasExceptionId.bind(null, item.exceptionId),
  );
  return (
    <li key={item.exceptionId} className="commerce-exception-item">
      <strong>{trackingPreviewTitle(messages, exception, item)}</strong>
      {item.validation.kind === "valid" && item.action !== null ? (
        <span>{messages.readyToAttach(item.action.trackingNumber)}</span>
      ) : (
        <span className="error-text">{messages.shipmentChanged}</span>
      )}
    </li>
  );
}

/**
 * The frozen batch and the inbox can disagree once a shipment closes mid-review,
 * so the row falls back through the action's own target before it resorts to
 * saying the shipment can no longer be named.
 */
function trackingPreviewTitle(
  messages: AutomationMessages,
  exception: MissingTrackingException | undefined,
  item: TrackingBatchPreview["items"][number],
): string {
  if (exception !== undefined)
    return trackingTargetTitle(messages, exception.target);
  if (item.action !== null) return trackingTargetTitle(messages, item.action);
  return messages.shipmentGone;
}

function trackingBatchOutcomeMessage(
  messages: AutomationMessages,
  proposed: number,
  failed: number,
): string {
  return failed === 0
    ? messages.approvalsCreated(proposed)
    : messages.approvalsCreatedWithFailures(proposed, failed);
}

function isValidTrackingPreviewItem(
  item: TrackingBatchPreview["items"][number],
): boolean {
  return item.validation.kind === "valid";
}

function hasExceptionId(
  exceptionId: string,
  candidate: MissingTrackingException,
): boolean {
  return candidate.exceptionId === exceptionId;
}

async function submitTrackingBatch(
  organisationId: string,
  transport: CommerceOperationsTransport,
  preview: TrackingBatchPreview,
  refresh: () => void,
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
): Promise<void> {
  setState({ kind: "submitting", preview });
  let proposed = 0;
  const failed: string[] = [];
  // One missing permission refuses every shipment, so the batch stops at the
  // first such refusal and offers the permission.
  let permission: PermissionRequired | null = null;
  for (const item of preview.items) {
    if (item.validation.kind !== "valid" || item.action === null) continue;
    if (permission !== null) {
      failed.push(item.exceptionId);
      continue;
    }
    try {
      const response = await transport.proposeAction(
        organisationId,
        item.action,
        `tracking-batch:${preview.batchId}:${item.exceptionId}`,
      );
      parseCommerceActionRecordResponse(response);
      proposed += 1;
    } catch (error) {
      permission = permissionRequiredOf(error);
      failed.push(item.exceptionId);
    }
  }
  setState({ kind: "complete", preview, proposed, failed, permission });
  // The outcome stays on the page, where a merchant can read what was left out.
  // The toast only carries the glance, so a partial batch never announces twice.
  if (proposed > 0) toast.success(currentMessages().approvalsCreated(proposed));
  refresh();
}

/** The shipments of a finished batch that were not proposed. */
function failedTrackingBatch(
  state: Variant<TrackingResolverState, "complete">,
): TrackingBatchPreview {
  return {
    ...state.preview,
    items: state.preview.items.filter(isFailedItem.bind(null, state.failed)),
  };
}

function isFailedItem(
  failed: readonly string[],
  item: TrackingBatchPreview["items"][number],
): boolean {
  return failed.includes(item.exceptionId);
}

function returnToTrackingSelection(
  setState: React.Dispatch<React.SetStateAction<TrackingResolverState>>,
  preview: TrackingBatchPreview,
): void {
  setState({
    kind: "selecting",
    selected: preview.items.map(trackingPreviewExceptionId),
  });
}

function trackingPreviewExceptionId(
  item: TrackingBatchPreview["items"][number],
): string {
  return item.exceptionId;
}

function OperationsQueue(props: {
  readonly actionLedger: readonly ActionLedgerActivity[];
  readonly loadAction: (actionNonce: string) => Promise<void>;
  readonly canDecide: boolean;
  readonly busy: boolean;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const attention = props.actionLedger.filter(actionLedgerNeedsAttention);
  const recent = props.actionLedger.filter(actionLedgerIsRecent).slice(0, 6);
  const expired = props.actionLedger.filter(actionLedgerIsExpired);
  return (
    <div className="action-inbox">
      {attention.length === 0 ? null : (
        <section aria-labelledby="operations-approvals-title">
          <div className="action-section-heading">
            <h3 id="operations-approvals-title">{messages.approvals}</h3>
            <span>{attention.length}</span>
          </div>
          <WorkQueue
            label={messages.approvalsNeedingDecision}
            items={attention.map(
              buildActionLedgerItem.bind(
                null,
                messages,
                props.loadAction,
                props.canDecide,
                props.busy,
              ),
            )}
            empty={null}
          />
        </section>
      )}
      {recent.length === 0 ? null : (
        <ul
          className="operations-activity"
          aria-label={messages.recentActivity}
        >
          {recent.map((item) => (
            <li key={item.action.nonce.value}>
              <time dateTime={new Date(item.updatedAt).toISOString()}>
                {formatAbsoluteTime(item.updatedAt)}
              </time>
              <Button
                variant="link"
                disabled={props.busy}
                onClick={runAsync.bind(
                  null,
                  props.loadAction.bind(null, item.action.nonce.value),
                )}
              >
                {commerceActionTitle(item.action.verb, portalLanguage())}
              </Button>
              <span>
                {commerceActionStateLabel(item.state, portalLanguage())}
              </span>
            </li>
          ))}
        </ul>
      )}
      {expired.length === 0 ? null : (
        <details className="past-actions">
          <summary>
            {messages.expiredProposals} <span>{expired.length}</span>
          </summary>
          <WorkQueue
            label={messages.expiredProposals}
            items={expired.map(
              buildActionLedgerItem.bind(
                null,
                messages,
                props.loadAction,
                props.canDecide,
                props.busy,
              ),
            )}
            empty={<p className="empty-state">{messages.noExpiredProposals}</p>}
          />
        </details>
      )}
    </div>
  );
}

function buildActionLedgerItem(
  messages: AutomationMessages,
  loadAction: (actionNonce: string) => Promise<void>,
  canDecide: boolean,
  busy: boolean,
  item: ActionLedgerActivity,
): WorkItemData {
  const requiresReview = actionLedgerNeedsAttention(item);
  return {
    id: item.action.nonce.value,
    title: commerceActionTitle(item.action.verb, portalLanguage()),
    summary: (
      <>
        <span>{commerceActionSummary(messages, item.action.verb)}</span>
        {renderActionLedgerOutcome(messages, item)}
        {item.action.verb === "commerce.order.cancel" ? (
          <p>
            {messages.refundAmount}{" "}
            <strong>
              {formatCommerceActionAmount(item.action.amount, portalLanguage())}
            </strong>
          </p>
        ) : null}
      </>
    ),
    state: actionLedgerItemState(item),
    due: {
      kind: "scheduled",
      label: formatAbsoluteTime(item.updatedAt),
      dateTime: new Date(item.updatedAt).toISOString(),
    },
    facts: [],
    target: { kind: "static" },
    action: {
      kind: "button",
      label:
        requiresReview && canDecide
          ? messages.reviewChange
          : requiresReview
            ? messages.inspectChange
            : messages.inspectOutcome,
      onActivate: runAsync.bind(
        null,
        loadAction.bind(null, item.action.nonce.value),
      ),
      disabled: busy,
    },
  };
}

function actionLedgerItemState(item: ActionLedgerActivity): WorkItemState {
  const label = commerceActionStateLabel(item.state, portalLanguage());
  switch (item.state) {
    case "proposed":
    case "approval_requested":
    case "failed":
    case "indeterminate":
      return { kind: "blocked", label };
    case "signed":
    case "executing":
      return { kind: "in_progress", label };
    case "confirmed":
    case "rejected":
    case "expired":
      return { kind: "complete", label };
    default:
      return assertNever(item.state, "Unhandled automation value");
  }
}

function renderActionLedgerOutcome(
  messages: AutomationMessages,
  item: ActionLedgerActivity,
): React.ReactNode {
  const receipt = item.commerceEffect?.receipt ?? null;
  if (receipt !== null)
    return <p>{messages.engineRecorded(receipt.outcome)}</p>;
  return item.providerResult === null ? null : (
    <p>{messages.providerResultRecorded}</p>
  );
}

function actionLedgerNeedsAttention(item: ActionLedgerActivity): boolean {
  return (
    item.state === "proposed" ||
    item.state === "approval_requested" ||
    item.state === "signed" ||
    item.state === "failed" ||
    item.state === "indeterminate"
  );
}

function actionLedgerIsRecent(item: ActionLedgerActivity): boolean {
  return !actionLedgerNeedsAttention(item) && item.state !== "expired";
}

function actionLedgerIsExpired(item: ActionLedgerActivity): boolean {
  return item.state === "expired";
}

function commerceActionSummary(
  messages: AutomationMessages,
  verb: string,
): string {
  switch (verb) {
    case "commerce.catalog.publish":
      return messages.actionSummary.publishListing;
    case "commerce.order.cancel":
      return messages.actionSummary.cancelOrder;
    case "commerce.fulfillment.attach_tracking":
      return messages.actionSummary.attachTracking;
    default:
      return messages.actionSummary.other;
  }
}

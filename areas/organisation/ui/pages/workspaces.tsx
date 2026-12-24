import {
  ORGANISATION_NAME_MAX,
  ORGANISATION_NAME_MIN,
  readOrganisationName,
  type ControlMembershipAvailability,
} from "@kiji-kinetics/control-api";
import React from "react";
import {
  Archive,
  ImageIcon,
  MoreHorizontal,
  PencilLine,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Link } from "react-router";

import type {
  OnboardingEnvironment,
  OrganisationOnboardingLifecycle,
} from "@kiji-kinetics/contracts";
import {
  ControlApiError,
  controlRefusalCode,
} from "@kiji-kinetics/control/portal/control-client";
import {
  logoPath,
  signInPath,
} from "@kiji-kinetics/control/portal/control-paths";
import {
  ActionMenu,
  IdentityTile,
  KijiArrow,
  type ActionMenuSection,
} from "@kiji-kinetics/ui/index";
import { ArchiveConfirm } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/archive-confirm";
import {
  EmptyState,
  Notice,
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import type { PageContent } from "@kiji-kinetics/control/portal/page-content";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import { AgentModal } from "./agent-modal";
import {
  ExampleShopSection,
  OrganisationsGreeting,
  OrganisationsSection,
  ResumeRow,
} from "./organisations-front";
import { OrganisationLogosDialog } from "./organisation-logos-dialog";
import type {
  AccountSetupListing,
  ExampleShop,
  OrganisationsLoad,
  OrganisationActions,
  OrganisationListItem,
  OrganisationWorkspaceListItem,
  ResumeLink,
  WorkspaceSupportTools,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import { ORGANISATION_LOGO_ACTIONS } from "./organisation-logo-transport";
import { AccountSetup } from "./account-onboarding";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { roleName } from "@kiji-kinetics/control-api/texts/role-names";
import { planName } from "@kiji-kinetics/area-billing-contract/ui/plan-name";
import { ACCOUNT_MESSAGES } from "./account-messages";

const MESSAGES = defineMessages({
  en: {
    loadFailedWith: (detail: string) =>
      `Pantry could not load your organisations: ${detail}`,
    loadFailed: "Pantry could not load your organisations.",
    refreshOrganisations: "Refresh organisations",
    membershipsUnavailable:
      "Your organisations are temporarily unavailable. Refresh the list or sign in again.",
    someUnavailable:
      "Some organisations are unavailable. Refresh the list or sign in again.",
    refreshing: "Refreshing organisations…",
    noOrganisations: "No organisations yet",
    organisationsUnavailable: "Organisations are unavailable",
    loading: "Loading organisations",
    organisations: "Organisations",
    manage: (name: string) => `Manage ${name}`,
    rename: "Rename",
    changeLogo: "Change logo",
    unarchive: "Unarchive",
    archive: "Archive",
    delete: "Delete",
    saving: "Saving…",
    renameOrganisation: "Rename organisation",
    renameDescription:
      "Update the name shown across Kiji Pantry. Workspace URLs stay the same.",
    saveName: "Save name",
    deleteTitle: (name: string) => `Delete ${name}?`,
    cannotBeUndone: "This action cannot be undone.",
    deleting: "Deleting…",
    deleteOrganisation: "Delete organisation",
    deleteWarning:
      "Connected services will be disabled and cleanup will begin immediately.",
    nameLength: (min: number, max: number) =>
      `Enter an organisation name of ${min} to ${max} characters.`,
    renameFailed: "Pantry could not rename this organisation. Try again.",
    deleteFailed: "Pantry could not delete this organisation. Try again.",
    booksArchiveRequired:
      "The books of this shop wait for your answer. Download them, answer, then delete. Nothing was deleted.",
    updateFailed: "Pantry could not update this organisation. Try again.",
    noWorkspaces: "No workspaces yet.",
    workspacesOf: (name: string) => `Workspaces of ${name}`,
    setupNotFinished: "Setup not finished",
    maintenance: "Workspace maintenance",
    maintenanceDetail:
      "Enter a workspace ID to review an older workspace with no owner before archiving it.",
    organisationId: "Organisation ID",
    inspect: "Inspect",
    environment: "Environment",
    environments: {
      development: "Development",
      production: "Production",
    } satisfies Readonly<Record<OnboardingEnvironment, string>>,
    status: "Status",
    setupVersion: "Setup version",
    archiveWorkspace: "Archive workspace",
  },
  ja: {
    loadFailedWith: (detail) =>
      `Pantry は組織を読み込めませんでした: ${detail}`,
    loadFailed: "Pantry は組織を読み込めませんでした。",
    refreshOrganisations: "組織を再読み込み",
    membershipsUnavailable:
      "組織を一時的に表示できません。一覧を再読み込みするか、もう一度ログインしてください。",
    someUnavailable:
      "表示できない組織があります。一覧を再読み込みするか、もう一度ログインしてください。",
    refreshing: "組織を再読み込みしています…",
    noOrganisations: "組織はまだありません",
    organisationsUnavailable: "組織を表示できません",
    loading: "組織を読み込んでいます",
    organisations: "組織",
    manage: (name) => `${name} を管理`,
    rename: "名前を変更",
    changeLogo: "ロゴを変更",
    unarchive: "アーカイブを解除",
    archive: "アーカイブ",
    delete: "削除",
    saving: "保存しています…",
    renameOrganisation: "組織の名前を変更",
    renameDescription:
      "Kiji Pantry 全体に表示される名前を変更します。ワークスペースの URL は変わりません。",
    saveName: "名前を保存",
    deleteTitle: (name) => `${name} を削除しますか？`,
    cannotBeUndone: "この操作は元に戻せません。",
    deleting: "削除しています…",
    deleteOrganisation: "組織を削除",
    deleteWarning:
      "接続したサービスは無効になり、データの削除がすぐに始まります。",
    nameLength: (min, max) =>
      `組織の名前は${min}〜${max}文字で入力してください。`,
    renameFailed:
      "Pantry はこの組織の名前を変更できませんでした。もう一度お試しください。",
    deleteFailed:
      "Pantry はこの組織を削除できませんでした。もう一度お試しください。",
    booksArchiveRequired:
      "この店の帳簿があなたの回答を待っています。ダウンロードして回答してから削除してください。何も削除されていません。",
    updateFailed:
      "Pantry はこの組織を更新できませんでした。もう一度お試しください。",
    noWorkspaces: "ワークスペースはまだありません。",
    workspacesOf: (name) => `${name} のワークスペース`,
    setupNotFinished: "設定が完了していません",
    maintenance: "ワークスペースの保守",
    maintenanceDetail:
      "オーナーのいない古いワークスペースをアーカイブする前に、ワークスペース ID を入力して確認します。",
    organisationId: "組織 ID",
    inspect: "確認",
    environment: "環境",
    environments: { development: "開発", production: "本番" },
    status: "状態",
    setupVersion: "設定のバージョン",
    archiveWorkspace: "ワークスペースをアーカイブ",
  },
});

type OrganisationsMessages = (typeof MESSAGES)["en"];

/** The messages for code outside a component, such as a failed read. */
function currentMessages(): OrganisationsMessages {
  return MESSAGES[portalLanguage()];
}
import "./organisations.css";

export type WorkspaceRouteTarget = {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
};

/**
 * The Portal frame around a page of the account before an Organisation
 * opens: the header with the person and the sign-out. The shell gives it.
 */
export type AccountFrame = React.ComponentType<
  Readonly<{
    identity: Readonly<{
      kind: "ready";
      displayName: string;
      logout: () => Promise<void>;
    }>;
    children: React.ReactNode;
  }>
>;

type OrganisationsRouteProps = {
  readonly Frame: AccountFrame;
  readonly displayName: string;
  readonly membershipAvailability: ControlMembershipAvailability;
  readonly retryMemberships: () => void;
  readonly logout: () => Promise<void>;
  /**
   * Reads the rows of the page. A refresh, after a change on the page such as
   * a new logo, reads the memberships again: the logos come with them.
   */
  readonly loadOrganisations: (
    load: OrganisationsLoad,
  ) => Promise<readonly OrganisationListItem[]>;
  readonly userId: string;
  /** Reads the session again and reports if it lists the new organisation. */
  readonly onSetupComplete: (
    organisationId: string,
  ) => Promise<AccountSetupListing>;
  readonly organisationActions: OrganisationActions;
  readonly openWorkspace: (target: WorkspaceRouteTarget) => void;
  readonly supportTools: WorkspaceSupportTools | null;
  /** The demo shop, after the person's own organisations. Null shows no demo. */
  readonly demo: ExampleShop | null;
  /** The line of facts under an active organisation; null shows none. */
  readonly glance: OrganisationGlance | null;
  /** The last page that the person opened, or null. */
  readonly resume: ResumeLink | null;
};

/** Shows the facts of one organisation: if it is open, its sales, what waits. */
type OrganisationGlance = (
  organisation: OrganisationListItem,
) => React.ReactNode;

type OrganisationsPageContent = PageContent<readonly OrganisationListItem[]>;
type OrganisationsContentSetter = React.Dispatch<
  React.SetStateAction<OrganisationsPageContent>
>;

export function OrganisationsRoute(
  props: OrganisationsRouteProps,
): React.ReactNode {
  const [content, setContent] = React.useState<OrganisationsPageContent>({
    kind: "loading",
  });
  const requestRevision = React.useRef(0);
  const setup = React.useRef<AccountSetup>(null);
  React.useEffect(
    beginOrganisationsLoad.bind(
      null,
      props.loadOrganisations,
      setContent,
      requestRevision,
    ),
    [props.loadOrganisations],
  );
  return (
    <props.Frame
      identity={{
        kind: "ready",
        displayName: props.displayName,
        logout: props.logout,
      }}
    >
      <OrganisationsRouteContent
        content={content}
        membershipAvailability={props.membershipAvailability}
        retryMemberships={props.retryMemberships}
        retry={retryOrganisations.bind(
          null,
          props.loadOrganisations,
          setContent,
          requestRevision,
        )}
        openSetup={openAccountSetup.bind(null, setup)}
        organisationActions={props.organisationActions}
        openWorkspace={props.openWorkspace}
        supportTools={props.supportTools}
        demo={props.demo}
        glance={props.glance}
        resume={props.resume}
      />
      <AccountSetup
        ref={setup}
        userId={props.userId}
        finish={props.onSetupComplete}
        resume={content.kind !== "loading"}
        adding={content.kind === "ready" && content.data.length > 0}
      />
    </props.Frame>
  );
}

/**
 * The page owns the setup dialog, not the list: the list shows a skeleton
 * while it reads again, and the dialog must stay open through that read.
 */
function openAccountSetup(setup: React.RefObject<AccountSetup | null>): void {
  setup.current?.open();
}

function beginOrganisationsLoad(
  read: OrganisationsRouteProps["loadOrganisations"],
  setContent: OrganisationsContentSetter,
  requestRevision: React.MutableRefObject<number>,
): () => void {
  void loadOrganisations(read, setContent, requestRevision, "initial");
  return invalidateOrganisationsRequest.bind(null, requestRevision);
}

function retryOrganisations(
  read: OrganisationsRouteProps["loadOrganisations"],
  setContent: OrganisationsContentSetter,
  requestRevision: React.MutableRefObject<number>,
): void {
  void loadOrganisations(read, setContent, requestRevision, "refresh");
}

async function loadOrganisations(
  read: OrganisationsRouteProps["loadOrganisations"],
  setContent: OrganisationsContentSetter,
  requestRevision: React.MutableRefObject<number>,
  mode: OrganisationsLoad,
): Promise<void> {
  const revision = requestRevision.current + 1;
  requestRevision.current = revision;
  setContent(
    mode === "initial" ? { kind: "loading" } : refreshingOrganisationsContent,
  );
  try {
    const organisations = await read(mode);
    if (requestRevision.current !== revision) return;
    setContent({
      kind: "ready",
      data: organisations,
      freshness: { kind: "current" },
      updating: false,
    });
  } catch (error) {
    if (requestRevision.current !== revision) return;
    const messages = currentMessages();
    setContent({
      kind: "failed",
      problem:
        error instanceof ControlApiError
          ? messages.loadFailedWith(error.message)
          : messages.loadFailed,
      recovery: { label: COMMON_MESSAGES[portalLanguage()].tryAgain },
    });
  }
}

function invalidateOrganisationsRequest(
  requestRevision: React.MutableRefObject<number>,
): void {
  requestRevision.current += 1;
}

function refreshingOrganisationsContent(
  content: OrganisationsPageContent,
): OrganisationsPageContent {
  return content.kind === "ready"
    ? { ...content, updating: true }
    : { kind: "loading" };
}

function OrganisationsRouteContent(props: {
  readonly membershipAvailability: ControlMembershipAvailability;
  readonly retryMemberships: () => void;
  readonly content: OrganisationsPageContent;
  readonly retry: () => void;
  readonly openSetup: () => void;
  readonly organisationActions: OrganisationActions;
  readonly openWorkspace: OrganisationsRouteProps["openWorkspace"];
  readonly supportTools: WorkspaceSupportTools | null;
  readonly demo: ExampleShop | null;
  readonly glance: OrganisationGlance | null;
  readonly resume: ResumeLink | null;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const membershipRecovery = (
    <div className="connection-actions">
      <button type="button" onClick={props.retryMemberships}>
        {messages.refreshOrganisations}
      </button>
      <a className="button-link" href={signInPath("/portal")}>
        {ACCOUNT_MESSAGES[language].signInAgain}
      </a>
    </div>
  );
  switch (props.content.kind) {
    case "loading":
      return <OrganisationListLoading />;
    case "ready":
      if (
        props.membershipAvailability === "incomplete" &&
        props.content.data.length === 0
      ) {
        return (
          <OrganisationPage>
            <RecoverableError
              message={messages.membershipsUnavailable}
              action={membershipRecovery}
            />
          </OrganisationPage>
        );
      }
      return (
        <OrganisationListPage
          notice={
            <>
              {props.membershipAvailability === "incomplete" ? (
                <>
                  <Notice tone="neutral" announcement="polite">
                    {messages.someUnavailable}
                  </Notice>
                  {membershipRecovery}
                </>
              ) : null}
              {props.content.updating ? (
                <Notice tone="neutral" announcement="polite">
                  {messages.refreshing}
                </Notice>
              ) : null}
            </>
          }
          organisations={props.content.data}
          openSetup={props.openSetup}
          organisationActions={props.organisationActions}
          refresh={props.retry}
          openWorkspace={props.openWorkspace}
          supportTools={props.supportTools}
          demo={props.demo}
          glance={props.glance}
          resume={props.resume}
        />
      );

    case "failed":
      return (
        <RecoverableError
          message={props.content.problem}
          action={
            <button type="button" onClick={props.retry}>
              {props.content.recovery.label}
            </button>
          }
        />
      );
    case "empty":
      return (
        <EmptyState
          title={messages.noOrganisations}
          detail={props.content.reason}
        />
      );
    case "unauthorized":
      return (
        <EmptyState
          title={messages.organisationsUnavailable}
          detail={props.content.reason}
        />
      );
    default:
      return assertNever(props.content, "Unhandled organisation value");
  }
}

export function OrganisationListLoading(): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <OrganisationPage>
      <PageSkeleton label={messages.loading} />
    </OrganisationPage>
  );
}

function OrganisationPage(props: {
  /** The page's action, under the greeting. */
  readonly action?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="organisation-page">
      <OrganisationsGreeting action={props.action} />
      {props.children}
    </div>
  );
}

export function OrganisationListPage(props: {
  readonly notice?: React.ReactNode;
  readonly organisations: readonly OrganisationListItem[];
  readonly openSetup: () => void;
  readonly organisationActions: OrganisationActions;
  readonly refresh: () => void;
  readonly openWorkspace: OrganisationsRouteProps["openWorkspace"];
  readonly supportTools: WorkspaceSupportTools | null;
  readonly demo: ExampleShop | null;
  readonly glance: OrganisationGlance | null;
  readonly resume: ResumeLink | null;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const account = ACCOUNT_MESSAGES[useLanguage()];
  // The greeting holds it when the person has an organisation, and the
  // empty list holds it when they have none.
  const createButton = (
    <button
      type="button"
      className="organisation-create-button"
      onClick={props.openSetup}
    >
      {props.organisations.length === 0
        ? account.setUpPantry
        : account.addOrganisation}
    </button>
  );
  return (
    <OrganisationPage
      action={props.organisations.length === 0 ? null : createButton}
    >
      {props.notice}
      {props.resume === null ? null : <ResumeRow link={props.resume} />}
      <OrganisationsSection
        id="organisations-own"
        title={messages.organisations}
      >
        {renderOrganisationList(
          messages,
          props.organisationActions,
          props.refresh,
          props.organisations,
          props.glance,
          createButton,
        )}
      </OrganisationsSection>
      {props.supportTools === null ? null : (
        <WorkspaceSupportToolsPanel tools={props.supportTools} />
      )}
      {props.demo === null ? null : <ExampleShopSection shop={props.demo} />}
    </OrganisationPage>
  );
}

/**
 * Opening the modal moves focus to its close button. A dialog that asks for
 * one value starts in its field, with any current value selected. This effect
 * runs after the modal's own, which opens it.
 */
function useDialogFieldFocus(): React.RefObject<HTMLInputElement | null> {
  const field = React.useRef<HTMLInputElement>(null);
  React.useEffect(focusDialogField.bind(null, field), []);
  return field;
}

function focusDialogField(
  field: React.RefObject<HTMLInputElement | null>,
): void {
  field.current?.focus();
  field.current?.select();
}

function renderOrganisationList(
  messages: OrganisationsMessages,
  actions: OrganisationActions,
  refresh: () => void,
  organisations: readonly OrganisationListItem[],
  glance: OrganisationGlance | null,
  createButton: React.ReactNode,
): React.ReactNode {
  if (organisations.length === 0) {
    return (
      <div className="organisation-empty">
        <strong>{messages.noOrganisations}</strong>
        {createButton}
      </div>
    );
  }
  return (
    <ul className="organisation-list" aria-labelledby="organisations-own">
      {[...organisations]
        .sort(compareArchivedLast)
        .map(renderOrganisationListItem.bind(null, actions, refresh, glance))}
    </ul>
  );
}

/** Archived organisations sink below the ones still in use; the order the
 * control plane returned is otherwise kept. */
function compareArchivedLast(
  left: OrganisationListItem,
  right: OrganisationListItem,
): number {
  return (
    Number(left.lifecycle === "archived") -
    Number(right.lifecycle === "archived")
  );
}

function renderOrganisationListItem(
  actions: OrganisationActions,
  refresh: () => void,
  glance: OrganisationGlance | null,
  item: OrganisationListItem,
): React.ReactNode {
  return (
    <OrganisationListRow
      key={item.organisationHandle}
      item={item}
      actions={actions}
      refresh={refresh}
      glance={glance}
    />
  );
}

type OrganisationRowState =
  | { readonly kind: "idle" }
  | { readonly kind: "renaming"; readonly request: OrganisationDialogRequest }
  | { readonly kind: "logos" }
  | {
      readonly kind: "confirming_delete";
      readonly request: OrganisationDialogRequest;
    }
  | { readonly kind: "busy" }
  | { readonly kind: "failed"; readonly message: string };

type OrganisationDialogRequest =
  | { readonly kind: "ready" }
  | { readonly kind: "busy" }
  | { readonly kind: "failed"; readonly message: string };

function OrganisationListRow(props: {
  readonly item: OrganisationListItem;
  readonly actions: OrganisationActions;
  readonly refresh: () => void;
  readonly glance: OrganisationGlance | null;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const [state, setState] = React.useState<OrganisationRowState>({
    kind: "idle",
  });
  const canManage = props.item.role === "owner";
  const facts = [
    roleName(props.item.role, language),
    planName({ id: props.item.plan }, language),
  ];
  const lifecycle = organisationLifecycleNote(messages, props.item.lifecycle);
  if (lifecycle !== null) facts.push(lifecycle);
  return (
    <li
      className="organisation-row"
      data-organisation={props.item.organisationHandle}
      data-lifecycle={props.item.lifecycle}
    >
      <div className="organisation-row-head">
        <div className="organisation-row-identity">
          <IdentityTile
            organisationId={props.item.organisationId}
            name={props.item.name}
            logoUrl={
              props.item.organisationLogo === null
                ? null
                : logoPath(
                    props.item.organisationId,
                    null,
                    props.item.organisationLogo,
                  )
            }
          />
          <span className="organisation-row-copy">
            <strong>{props.item.name}</strong>
            <small>{facts.join(" · ")}</small>
          </span>
        </div>
        {canManage ? (
          <ActionMenu
            className="organisation-menu-popover"
            label={messages.manage(props.item.name)}
            align="end"
            trigger={
              <button
                type="button"
                className="organisation-menu-trigger"
                aria-label={messages.manage(props.item.name)}
              >
                <MoreHorizontal
                  size={18}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>
            }
            sections={organisationMenuSections(
              messages,
              props.item,
              props.actions,
              props.refresh,
              setState,
            )}
          />
        ) : null}
      </div>
      {props.glance === null || props.item.lifecycle !== "active" ? null : (
        <div className="organisation-row-status">
          {props.glance(props.item)}
        </div>
      )}
      {renderOrganisationWorkspaces(messages, props.item)}
      {renderOrganisationActionDialog(props, state, setState)}
      {state.kind === "busy" ? (
        <p className="organisation-row-status" role="status">
          {messages.saving}
        </p>
      ) : null}
      {state.kind === "failed" ? (
        <p className="error-text organisation-row-status" role="alert">
          {state.message}
        </p>
      ) : null}
    </li>
  );
}

function renderOrganisationActionDialog(
  props: {
    readonly item: OrganisationListItem;
    readonly actions: OrganisationActions;
    readonly refresh: () => void;
  },
  state: OrganisationRowState,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): React.ReactNode {
  switch (state.kind) {
    case "renaming":
      return (
        <RenameOrganisationDialog
          item={props.item}
          actions={props.actions}
          refresh={props.refresh}
          request={state.request}
          setState={setState}
        />
      );
    case "logos":
      return (
        <OrganisationLogosDialog
          organisationId={props.item.organisationId}
          organisationName={props.item.name}
          subjects={[
            {
              workspaceId: null,
              name: props.item.name,
              logo: props.item.organisationLogo,
            },
            ...props.item.workspaces.map((workspace) => ({
              workspaceId: workspace.workspaceId,
              name: workspace.name,
              logo: workspace.logo,
            })),
          ]}
          actions={props.actions.logos ?? ORGANISATION_LOGO_ACTIONS}
          refresh={props.refresh}
          close={resetOrganisationRow.bind(null, setState)}
        />
      );
    case "confirming_delete":
      return (
        <DeleteOrganisationDialog
          item={props.item}
          actions={props.actions}
          request={state.request}
          setState={setState}
        />
      );
    case "idle":
    case "busy":
    case "failed":
      return null;
    default:
      return assertNever(state, "Unhandled organisation value");
  }
}

function RenameOrganisationDialog(props: {
  readonly item: OrganisationListItem;
  readonly actions: OrganisationActions;
  readonly refresh: () => void;
  readonly request: OrganisationDialogRequest;
  readonly setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const formId = `rename-${props.item.organisationId}`;
  const nameField = useDialogFieldFocus();
  const busy = props.request.kind === "busy";
  return (
    <AgentModal
      title={messages.renameOrganisation}
      description={messages.renameDescription}
      close={resetOrganisationRow.bind(null, props.setState)}
      footer={
        <>
          <button
            type="button"
            className="modal-secondary-button"
            onClick={resetOrganisationRow.bind(null, props.setState)}
            disabled={busy}
          >
            {COMMON_MESSAGES[language].cancel}
          </button>
          <button
            type="submit"
            form={formId}
            className="modal-primary-button"
            disabled={busy}
          >
            {busy ? messages.saving : messages.saveName}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="organisation-modal-form"
        onSubmit={submitOrganisationRename.bind(
          null,
          props.actions,
          props.item,
          props.refresh,
          props.setState,
        )}
      >
        <label>
          <span>{ACCOUNT_MESSAGES[language].organisationName}</span>
          <input
            ref={nameField}
            name="organisationName"
            defaultValue={props.item.name}
            minLength={ORGANISATION_NAME_MIN}
            maxLength={ORGANISATION_NAME_MAX}
            required
            aria-invalid={props.request.kind === "failed"}
            aria-describedby={
              props.request.kind === "failed" ? `${formId}-error` : undefined
            }
          />
        </label>
        {props.request.kind === "failed" ? (
          <p id={`${formId}-error`} className="error-text" role="alert">
            {props.request.message}
          </p>
        ) : null}
      </form>
    </AgentModal>
  );
}

function DeleteOrganisationDialog(props: {
  readonly item: OrganisationListItem;
  readonly actions: OrganisationActions;
  readonly request: OrganisationDialogRequest;
  readonly setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const busy = props.request.kind === "busy";
  // The books of the shop hold the delete until the owner answers (Plan 110).
  const [booksReady, setBooksReady] = React.useState(
    props.actions.booksArchive === undefined,
  );
  return (
    <AgentModal
      title={messages.deleteTitle(props.item.name)}
      description={messages.cannotBeUndone}
      close={resetOrganisationRow.bind(null, props.setState)}
      footer={
        <>
          <button
            type="button"
            className="modal-secondary-button"
            onClick={resetOrganisationRow.bind(null, props.setState)}
            disabled={busy}
          >
            {COMMON_MESSAGES[language].cancel}
          </button>
          <button
            type="button"
            className="modal-danger-button"
            onClick={runOrganisationDelete.bind(
              null,
              props.actions,
              props.item,
              props.setState,
            )}
            disabled={busy || !booksReady}
          >
            {busy ? messages.deleting : messages.deleteOrganisation}
          </button>
        </>
      }
    >
      <div className="organisation-delete-warning">
        <Trash2 size={18} strokeWidth={1.5} aria-hidden="true" />
        <p>{messages.deleteWarning}</p>
      </div>
      {props.actions.booksArchive?.({
        organisationId: props.item.organisationId,
        archived: props.item.lifecycle === "archived",
        onReady: setBooksReady,
      })}
      {props.request.kind === "failed" ? (
        <p className="error-text" role="alert">
          {props.request.message}
        </p>
      ) : null}
    </AgentModal>
  );
}

/**
 * The owner's menu of an organisation row. The menu closes on a choice, on a
 * click outside it and on Escape, and gives the focus back to its button.
 */
function organisationMenuSections(
  messages: OrganisationsMessages,
  item: OrganisationListItem,
  actions: OrganisationActions,
  refresh: () => void,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): readonly ActionMenuSection[] {
  const archived = item.lifecycle === "archived";
  return [
    {
      id: "organisation",
      items: [
        {
          id: "rename",
          label: messages.rename,
          icon: <PencilLine size={16} strokeWidth={1.5} aria-hidden="true" />,
          onSelect: showOrganisationRename.bind(null, setState),
        },
        {
          id: "logos",
          label: messages.changeLogo,
          icon: <ImageIcon size={16} strokeWidth={1.5} aria-hidden="true" />,
          onSelect: showOrganisationLogos.bind(null, setState),
        },
        {
          id: archived ? "restore" : "archive",
          label: archived ? messages.unarchive : messages.archive,
          icon: archived ? (
            <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Archive size={16} strokeWidth={1.5} aria-hidden="true" />
          ),
          onSelect: runOrganisationLifecycleAction.bind(
            null,
            archived ? actions.restore : actions.archive,
            item,
            refresh,
            setState,
          ),
        },
      ],
    },
    {
      id: "danger",
      items: [
        {
          id: "delete",
          label: messages.delete,
          tone: "danger",
          icon: <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />,
          onSelect: showOrganisationDelete.bind(null, setState),
        },
      ],
    },
  ];
}

function showOrganisationLogos(
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): void {
  setState({ kind: "logos" });
}

function showOrganisationRename(
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): void {
  setState({ kind: "renaming", request: { kind: "ready" } });
}

function showOrganisationDelete(
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): void {
  setState({ kind: "confirming_delete", request: { kind: "ready" } });
}

function resetOrganisationRow(
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): void {
  setState({ kind: "idle" });
}

async function submitOrganisationRename(
  actions: OrganisationActions,
  item: OrganisationListItem,
  refresh: () => void,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const name = readOrganisationName(
    new FormData(event.currentTarget).get("organisationName"),
  );
  if (name === null) {
    setState({
      kind: "renaming",
      request: {
        kind: "failed",
        message: currentMessages().nameLength(
          ORGANISATION_NAME_MIN,
          ORGANISATION_NAME_MAX,
        ),
      },
    });
    return;
  }
  setState({ kind: "renaming", request: { kind: "busy" } });
  try {
    await actions.rename(item, name);
    setState({ kind: "idle" });
    refresh();
  } catch {
    setState({
      kind: "renaming",
      request: {
        kind: "failed",
        message: currentMessages().renameFailed,
      },
    });
  }
}

function runOrganisationLifecycleAction(
  action: OrganisationActions["archive"] | OrganisationActions["restore"],
  item: OrganisationListItem,
  refresh: () => void,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): void {
  void runOrganisationAction(action.bind(null, item), refresh, setState);
}

async function runOrganisationDelete(
  actions: OrganisationActions,
  item: OrganisationListItem,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): Promise<void> {
  setState({ kind: "confirming_delete", request: { kind: "busy" } });
  try {
    await actions.delete(item);
    window.location.reload();
  } catch (error) {
    const messages = currentMessages();
    setState({
      kind: "confirming_delete",
      request: {
        kind: "failed",
        message:
          controlRefusalCode(error) === "books_archive_required"
            ? messages.booksArchiveRequired
            : messages.deleteFailed,
      },
    });
  }
}

async function runOrganisationAction(
  action: () => Promise<void>,
  refresh: () => void,
  setState: React.Dispatch<React.SetStateAction<OrganisationRowState>>,
): Promise<void> {
  setState({ kind: "busy" });
  try {
    await action();
    setState({ kind: "idle" });
    refresh();
  } catch {
    setState({
      kind: "failed",
      message: currentMessages().updateFailed,
    });
  }
}

function renderOrganisationWorkspaces(
  messages: OrganisationsMessages,
  item: OrganisationListItem,
): React.ReactNode {
  if (item.lifecycle === "archived") return null;
  if (item.workspaces.length === 0)
    return <p className="organisation-row-note">{messages.noWorkspaces}</p>;
  return (
    <ul
      className="organisation-row-workspaces"
      aria-label={messages.workspacesOf(item.name)}
    >
      {item.workspaces.map(renderOrganisationWorkspace.bind(null, item))}
    </ul>
  );
}

function renderOrganisationWorkspace(
  organisation: OrganisationListItem,
  workspace: OrganisationWorkspaceListItem,
): React.ReactNode {
  return (
    <li key={workspace.workspaceId}>
      <Link
        to={workspacePagePath(
          organisation.organisationHandle,
          workspace.workspaceHandle,
          "overview",
        )}
      >
        <span className="organisation-row-workspace-name">
          {workspace.name}
        </span>
        <KijiArrow size={14} />
      </Link>
    </li>
  );
}

/** The state of an organisation that is not active, or null. */
function organisationLifecycleNote(
  messages: OrganisationsMessages,
  lifecycle: OrganisationOnboardingLifecycle["kind"],
): string | null {
  switch (lifecycle) {
    case "configuring":
      return messages.setupNotFinished;
    case "activating":
    case "archived":
      return formatLifecycle(lifecycle);
    case "active":
      return null;
    default:
      return assertNever(lifecycle, "Unhandled organisation value");
  }
}

function WorkspaceSupportToolsPanel(props: {
  readonly tools: WorkspaceSupportTools;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const supportCase = props.tools.operatorCase;
  const errorId = "workspace-support-error";
  return (
    <section
      className="portal-band danger-band"
      aria-labelledby="workspace-maintenance-title"
    >
      <div>
        <h2 id="workspace-maintenance-title">{messages.maintenance}</h2>
        <p>{messages.maintenanceDetail}</p>
      </div>
      <form className="inline-form" onSubmit={props.tools.inspect}>
        <label>
          <span>{messages.organisationId}</span>
          <input
            name="operatorOrganisationId"
            required
            placeholder="organisation_..."
            aria-invalid={props.tools.error !== null}
            aria-describedby={props.tools.error === null ? undefined : errorId}
          />
        </label>
        <button type="submit" disabled={props.tools.busy}>
          {messages.inspect}
        </button>
      </form>
      {props.tools.error === null ? null : (
        <p id={errorId} className="error-text" role="alert">
          {props.tools.error}
        </p>
      )}
      {supportCase === null ? null : (
        <div className="archive-confirm">
          <dl>
            <div>
              <dt>{messages.organisationId}</dt>
              <dd>{supportCase.organisationId}</dd>
            </div>
            <div>
              <dt>{messages.environment}</dt>
              <dd>{messages.environments[supportCase.environment]}</dd>
            </div>
            <div>
              <dt>{messages.status}</dt>
              <dd>{formatLifecycle(supportCase.lifecycle)}</dd>
            </div>
            <div>
              <dt>{messages.setupVersion}</dt>
              <dd>#{supportCase.configurationVersion}</dd>
            </div>
          </dl>
          {supportCase.lifecycle === "active" ? (
            <ArchiveConfirm
              organisationName={supportCase.organisationId}
              busy={props.tools.busy}
              onArchive={props.tools.archive}
              confirmLabel={messages.archiveWorkspace}
              language={language}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}

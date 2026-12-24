import type { OnboardingStepProjection } from "@kiji-kinetics/contracts";
import React from "react";
import { Link, useRouteError } from "react-router";
import { reloadForNewRelease } from "./stale-release";
import {
  organisationPath,
  workspacePageDescriptor,
  workspacePagePath,
  type PortalRoute,
} from "@kiji-kinetics/ui/route";
import {
  workspacePageHeader,
  workspacePageText,
} from "@kiji-kinetics/ui/page-names";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { signInPath } from "@kiji-kinetics/control/portal/control-paths";
import { PortalFrame } from "./shell";
import { ButtonLink, DotCloud, PantryMark } from "@kiji-kinetics/ui/index";
import { PageHeader, PageSkeleton } from "@kiji-kinetics/ui/page-components";
import type {
  OrganisationListItem,
  OrganisationsLoad,
  WorkspaceSupportTools,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { PORTAL_MESSAGES } from "./portal-messages";
import {
  fetchControlSession,
  loadPortalOrganisations,
  toOrganisationChoice,
  toWorkspaceChoice,
} from "./portal-reads";
import { workspaceRouteSelection } from "./portal-routing";
import { WorkspacePageHeading } from "./workspace-navigation";
import type { Membership } from "@kiji-kinetics/control-api/portal/portal-types";
import type { PortalOrganisation, PortalState } from "./portal-types";
import "./portal-brand.css";
import "./sign-in.css";

const LOADING_MESSAGES = defineMessages({
  en: {
    organisation: "Loading organisation",
    workspace: "Loading workspace",
    workspaceStatus: "Loading workspace…",
    page: (title: string) => `Loading ${title}`,
  },
  ja: {
    organisation: "組織を読み込み中",
    workspace: "ワークスペースを読み込み中",
    workspaceStatus: "ワークスペースを読み込み中…",
    page: (title) => `${title}を読み込み中`,
  },
});

/** The name of the skeleton of a page while its code loads. */
export function loadingPageLabel(title: string, language: Language): string {
  return LOADING_MESSAGES[language].page(title);
}

function reloadPortalPage(): void {
  window.location.reload();
}

function onboardingStepHref(
  organisationHandle: string,
  workspaceHandle: string,
  step: OnboardingStepProjection["step"],
): string {
  switch (step) {
    case "workspace":
      return `${workspacePagePath(organisationHandle, workspaceHandle, "settings")}#team-title`;
    case "inference":
    case "commerce":
    case "conversations":
      return `${workspacePagePath(organisationHandle, workspaceHandle, "integrations")}#connections-title`;
    case "operating_profile":
      return `${workspacePagePath(organisationHandle, workspaceHandle, "integrations")}#setup-title`;
    case "review_activation":
      return `${workspacePagePath(organisationHandle, workspaceHandle, "integrations")}#activation-title`;
    default:
      return assertNever(step, "Unexpected portal state");
  }
}

export function SignIn(): React.ReactNode {
  const messages = useMessages(PORTAL_MESSAGES);
  return (
    <main id="portal-content" className="signin-shell" tabIndex={-1}>
      <section className="signin-access" aria-labelledby="signin-title">
        <div className="signin-brand" aria-label="Kiji Pantry">
          <PantryMark className="signin-brand-mark" />
          <div className="signin-brand-copy">
            <strong>Kiji Pantry</strong>
            <span className="portal-brand-subtitle">
              {messages.brandSubtitle}
            </span>
          </div>
        </div>
        <div className="signin-access-body">
          <h1 id="signin-title" tabIndex={-1}>
            {messages.signInTitle}
          </h1>
          <p className="signin-intro">{messages.signInIntro}</p>
          <a className="signin-button" href={signInPath()}>
            <GoogleMark />
            <span>{messages.continueWithGoogle}</span>
          </a>
        </div>
        <p className="signin-access-note">{messages.signInNote}</p>
      </section>
      <section className="signin-story" aria-labelledby="signin-story-title">
        <DotCloud placement="lower-right" />
        <div className="signin-story-body">
          <h2 id="signin-story-title">{messages.storyTitle}</h2>
          <p>{messages.storyBody}</p>
        </div>
      </section>
    </main>
  );
}

function GoogleMark(): React.ReactNode {
  return (
    <svg className="google-mark" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285f4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62Z"
      />
      <path
        fill="#34a853"
        d="M9 18c2.43 0 4.47-.8 5.95-2.18l-2.91-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.95v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#fbbc05"
        d="M3.96 10.71A5.42 5.42 0 0 1 3.68 9c0-.59.1-1.16.28-1.71V4.96H.95A9 9 0 0 0 0 9c0 1.45.35 2.82.95 4.04l3.01-2.33Z"
      />
      <path
        fill="#ea4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58A8.64 8.64 0 0 0 9 0 9 9 0 0 0 .95 4.96l3.01 2.33C4.67 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}

export function PortalLoading(props: {
  readonly route: PortalRoute;
  /** The loading frame of the Organisations page, for any other route. */
  readonly organisationListLoading: React.ReactNode;
}): React.ReactNode {
  const language = useLanguage();
  const messages = LOADING_MESSAGES[language];
  if (props.route.kind === "workspace") {
    const selection = workspaceRouteSelection(props.route, "loading");
    const descriptor = workspacePageDescriptor(selection.page);
    const header = workspacePageHeader(
      descriptor,
      selection.resourceId,
      language,
    );
    return (
      <PortalFrame
        identity={{ kind: "loading" }}
        organisation={{
          organisationHandle: props.route.organisationHandle,
          name: messages.organisation,
          choices: [],
        }}
        workspace={{
          organisationHandle: props.route.organisationHandle,
          workspaceHandle: props.route.workspaceHandle,
          name: messages.workspace,
          choices: [],
        }}
        sidebar={{
          activePage: selection.page === "chat" ? "overview" : selection.page,
          chatOpen: selection.page === "chat",
          footer: <p role="status">{messages.workspaceStatus}</p>,
        }}
      >
        <WorkspacePageHeading
          workspace={props.route}
          page={selection.page}
          resourceId={selection.resourceId}
          chatOpen={selection.page === "chat"}
        />
        <section
          className="portal-band"
          aria-label={messages.page(header.title)}
          aria-busy="true"
        >
          <PageSkeleton label={messages.page(header.title)} />
        </section>
      </PortalFrame>
    );
  }
  return (
    <PortalFrame identity={{ kind: "loading" }}>
      {props.organisationListLoading}
    </PortalFrame>
  );
}

/**
 * A page that failed. A tab that runs an old release reloads into the new
 * release. The error page shows when a reload cannot repair the page, and
 * not before, so that a reload shows no error page first.
 */
export function PortalRouteFailure(): React.ReactNode {
  const error = useRouteError();
  const messages = useMessages(PORTAL_MESSAGES);
  const [reloadRefused, setReloadRefused] = React.useState(false);
  React.useEffect(() => {
    let current = true;
    void reloadForNewRelease(error).then((reloads) => {
      if (current && !reloads) setReloadRefused(true);
    });
    return () => {
      current = false;
    };
  }, [error]);
  if (!reloadRefused) return null;
  return (
    <PortalLoadFailure message={messages.pageFailed} retry={reloadPortalPage} />
  );
}

export function PortalLoadFailure(props: {
  readonly message: string;
  readonly retry: () => void;
}): React.ReactNode {
  const messages = useMessages(PORTAL_MESSAGES);
  return (
    <main className="auth-status-shell">
      <DotCloud placement="corners" />
      <section className="auth-status-panel">
        <p className="brand">Kiji Pantry</p>
        <h1>{messages.somethingWentWrong}</h1>
        <p>{props.message}</p>
        <div className="load-failure-actions">
          <button type="button" className="signin-button" onClick={props.retry}>
            {messages.tryAgain}
          </button>
          <Link to="/portal">{messages.allOrganisations}</Link>
        </div>
      </section>
    </main>
  );
}

/** The page of an organisation, a workspace or an address that this person cannot open. */
export function RouteNotFound(
  props: Readonly<{
    state: Variant<PortalState, "route_not_found">;
    logout: () => Promise<void>;
  }>,
): React.ReactNode {
  const { state, logout } = props;
  const language = useLanguage();
  const messages = PORTAL_MESSAGES[language];
  const organisation = state.organisation;
  const workspace =
    state.workspace ??
    (state.reason === "page"
      ? (organisation?.membership.workspaces[0] ?? null)
      : null);
  const destination =
    organisation === null
      ? "/portal"
      : state.reason === "workspace" || workspace === null
        ? organisationPath(organisation.membership.organisationHandle)
        : workspacePagePath(
            organisation.membership.organisationHandle,
            workspace.workspaceHandle,
            "overview",
          );
  const destinationLabel =
    organisation === null
      ? messages.returnToOrganisations
      : state.reason === "workspace"
        ? messages.openAvailableWorkspace
        : messages.openPage(workspacePageText("overview", language).title);
  const title =
    state.reason === "organisation"
      ? messages.organisationUnavailable
      : state.reason === "workspace"
        ? messages.workspaceUnavailable
        : messages.pageNotFound;
  const description =
    state.reason === "organisation"
      ? messages.organisationGone
      : state.reason === "workspace"
        ? messages.workspaceGone
        : messages.noSuchPage;
  const content = (
    <>
      <DotCloud placement="lower-right" />
      <PageHeader title={title} description={description} />
      <section className="portal-band compact-band">
        <ButtonLink variant="primary" to={destination}>
          {destinationLabel}
        </ButtonLink>
      </section>
    </>
  );
  if (organisation === null || workspace === null) {
    return (
      <PortalFrame
        identity={{
          kind: "ready",
          displayName: state.identity.displayName,
          logout,
        }}
      >
        {content}
      </PortalFrame>
    );
  }
  return (
    <PortalFrame
      identity={{
        kind: "ready",
        displayName: state.identity.displayName,
        logout,
      }}
      organisation={{
        organisationHandle: organisation.membership.organisationHandle,
        name: organisation.organisation.name,
        choices: [toOrganisationChoice(organisation)],
      }}
      workspace={{
        organisationHandle: organisation.membership.organisationHandle,
        workspaceHandle: workspace.workspaceHandle,
        name: workspace.name,
        choices: organisation.membership.workspaces.map(
          toWorkspaceChoice.bind(null, organisation.membership),
        ),
      }}
      sidebar={{
        activePage: null,
        chatOpen: false,
        footer: (
          <NotFoundOrganisationSidebarFooter organisation={organisation} />
        ),
      }}
    >
      {content}
    </PortalFrame>
  );
}

function NotFoundOrganisationSidebarFooter(
  props: Readonly<{ organisation: PortalOrganisation }>,
): React.ReactNode {
  const { organisation } = props;
  const messages = useMessages(PORTAL_MESSAGES);
  return (
    <>
      <Link className="rail-back" to="/portal">
        {messages.allOrganisations}
      </Link>
      <div className="rail-organisation">
        <span className="rail-organisation-name">
          {organisation.organisation.name}
        </span>
        <span
          className={`lifecycle lifecycle-${organisation.organisation.lifecycle}`}
        >
          {formatLifecycle(organisation.organisation.lifecycle)}
        </span>
      </div>
    </>
  );
}

/** The onboarding steps at the foot of the sidebar, while the organisation is not active. */
export function WorkspaceSidebarFooter(
  props: Readonly<{ state: Variant<PortalState, "workspace_detail"> }>,
): React.ReactNode {
  const { state } = props;
  const language = useLanguage();
  const messages = PORTAL_MESSAGES[language];
  const organisation = state.organisation.organisation;
  return (
    <>
      {state.page === "overview" &&
      organisation.lifecycle !== "active" &&
      organisation.lifecycle !== "archived" ? (
        <div className="rail-onboarding">
          <p className="rail-label">{messages.onboarding}</p>
          <nav className="rail-nav" aria-label={messages.onboarding}>
            <ol>
              {state.steps.map((step) => (
                <RailStep
                  key={step.step}
                  organisationHandle={
                    state.organisation.membership.organisationHandle
                  }
                  workspaceHandle={state.workspace.workspaceHandle}
                  step={step}
                />
              ))}
            </ol>
            {state.organisation.membership.role === "owner" ? (
              <Link
                className="rail-link rail-plain"
                to={workspacePagePath(
                  state.organisation.membership.organisationHandle,
                  state.workspace.workspaceHandle,
                  "settings",
                )}
              >
                {workspacePageText("settings", language).title}
              </Link>
            ) : null}
          </nav>
        </div>
      ) : null}
    </>
  );
}

function RailStep(
  props: Readonly<{
    organisationHandle: string;
    workspaceHandle: string;
    step: OnboardingStepProjection;
  }>,
): React.ReactNode {
  const { organisationHandle, workspaceHandle, step } = props;
  const messages = useMessages(PORTAL_MESSAGES);
  const complete = step.kind === "complete";
  return (
    <li>
      <Link
        className={complete ? "rail-link done" : "rail-link"}
        to={onboardingStepHref(organisationHandle, workspaceHandle, step.step)}
      >
        <span className="step-mark" aria-hidden="true">
          {complete ? "✓" : ""}
        </span>
        {messages.onboardingSteps[step.step]}
      </Link>
    </li>
  );
}

/**
 * The rows of the Organisations page. The first read uses the memberships of
 * the session that the Portal read on load. A refresh, after a change on the
 * page such as a new logo, reads the session again: the logos of an
 * organisation and of its workspaces come with its membership.
 */
export async function loadOrganisationListItems(
  memberships: readonly Membership[],
  load: OrganisationsLoad = "initial",
): Promise<readonly OrganisationListItem[]> {
  const current =
    load === "refresh"
      ? ((await fetchControlSession())?.memberships ?? memberships)
      : memberships;
  const organisations = await loadPortalOrganisations(current);
  return organisations.map(toOrganisationListItem);
}

function toOrganisationListItem(
  item: PortalOrganisation,
): OrganisationListItem {
  return {
    organisationId: item.organisation.organisationId,
    organisationHandle: item.membership.organisationHandle,
    name: item.organisation.name,
    role: item.membership.role,
    plan: item.organisation.plan,
    lifecycle: item.organisation.lifecycle,
    configurationVersion: item.configurationVersion,
    organisationLogo: item.membership.organisationLogo,
    workspaces: item.membership.workspaces,
  };
}

export function organisationSupportTools(
  state: Variant<PortalState, "organisation_list">,
  inspect: (event: React.FormEvent<HTMLFormElement>) => Promise<void>,
  archive: () => Promise<void>,
): WorkspaceSupportTools | null {
  return state.supportRole === "support_admin"
    ? {
        busy: state.busy,
        error: state.error,
        operatorCase: state.operatorCase,
        inspect,
        archive,
      }
    : null;
}

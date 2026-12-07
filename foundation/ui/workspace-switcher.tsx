import React from "react";
import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown, LayoutGrid, Search } from "lucide-react";
import { Link } from "react-router";
import { ConsoleSidebarTooltip } from "./console-sidebar";
import { IdentityTile } from "./identity-tile";
import { workspacePagePath } from "./route";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "./language";
import "./workspace-switcher.css";

const MESSAGES = defineMessages({
  en: {
    switchWorkspace: (organisation: string, workspace: string) =>
      `Switch workspace: ${organisation}, ${workspace}`,
    organisationsAndWorkspaces: "Organisations and workspaces",
    findWorkspace: "Find a workspace",
    findWorkspacePlaceholder: "Find a workspace…",
    allOrganisations: "All organisations",
    manageOrganisations: "View and manage organisations",
    noWorkspacesYet: "No workspaces yet.",
    noWorkspacesFound: "No workspaces found.",
  },
  ja: {
    switchWorkspace: (organisation, workspace) =>
      `ワークスペースを切り替え: ${organisation}、${workspace}`,
    organisationsAndWorkspaces: "組織とワークスペース",
    findWorkspace: "ワークスペースを探す",
    findWorkspacePlaceholder: "ワークスペースを探す…",
    allOrganisations: "すべての組織",
    manageOrganisations: "組織を表示・管理します",
    noWorkspacesYet: "まだワークスペースがありません。",
    noWorkspacesFound: "ワークスペースが見つかりません。",
  },
});

/**
 * What a tile shows: the logo, or the colour of its organisation with the
 * initials of the workspace.
 */
type ChoiceTile = {
  readonly organisationId: string;
  readonly logoUrl: string | null;
};

export type OrganisationChoice = {
  readonly organisationHandle: string;
  readonly name: string;
  readonly workspaces: readonly WorkspaceChoice[];
};

export type WorkspaceChoice = {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly name: string;
  readonly tile: ChoiceTile;
};

export type OrganisationShellContext = {
  readonly organisationHandle: string;
  readonly name: string;
  readonly choices: readonly OrganisationChoice[];
};

export type WorkspaceShellContext = {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly name: string;
  readonly choices: readonly WorkspaceChoice[];
};

type SwitcherProps = {
  readonly organisation: OrganisationShellContext;
  readonly workspace: WorkspaceShellContext;
  readonly collapsed: boolean;
};

type MenuProps = SwitcherProps & { readonly close: () => void };

export function WorkspaceSwitcher(props: SwitcherProps): React.ReactNode {
  const [open, setOpen] = React.useState(false);
  const messages = useMessages(MESSAGES);
  const current = props.workspace.choices.find(
    (choice) =>
      choice.organisationHandle === props.workspace.organisationHandle &&
      choice.workspaceHandle === props.workspace.workspaceHandle,
  );
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <ConsoleSidebarTooltip
        label={props.workspace.name}
        enabled={props.collapsed && !open}
      >
        <Popover.Trigger
          className="console-switcher-trigger workspace-switcher-trigger"
          aria-label={messages.switchWorkspace(
            props.organisation.name,
            props.workspace.name,
          )}
        >
          <IdentityTile
            className="console-switcher-avatar"
            organisationId={
              current?.tile.organisationId ?? props.workspace.organisationHandle
            }
            name={props.workspace.name}
            logoUrl={current?.tile.logoUrl ?? null}
          />
          <span className="console-switcher-label workspace-switcher-label">
            <small>{props.organisation.name}</small>
            <strong>{props.workspace.name}</strong>
          </span>
          <ChevronDown className="console-switcher-caret" aria-hidden="true" />
        </Popover.Trigger>
      </ConsoleSidebarTooltip>
      <Popover.Portal>
        <Popover.Positioner
          side={props.collapsed ? "right" : "bottom"}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="workspace-switcher-positioner"
        >
          <Popover.Popup
            className="workspace-switcher-popup"
            aria-label={messages.organisationsAndWorkspaces}
          >
            <WorkspaceSwitcherMenu
              {...props}
              close={setOpen.bind(null, false)}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * One list: each organisation as a non-clickable heading with its workspaces
 * under it, current organisation first. The find field finds a workspace in
 * any organisation, and each result names its organisation.
 */
function WorkspaceSwitcherMenu(props: MenuProps): React.ReactNode {
  const [query, setQuery] = React.useState("");
  const messages = useMessages(MESSAGES);
  const normalisedQuery = query.trim().toLocaleLowerCase();
  return (
    <>
      <label className="workspace-switcher-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label={messages.findWorkspace}
          placeholder={messages.findWorkspacePlaceholder}
          value={query}
          onChange={changeQuery.bind(null, setQuery)}
        />
      </label>
      {normalisedQuery === "" ? (
        <OrganisationList {...props} />
      ) : (
        <FoundWorkspaces {...props} query={normalisedQuery} />
      )}
      <div className="workspace-switcher-rule" aria-hidden="true" />
      <Link
        className="workspace-switcher-row workspace-switcher-all"
        to="/portal"
        onClick={props.close}
      >
        <span className="workspace-switcher-row-icon" aria-hidden="true">
          <LayoutGrid size={18} />
        </span>
        <span className="workspace-switcher-row-text">
          <strong>{messages.allOrganisations}</strong>
          <small>{messages.manageOrganisations}</small>
        </span>
      </Link>
    </>
  );
}

function OrganisationList(props: MenuProps): React.ReactNode {
  const current = currentOrganisation(props);
  const others = props.organisation.choices.filter(
    isOtherOrganisation.bind(null, current.organisationHandle),
  );
  const organisations = [current, ...others];
  return (
    <>
      {organisations.map((organisation, index) => (
        <React.Fragment key={organisation.organisationHandle}>
          {index === 0 ? null : (
            <div className="workspace-switcher-rule" aria-hidden="true" />
          )}
          <OrganisationGroup
            organisation={organisation}
            current={props.workspace}
            close={props.close}
          />
        </React.Fragment>
      ))}
    </>
  );
}

function OrganisationGroup(props: {
  readonly organisation: OrganisationChoice;
  readonly current: WorkspaceShellContext;
  readonly close: () => void;
}): React.ReactNode {
  const headingId = React.useId();
  const messages = useMessages(MESSAGES);
  const { organisation } = props;
  return (
    <div role="group" aria-labelledby={headingId}>
      <p className="workspace-switcher-heading" id={headingId}>
        {organisation.name}
      </p>
      {organisation.workspaces.length === 0 ? (
        <p className="workspace-switcher-empty">{messages.noWorkspacesYet}</p>
      ) : (
        organisation.workspaces.map(
          renderWorkspace.bind(null, props.current, props.close, null),
        )
      )}
    </div>
  );
}

function FoundWorkspaces(
  props: MenuProps & { readonly query: string },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const rows = [...props.organisation.choices]
    .sort(
      currentOrganisationFirst.bind(
        null,
        props.organisation.organisationHandle,
      ),
    )
    .flatMap(foundRows.bind(null, props.query, props.workspace, props.close));
  return rows.length === 0 ? (
    <p className="workspace-switcher-empty" role="status">
      {messages.noWorkspacesFound}
    </p>
  ) : (
    rows
  );
}

/**
 * The rows that one organisation adds to a find. An organisation name that
 * matches brings all its workspaces.
 */
function foundRows(
  query: string,
  current: WorkspaceShellContext,
  close: () => void,
  organisation: OrganisationChoice,
): React.ReactNode[] {
  const organisationMatches = organisation.name
    .toLocaleLowerCase()
    .includes(query);
  const workspaces = organisationMatches
    ? organisation.workspaces
    : organisation.workspaces.filter(matchesWorkspace.bind(null, query));
  return workspaces.map(
    renderWorkspace.bind(null, current, close, organisation.name),
  );
}

/** The current organisation, also when the choices do not name it. */
function currentOrganisation(props: MenuProps): OrganisationChoice {
  return (
    props.organisation.choices.find(
      isOrganisation.bind(null, props.organisation.organisationHandle),
    ) ?? {
      organisationHandle: props.organisation.organisationHandle,
      name: props.organisation.name,
      workspaces: props.workspace.choices,
    }
  );
}

function isOrganisation(
  handle: string,
  organisation: OrganisationChoice,
): boolean {
  return organisation.organisationHandle === handle;
}

function isOtherOrganisation(
  handle: string,
  organisation: OrganisationChoice,
): boolean {
  return organisation.organisationHandle !== handle;
}

function changeQuery(
  setQuery: React.Dispatch<React.SetStateAction<string>>,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  setQuery(event.currentTarget.value);
}

function matchesWorkspace(query: string, workspace: WorkspaceChoice): boolean {
  return workspace.name.toLocaleLowerCase().includes(query);
}

function currentOrganisationFirst(
  current: string,
  left: OrganisationChoice,
  right: OrganisationChoice,
): number {
  return (
    Number(right.organisationHandle === current) -
    Number(left.organisationHandle === current)
  );
}

/** A workspace row. In a find, the hint names its organisation. */
function renderWorkspace(
  current: WorkspaceShellContext,
  close: () => void,
  organisationName: string | null,
  workspace: WorkspaceChoice,
): React.ReactNode {
  const selected =
    workspace.organisationHandle === current.organisationHandle &&
    workspace.workspaceHandle === current.workspaceHandle;
  return (
    <Link
      key={`${workspace.organisationHandle}/${workspace.workspaceHandle}`}
      to={workspacePagePath(
        workspace.organisationHandle,
        workspace.workspaceHandle,
        "overview",
      )}
      onClick={close}
      className="workspace-switcher-row"
      aria-current={selected ? "page" : undefined}
    >
      <IdentityTile
        className="console-switcher-avatar"
        organisationId={workspace.tile.organisationId}
        name={workspace.name}
        logoUrl={workspace.tile.logoUrl}
      />
      <span className="workspace-switcher-row-text">
        <span>{workspace.name}</span>
        {organisationName === null ? null : <small>{organisationName}</small>}
      </span>
      {selected ? (
        <Check
          size={16}
          className="workspace-switcher-check"
          aria-hidden="true"
        />
      ) : null}
    </Link>
  );
}

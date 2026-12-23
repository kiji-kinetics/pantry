import {
  namedFilter,
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  Bot,
  Building2,
  ChevronRight,
  CircleAlert,
  LockKeyhole,
  Mail,
  MessageCircle,
  MessagesSquare,
  Plus,
  ShieldCheck,
  User,
  Users,
  Workflow,
} from "lucide-react";
import { Link } from "react-router";

import {
  providerLabel,
  providerTile,
} from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { ProviderTile } from "@kiji-kinetics/ui/page-components";
import {
  Button,
  ConfirmInPlace,
  SearchField,
  SideDrawer,
} from "@kiji-kinetics/ui/index";
import type {
  AccessControlGrantView,
  AccessControlSubjectView,
  AccessControlView,
} from "@kiji-kinetics/control-api/portal/access-models";
import {
  buildAccessSystems,
  levelLabel,
  matchesSystem,
  systemActionSearch,
  type AccessSystem,
  type SystemFilter,
  type SystemRecipient,
} from "./system-access-model";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  ACCESS_MESSAGES,
  accessMessages,
  type AccessMessages,
} from "./access-messages";
import { availabilityLabel, serverLabel } from "./presentation";
import "./system-access.css";

function systemFilters(
  messages: AccessMessages,
): ReadonlyArray<{ value: SystemFilter; label: string }> {
  return [
    { value: "all", label: messages.systems.filter.all },
    { value: "not_shared", label: messages.notShared },
    { value: "can_change", label: messages.systems.filter.can_change },
  ];
}

/**
 * The access page's main list: one row for each connected system, with the
 * recipients that can use it and the strongest thing each recipient can do.
 */
export function SystemAccessView(
  props: Readonly<{
    view: AccessControlView;
    capabilitiesPath: string;
    integrationsPath: string | null;
    checkOpen: boolean;
    closeCheck: () => void;
    checkPanel: React.ReactNode;
    onOpenCheck: () => void;
    /** Opens the page-level grant dialog, for any system. */
    onShareAny: (event: React.MouseEvent<HTMLButtonElement>) => void;
    /** The grant form of one system, shown in that system's drawer. */
    grantForm: (system: AccessSystem) => React.ReactNode;
    onRevoke: (grant: AccessControlGrantView) => void;
    busy: boolean;
    /** Clears the last error, so that a drawer opens without an old one. */
    clearProblem: () => void;
    onApplyDefaults: () => void;
    loadMore: () => void;
    loadingMore: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const words = messages.systems;
  const filters = systemFilters(messages);
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<SystemFilter>("all");
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const openSystem = (key: string): void => {
    props.clearProblem();
    setOpenKey(key);
  };
  const systems = buildAccessSystems(props.view);
  const terms = search.toLowerCase().split(/\s+/u).filter(isNotEmpty);
  const visible = systems.filter(matchesSystem.bind(null, terms, filter));
  const canManage = props.view.organisation.actions.kind === "manage";
  // A system counts as closed only when every grant page is loaded.
  const complete = props.view.grants.nextCursor === null;
  const opened =
    openKey === null ? undefined : systems.find(hasKey.bind(null, openKey));
  useSurfacePlace({
    page: "access",
    search: { words: search, write: setSearch },
    filter: namedFilter(
      filters.map((item) => item.value),
      "all",
      filter,
      setFilter,
    ),
  });
  useSurfaceRecord(
    "access",
    opened === undefined
      ? null
      : { kind: "access_system", id: opened.key, label: opened.label },
  );
  // A system can leave the list after a revoke; its drawer then closes.
  const gone = openKey !== null && opened === undefined;
  React.useEffect(() => {
    if (gone) setOpenKey(null);
  }, [gone]);
  return (
    <section
      className="access35-section"
      aria-labelledby="access35-systems-title"
    >
      <div className="access35-section-heading">
        <h2 id="access35-systems-title">{words.title}</h2>
        <div className="access35-heading-actions">
          <Button aria-haspopup="dialog" onClick={props.onOpenCheck}>
            <ShieldCheck aria-hidden="true" size={16} />
            {messages.checkAccess}
          </Button>
          {canManage ? (
            <Button variant="primary" onClick={props.onShareAny}>
              <Plus aria-hidden="true" size={16} />
              {words.share}
            </Button>
          ) : null}
        </div>
      </div>
      <SideDrawer
        open={props.checkOpen}
        title={messages.checkAccess}
        close={props.closeCheck}
        className="access35-check-drawer"
      >
        <div className="side-drawer-body">{props.checkPanel}</div>
      </SideDrawer>
      {canManage && complete ? renderUnsharedNotice(systems, openSystem) : null}
      {props.view.grants.items.length === 0 && complete ? (
        <div className="access35-empty">
          <h3>{words.noAccess}</h3>
          <p>{words.baseline}</p>
          {canManage ? (
            <button
              type="button"
              className="secondary"
              onClick={props.onApplyDefaults}
            >
              {messages.applyRecommended}
            </button>
          ) : null}
        </div>
      ) : null}
      {systems.length === 0 ? null : (
        <>
          <div className="access35-system-filters">
            <SearchField
              size="lg"
              label={words.find}
              value={search}
              onChange={changeSearch.bind(null, setSearch)}
              placeholder={words.placeholder}
            />
            <Select.Root
              items={filters}
              value={filter}
              onValueChange={changeFilter.bind(null, setFilter)}
            >
              <Select.Trigger aria-label={words.show}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {filters.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </div>
          <SystemDrawer
            system={opened}
            complete={complete}
            canManage={canManage}
            capabilitiesPath={props.capabilitiesPath}
            integrationsPath={props.integrationsPath}
            grantForm={props.grantForm}
            onRevoke={props.onRevoke}
            busy={props.busy}
            close={setOpenKey.bind(null, null)}
          />
          {visible.length === 0 ? (
            <p className="access35-result-count" role="status">
              {words.noMatch}
            </p>
          ) : (
            <ul className="access35-system-list">
              {visible.map((system) => (
                <SystemRow
                  key={system.key}
                  system={system}
                  complete={complete}
                  open={openSystem}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {complete ? null : (
        <button
          type="button"
          className="secondary access35-load-more"
          disabled={props.loadingMore}
          onClick={props.loadMore}
        >
          {props.loadingMore ? words.loadingMore : words.loadMore}
        </button>
      )}
    </section>
  );
}

function SystemRow(
  props: Readonly<{
    system: AccessSystem;
    complete: boolean;
    open: (key: string) => void;
  }>,
): React.ReactNode {
  const { system } = props;
  return (
    <li className="access35-system">
      <button
        type="button"
        className="access35-system-row"
        aria-haspopup="dialog"
        onClick={props.open.bind(null, system.key)}
      >
        {renderSystemTile(system)}
        <span className="access35-system-name">
          <strong>{system.label}</strong>
          <small className="access35-system-summary">
            {renderSystemSummary(system, props.complete)}
          </small>
        </span>
        <ChevronRight
          className="access35-system-chevron"
          aria-hidden="true"
          size={16}
        />
      </button>
    </li>
  );
}

/**
 * Everything about one system: the attention notice, the actions that always
 * ask first, each recipient with its permissions, the form that gives access,
 * and the revoked history. Nothing opens on top of the drawer: a grant and a
 * removal both happen in place.
 */
function SystemDrawer(
  props: Readonly<{
    system: AccessSystem | undefined;
    complete: boolean;
    canManage: boolean;
    capabilitiesPath: string;
    integrationsPath: string | null;
    grantForm: (system: AccessSystem) => React.ReactNode;
    onRevoke: (grant: AccessControlGrantView) => void;
    busy: boolean;
    close: () => void;
  }>,
): React.ReactNode {
  const { system } = props;
  const messages = useMessages(ACCESS_MESSAGES);
  const words = messages.systems;
  const dialog = React.useRef<HTMLDialogElement>(null);
  const grants = system === undefined ? 0 : countGrants(system);
  // A removal takes away the row that held focus; focus stays in the drawer.
  React.useEffect(() => {
    window.requestAnimationFrame(keepFocusInDrawer.bind(null, dialog));
  }, [grants]);
  const shared = system !== undefined && system.recipients.length > 0;
  return (
    <SideDrawer
      open={system !== undefined}
      title={system?.label ?? ""}
      close={props.close}
      className="access35-system-drawer"
      dialogRef={dialog}
      footer={
        system === undefined ? undefined : (
          <Link
            className="access35-system-drawer-link"
            to={actionsHref(props.capabilitiesPath, systemActionSearch(system))}
          >
            {words.editActions}
          </Link>
        )
      }
    >
      {system === undefined ? null : (
        <div className="side-drawer-body">
          {system.availability === "available" ? null : (
            <p className="access35-note">
              <CircleAlert aria-hidden="true" size={17} />
              <span>
                {words.needsAttention}
                {props.integrationsPath === null ? null : (
                  <>
                    {" "}
                    <Link to={props.integrationsPath}>
                      {words.fixInIntegrations}
                    </Link>
                  </>
                )}
              </span>
            </p>
          )}
          {system.approvalActions.length === 0 ? null : (
            <p className="access35-system-approvals">
              <LockKeyhole aria-hidden="true" size={16} />
              <span>
                {words.alwaysAsks(
                  system.approvalActions.join(messages.listSeparator),
                )}
              </span>
            </p>
          )}
          {shared ? (
            <ul className="access35-recipient-list">
              {system.recipients.map(
                renderRecipient.bind(
                  null,
                  props.canManage ? props.onRevoke : null,
                  props.busy,
                ),
              )}
            </ul>
          ) : (
            <p className="access35-system-closed">
              {props.complete ? words.nobody : words.noneLoaded}
            </p>
          )}
          {props.canManage ? (
            <section
              className="access35-grant-section"
              aria-labelledby="access35-grant-title"
            >
              <h3 id="access35-grant-title">{words.giveAccess}</h3>
              {props.grantForm(system)}
            </section>
          ) : null}
          {system.revokedGrants.length === 0 ? null : (
            <section className="access35-revoked">
              <h3>{words.removedEarlier}</h3>
              <ul className="access35-permission-list">
                {system.revokedGrants.map(renderRevokedPermission)}
              </ul>
            </section>
          )}
        </div>
      )}
    </SideDrawer>
  );
}

function countGrants(system: AccessSystem): number {
  let count = 0;
  for (const recipient of system.recipients) count += recipient.grants.length;
  return count;
}

/**
 * Gives focus back to the drawer when the control that held it is gone, as
 * after a removal.
 */
function keepFocusInDrawer(
  drawer: React.RefObject<HTMLDialogElement | null>,
): void {
  const dialog = drawer.current;
  if (dialog === null || !dialog.open) return;
  const active = document.activeElement;
  if (active !== null && active !== document.body && active.isConnected) return;
  dialog.tabIndex = -1;
  dialog.focus({ preventScroll: true });
}

function renderUnsharedNotice(
  systems: readonly AccessSystem[],
  open: (key: string) => void,
): React.ReactNode {
  const unshared: AccessSystem[] = [];
  for (const system of systems) {
    if (system.kind === "integration" && system.recipients.length === 0)
      unshared.push(system);
  }
  const [first] = unshared;
  if (first === undefined) return null;
  const messages = accessMessages();
  return (
    <div className="access35-attention" role="status">
      <CircleAlert aria-hidden="true" size={18} />
      {unshared.length === 1 ? (
        <>
          <p>{messages.systems.unused(first.label)}</p>
          <button type="button" onClick={open.bind(null, first.key)}>
            {messages.systems.shareOne(systemShortName(first))}
          </button>
        </>
      ) : (
        <p>
          {messages.systems.unsharedCount(
            unshared.length,
            unshared.map(systemLabel).join(messages.listSeparator),
          )}
        </p>
      )}
    </div>
  );
}

function renderSystemTile(system: AccessSystem): React.ReactNode {
  switch (system.kind) {
    case "integration":
      return system.provider === null ? (
        <span className="access35-system-tile" aria-hidden="true">
          <Building2 size={18} />
        </span>
      ) : (
        <ProviderTile
          provider={providerTile(system.provider)}
          label={providerLabel(system.provider)}
        />
      );
    case "commerce":
      return <ProviderTile provider="builtin_commerce" label="Kiji Checkout" />;
    case "workspace":
      return (
        <span className="access35-system-tile" aria-hidden="true">
          <Building2 size={18} />
        </span>
      );
  }
}

/** One line for the row: the state of the system and who can use it. */
function renderSystemSummary(
  system: AccessSystem,
  complete: boolean,
): React.ReactNode {
  const messages = accessMessages();
  const parts: React.ReactNode[] = [];
  if (system.availability !== "available")
    parts.push(
      <span key="attention" className="access35-summary-warn">
        {availabilityLabel("needs_attention")}
      </span>,
    );
  const recipients = system.recipients.length;
  if (recipients === 0) {
    if (complete)
      parts.push(
        <span key="closed" className="access35-summary-warn">
          {messages.notShared}
        </span>,
      );
  } else {
    parts.push(messages.sharedWith(recipients));
  }
  if (parts.length === 0) return system.detail;
  return parts.map((part, index) => (
    <React.Fragment key={index}>
      {index === 0 ? null : " · "}
      {part}
    </React.Fragment>
  ));
}

function renderRecipient(
  onRevoke: ((grant: AccessControlGrantView) => void) | null,
  busy: boolean,
  recipient: SystemRecipient,
): React.ReactNode {
  return (
    <li key={recipient.subject.subjectRefId}>
      <div className="access35-recipient-head">
        {renderSubjectIcon(recipient.subject.kind)}
        <span className="access35-recipient-name">
          {serverLabel(recipient.subject.label, portalLanguage())}
          <small>
            {accessMessages().systems.permissions(recipient.grants.length)}
          </small>
        </span>
        <span className={`access35-level ${recipient.level}`}>
          {levelLabel(recipient.level)}
        </span>
      </div>
      <ul className="access35-permission-list">
        {recipient.grants.map(renderPermission.bind(null, onRevoke, busy))}
      </ul>
    </li>
  );
}

function renderPermission(
  onRevoke: ((grant: AccessControlGrantView) => void) | null,
  busy: boolean,
  grant: AccessControlGrantView,
): React.ReactNode {
  const action = serverLabel(grant.capability.label, portalLanguage());
  const subject = serverLabel(grant.subject.label, portalLanguage());
  return (
    <li key={grant.grantId}>
      <div className="access35-permission">
        <span>
          {action}
          <small>{permissionDetail(grant)}</small>
        </span>
        {onRevoke !== null && grant.actions.kind === "revoke_grant" ? (
          <ConfirmInPlace
            label={accessMessages().systems.remove}
            question={accessMessages().systems.removeQuestion(action, subject)}
            consequence={accessMessages().systems.removeConsequence(subject)}
            confirmLabel={accessMessages().systems.removeAccess}
            busy={busy}
            onConfirm={onRevoke.bind(null, grant)}
          />
        ) : null}
      </div>
    </li>
  );
}

function renderRevokedPermission(
  grant: AccessControlGrantView,
): React.ReactNode {
  return (
    <li key={grant.grantId}>
      <div className="access35-permission">
        <span>
          {serverLabel(grant.subject.label, portalLanguage())} ·{" "}
          {serverLabel(grant.capability.label, portalLanguage())}
          <small>{permissionDetail(grant)}</small>
        </span>
      </div>
    </li>
  );
}

function renderSubjectIcon(
  kind: AccessControlSubjectView["kind"],
): React.ReactNode {
  switch (kind) {
    case "organisation_role":
      return <Users aria-hidden="true" size={17} />;
    case "person":
      return <User aria-hidden="true" size={17} />;
    case "conversation":
      return <MessagesSquare aria-hidden="true" size={17} />;
    case "workflow":
      return <Workflow aria-hidden="true" size={17} />;
    case "agent_mailbox":
      return <Mail aria-hidden="true" size={17} />;
    case "whatsapp_support":
      return <MessageCircle aria-hidden="true" size={17} />;
    case "case":
      return <Bot aria-hidden="true" size={17} />;
  }
}

/** The exact scope and origin of one grant, without repeating the action. */
function permissionDetail(grant: AccessControlGrantView): string {
  const language = portalLanguage();
  const parts: string[] = [];
  if (
    grant.resource.kind !== "platform" &&
    grant.resource.label !== grant.capability.label
  )
    parts.push(serverLabel(grant.resource.label, language));
  parts.push(serverLabel(grant.provenance.label, language));
  return parts.join(" · ");
}

function systemLabel(system: AccessSystem): string {
  return system.label;
}

function systemShortName(system: AccessSystem): string {
  return system.provider === null
    ? system.label
    : providerLabel(system.provider);
}

function actionsHref(path: string, search: string): string {
  if (search.length === 0) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}actions=${encodeURIComponent(search)}`;
}

function hasKey(key: string, system: AccessSystem): boolean {
  return system.key === key;
}

function isNotEmpty(term: string): boolean {
  return term.length > 0;
}

function changeSearch(
  change: (value: string) => void,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  change(event.currentTarget.value);
}

function changeFilter(
  change: (value: SystemFilter) => void,
  value: string | null,
): void {
  if (value === "all" || value === "not_shared" || value === "can_change")
    change(value);
}

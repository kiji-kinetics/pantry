import {
  namedFilter,
  useSurfacePlace,
} from "@kiji-kinetics/ui/features/surface-observation";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { CircleAlert } from "lucide-react";
import { Link } from "react-router";

import type {
  AccessControlCapabilityView,
  AccessControlView,
} from "@kiji-kinetics/control-api/portal/access-models";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import type { Language } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  availabilityLabel,
  categoryLabel,
  connectIntegrationHref,
  modeLabel,
  providerDependencyLabel,
  riskLabel,
} from "./presentation";
import {
  ACCESS_MESSAGES,
  accessMessages,
  type AccessMessages,
} from "./access-messages";

export function CapabilityListView(
  props: Readonly<{
    view: AccessControlView;
    /** The search that the page opens with, such as one system's name. */
    initialSearch: string;
    busy: boolean;
    integrationsPath: string | null;
    changeMode: (
      capability: AccessControlCapabilityView,
      mode: AccessControlCapabilityView["mode"],
    ) => void;
    applyDefaults: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const language = useLanguage();
  const canManage = props.view.organisation.actions.kind === "manage";
  const [search, setSearch] = React.useState(props.initialSearch);
  const [modeFilter, setModeFilter] = React.useState<ModeFilter>("all");
  const terms = searchTerms(search);
  const matching = props.view.capabilities.filter(
    matchesCapability.bind(null, language, terms, modeFilter),
  );
  const narrowed = terms.length > 0 || modeFilter !== "all";
  const modeFilters = modeFilterOptions(messages);
  useSurfacePlace({
    page: "access",
    search: { words: search, write: setSearch },
    filter: namedFilter(
      modeFilters.map((item) => item.value),
      "all",
      modeFilter,
      setModeFilter,
    ),
  });
  return (
    <section
      className="access35-section"
      aria-labelledby="access35-capabilities-title"
    >
      <div className="access35-section-heading">
        <h2 id="access35-capabilities-title">{messages.actions.title}</h2>
        {canManage ? (
          <button
            type="button"
            className="connection-primary-action"
            disabled={props.busy}
            onClick={props.applyDefaults}
          >
            {messages.applyRecommended}
          </button>
        ) : null}
      </div>
      {props.view.capabilities.length === 0 ? (
        <div className="access35-empty">
          <h3>{messages.actions.none}</h3>
        </div>
      ) : (
        <div className="access35-system-filters">
          <input
            type="search"
            aria-label={messages.actions.find}
            value={search}
            onChange={changeSearch.bind(null, setSearch)}
            placeholder={messages.actions.placeholder}
          />
          <Select.Root
            items={modeFilters}
            value={modeFilter}
            onValueChange={changeModeFilter.bind(null, setModeFilter)}
          >
            <Select.Trigger aria-label={messages.actions.show}>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{modeFilters.map(renderModeOption)}</Select.Popup>
          </Select.Root>
        </div>
      )}
      {narrowed ? (
        <p className="access35-result-count" role="status">
          {matching.length === 0
            ? messages.actions.noMatch
            : messages.actions.count(
                matching.length,
                props.view.capabilities.length,
              )}
        </p>
      ) : null}
      <div className="access35-capability-groups">
        {groupCapabilities(matching).map(
          renderCapabilityGroup.bind(
            null,
            language,
            props.busy,
            props.integrationsPath,
            props.changeMode,
          ),
        )}
      </div>
    </section>
  );
}

type ModeFilter = "all" | AccessControlCapabilityView["mode"];

function modeFilterOptions(
  messages: AccessMessages,
): readonly Readonly<{ value: ModeFilter; label: string }>[] {
  return [
    { value: "all", label: messages.actions.all },
    { value: "enabled", label: modeLabel("enabled") },
    { value: "approval_required", label: modeLabel("approval_required") },
    { value: "disabled", label: modeLabel("disabled") },
  ];
}

function searchTerms(search: string): readonly string[] {
  return search.toLowerCase().split(/\s+/u).filter(isNotEmpty);
}

function isNotEmpty(term: string): boolean {
  return term.length > 0;
}

/**
 * Each term must be in the action's name, description, group or provider, as
 * the person reads them. The row does not show the description; the search
 * still reads it.
 */
function matchesCapability(
  language: Language,
  terms: readonly string[],
  modeFilter: ModeFilter,
  capability: AccessControlCapabilityView,
): boolean {
  if (modeFilter !== "all" && capability.mode !== modeFilter) return false;
  const text = [
    CAPABILITY_TEXTS.in(language, capability.definition.label),
    CAPABILITY_TEXTS.in(language, capability.definition.description),
    capability.definition.capabilityId,
    categoryLabel(capability.definition.category),
    providerDependencyLabel(capability.definition.providerDependency),
  ]
    .join(" ")
    .toLowerCase();
  return terms.every(isIn.bind(null, text));
}

function isIn(text: string, term: string): boolean {
  return text.includes(term);
}

function changeSearch(
  change: (value: string) => void,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  change(event.currentTarget.value);
}

function changeModeFilter(
  change: (value: ModeFilter) => void,
  value: string | null,
): void {
  if (
    value === "all" ||
    value === "enabled" ||
    value === "approval_required" ||
    value === "disabled"
  )
    change(value);
}

function renderCapability(
  language: Language,
  busy: boolean,
  integrationsPath: string | null,
  changeMode: (
    capability: AccessControlCapabilityView,
    mode: AccessControlCapabilityView["mode"],
  ) => void,
  capability: AccessControlCapabilityView,
): React.ReactNode {
  const modes = capabilityModeOptions(capability);
  // The server words the name and the description (`CAPABILITY_TEXTS`).
  const label = CAPABILITY_TEXTS.in(language, capability.definition.label);
  const description = CAPABILITY_TEXTS.in(
    language,
    capability.definition.description,
  );
  return (
    <li
      className="access35-action-row"
      key={`${capability.definition.capabilityId}@${capability.definition.capabilityVersion}`}
    >
      {/* The row shows the name; the description stays on hover and for
          screen readers, because it can carry a limit of the action. */}
      <div className="access35-action-text" title={description}>
        <h4>{label}</h4>
        <span id={descriptionId(capability)} className="visually-hidden">
          {description}
        </span>
        <small>{capabilityMeta(capability)}</small>
        {renderCapabilityNote(integrationsPath, capability)}
      </div>
      {capability.actions.kind === "change_capability_mode" ? (
        <Select.Root
          items={modes}
          value={capability.mode}
          disabled={busy}
          onValueChange={changeCapabilityMode.bind(
            null,
            changeMode,
            capability,
          )}
        >
          <Select.Trigger
            aria-label={accessMessages().actions.modeFor(label)}
            aria-describedby={descriptionId(capability)}
          >
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{modes.map(renderModeOption)}</Select.Popup>
        </Select.Root>
      ) : (
        <p className="access35-mode-readonly">{modeLabel(capability.mode)}</p>
      )}
    </li>
  );
}

/** What the action does, what it needs and who has it, in one quiet line. */
function capabilityMeta(capability: AccessControlCapabilityView): string {
  const messages = accessMessages();
  const { definition, activeGrantCount, availability } = capability;
  const parts = [riskLabel(definition.risk)];
  if (definition.providerDependency.kind !== "none")
    parts.push(
      messages.actions.uses(
        providerDependencyLabel(definition.providerDependency),
      ),
    );
  if (activeGrantCount > 0) parts.push(messages.sharedWith(activeGrantCount));
  if (availability !== "available") parts.push(availabilityLabel(availability));
  return parts.join(" · ");
}

function renderCapabilityNote(
  integrationsPath: string | null,
  capability: AccessControlCapabilityView,
): React.ReactNode {
  const messages = accessMessages();
  if (capability.mode === "disabled" && capability.activeGrantCount > 0) {
    return (
      <p className="access35-note">
        <CircleAlert aria-hidden="true" size={17} />{" "}
        {messages.actions.offForShares}
      </p>
    );
  }
  if (
    capability.availability !== "unavailable" ||
    capability.definition.providerDependency.kind === "none"
  )
    return null;
  const dependency = providerDependencyLabel(
    capability.definition.providerDependency,
  );
  return (
    <p className="access35-note">
      <CircleAlert aria-hidden="true" size={17} />
      {integrationsPath === null ? (
        messages.actions.needsConnected(dependency)
      ) : (
        <>
          {messages.actions.needsConnected(dependency)}{" "}
          <Link
            to={connectIntegrationHref(
              integrationsPath,
              capability.definition.providerDependency,
            )}
          >
            {messages.connectInIntegrations}
          </Link>
        </>
      )}
    </p>
  );
}

type CapabilityGroup = Readonly<{
  category: string;
  capabilities: readonly AccessControlCapabilityView[];
}>;

function groupCapabilities(
  capabilities: readonly AccessControlCapabilityView[],
): readonly CapabilityGroup[] {
  const categories = new Map<string, AccessControlCapabilityView[]>();
  for (const capability of capabilities) {
    const existing = categories.get(capability.definition.category);
    if (existing === undefined)
      categories.set(capability.definition.category, [capability]);
    else existing.push(capability);
  }
  const groups: CapabilityGroup[] = [];
  for (const [category, grouped] of categories)
    groups.push({ category, capabilities: grouped });
  return groups;
}

function renderCapabilityGroup(
  language: Language,
  busy: boolean,
  integrationsPath: string | null,
  changeMode: (
    capability: AccessControlCapabilityView,
    mode: AccessControlCapabilityView["mode"],
  ) => void,
  group: CapabilityGroup,
): React.ReactNode {
  return (
    <section
      className="access35-capability-group"
      key={group.category}
      aria-labelledby={`access35-category-${group.category}`}
    >
      <h3 id={`access35-category-${group.category}`}>
        {categoryLabel(group.category)}
      </h3>
      <ul className="access35-action-list">
        {group.capabilities.map(
          renderCapability.bind(
            null,
            language,
            busy,
            integrationsPath,
            changeMode,
          ),
        )}
      </ul>
    </section>
  );
}

function capabilityModeOptions(capability: AccessControlCapabilityView) {
  switch (capability.definition.policyModes) {
    case "enabled_disabled":
      return [
        { value: "enabled", label: modeLabel("enabled") },
        { value: "disabled", label: modeLabel("disabled") },
      ];
    case "approval_required_disabled":
      return [
        { value: "approval_required", label: modeLabel("approval_required") },
        { value: "disabled", label: modeLabel("disabled") },
      ];
    case "enabled_approval_required_disabled":
      return [
        { value: "enabled", label: modeLabel("enabled") },
        { value: "approval_required", label: modeLabel("approval_required") },
        { value: "disabled", label: modeLabel("disabled") },
      ];
  }
}

function renderModeOption(
  option: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={option.value} value={option.value}>
      {option.label}
    </Select.Item>
  );
}

function changeCapabilityMode(
  change: (
    capability: AccessControlCapabilityView,
    mode: AccessControlCapabilityView["mode"],
  ) => void,
  capability: AccessControlCapabilityView,
  mode: string | null,
): void {
  if (mode === "enabled" || mode === "approval_required" || mode === "disabled")
    change(capability, mode);
}

function descriptionId(capability: {
  readonly definition: { readonly capabilityId: string };
}): string {
  return `access-action-${capability.definition.capabilityId.replace(/[^a-z0-9_-]/giu, "-")}`;
}

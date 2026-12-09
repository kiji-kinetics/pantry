import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { Link } from "react-router";

import {
  cancelDialog,
  DialogHeading,
  findOption,
  optionItem,
  renderOption,
  syncDialog,
} from "./dialog-elements";
import type {
  AccessControlGrantView,
  AccessControlOption,
  AccessControlSourcePolicyView,
  AccessControlSubjectView,
  AccessControlView,
} from "@kiji-kinetics/control-api/portal/access-models";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { ACCESS_MESSAGES, accessMessages } from "./access-messages";
import { serverLabel } from "./presentation";
import "./data-flow.css";

export type DataFlowCheck =
  | Readonly<{
      kind: "conversation_delivery";
      authority: AccessControlOption;
      destination: AccessControlOption;
    }>
  | Readonly<{
      kind: "tool_effect";
      authority: AccessControlOption;
      targetGrant: AccessControlGrantView;
    }>
  | Readonly<{
      kind: "context_read";
      authority: AccessControlOption;
      caseOption: AccessControlOption;
    }>;

type DataFlowCheckKind = DataFlowCheck["kind"];

const CHECK_KINDS: readonly DataFlowCheckKind[] = [
  "conversation_delivery",
  "tool_effect",
  "context_read",
];

export function SourcePolicyListView(
  props: Readonly<{
    view: AccessControlView;
    accessPath: string;
    selectedSourceRefs: ReadonlySet<string>;
    toggleSource: (source: AccessControlSourcePolicyView) => void;
    checkSource: (source: AccessControlSourcePolicyView) => void;
    loadMore: () => void;
    loadingMore: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES).flow;
  return (
    <section
      className="access35-section"
      aria-labelledby="access35-sources-title"
    >
      <h2 id="access35-sources-title">{messages.canShare}</h2>
      {props.view.sourceFlowPolicies.items.length === 0 ? (
        <div className="access35-empty">
          <h3>{messages.noSources}</h3>
          <Link className="access35-empty-action" to={props.accessPath}>
            {messages.goToAccess}
          </Link>
        </div>
      ) : (
        <ul className="access35-action-list">
          {props.view.sourceFlowPolicies.items.map(
            renderSource.bind(
              null,
              props.selectedSourceRefs,
              props.toggleSource,
              props.checkSource,
            ),
          )}
        </ul>
      )}
      {props.view.sourceFlowPolicies.nextCursor === null ? null : (
        <button
          type="button"
          className="secondary access35-load-more"
          disabled={props.loadingMore}
          onClick={props.loadMore}
        >
          {props.loadingMore ? messages.loadingMore : messages.loadMore}
        </button>
      )}
    </section>
  );
}

export function DestinationCheckDialog(
  props: Readonly<{
    open: boolean;
    busy: boolean;
    sources: readonly AccessControlSourcePolicyView[];
    authorities: readonly AccessControlOption[];
    destinations: readonly AccessControlOption[];
    targetGrants: readonly AccessControlGrantView[];
    cases: readonly AccessControlOption[];
    close: () => void;
    submit: (check: DataFlowCheck) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const words = messages.flow;
  const common = useMessages(COMMON_MESSAGES);
  const checkKinds = CHECK_KINDS.map((value) => ({
    value,
    label: words.kinds[value],
  }));
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [checkKind, setCheckKind] = React.useState<DataFlowCheckKind>(
    "conversation_delivery",
  );
  const [authorityRef, setAuthorityRef] = React.useState("");
  const [targetRef, setTargetRef] = React.useState("");
  React.useEffect(syncDialog.bind(null, dialog, props.open), [props.open]);
  return (
    <dialog
      className="access35-dialog"
      ref={dialog}
      aria-labelledby="access35-data-flow-dialog-title"
      onCancel={cancelDialog.bind(null, props.close)}
    >
      <form
        method="dialog"
        onSubmit={submitDataFlowCheck.bind(
          null,
          props,
          checkKind,
          authorityRef,
          targetRef,
        )}
      >
        <DialogHeading
          id="access35-data-flow-dialog-title"
          title={messages.checkDestination}
          close={props.close}
        />
        <p>{words.evaluate}</p>
        <ul className="access35-selected-sources">
          {props.sources.map(renderSelectedSource)}
        </ul>
        <label htmlFor="access35-check-kind">{words.question}</label>
        <Select.Root
          required
          items={checkKinds}
          value={checkKind}
          onValueChange={changeCheckKind.bind(null, setCheckKind, setTargetRef)}
        >
          <Select.Trigger id="access35-check-kind" autoFocus>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {checkKinds.map((item) => (
              <Select.Item
                key={item.value}
                value={item.value}
                disabled={
                  item.value === "context_read" && props.sources.length !== 1
                }
              >
                {item.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
        <label htmlFor="access35-authority">{words.whoUses}</label>
        <Select.Root
          required
          items={props.authorities.map(optionItem)}
          value={authorityRef === "" ? null : authorityRef}
          onValueChange={(value) => setAuthorityRef(value ?? "")}
        >
          <Select.Trigger id="access35-authority">
            <Select.Value placeholder={words.selectSubject} />
          </Select.Trigger>
          <Select.Popup>{props.authorities.map(renderOption)}</Select.Popup>
        </Select.Root>
        <DataFlowTargetField
          checkKind={checkKind}
          targetRef={targetRef}
          destinations={props.destinations}
          targetGrants={props.targetGrants}
          cases={props.cases}
          change={setTargetRef}
        />
        <div className="access35-dialog-actions">
          <button type="button" className="secondary" onClick={props.close}>
            {common.cancel}
          </button>
          <button type="submit" disabled={props.busy}>
            {props.busy ? words.checking : words.check}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function DataFlowTargetField(
  props: Readonly<{
    checkKind: DataFlowCheckKind;
    targetRef: string;
    destinations: readonly AccessControlOption[];
    targetGrants: readonly AccessControlGrantView[];
    cases: readonly AccessControlOption[];
    change: React.Dispatch<React.SetStateAction<string>>;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const words = messages.flow;
  switch (props.checkKind) {
    case "conversation_delivery":
      return (
        <>
          <label htmlFor="access35-check-target">{words.destination}</label>
          <Select.Root
            required
            items={props.destinations.map(optionItem)}
            value={props.targetRef === "" ? null : props.targetRef}
            onValueChange={(value) => props.change(value ?? "")}
          >
            <Select.Trigger id="access35-check-target">
              <Select.Value placeholder={words.selectDestination} />
            </Select.Trigger>
            <Select.Popup>
              {props.destinations.map(renderOption)}
            </Select.Popup>
          </Select.Root>
        </>
      );
    case "tool_effect":
      return (
        <>
          <label htmlFor="access35-check-target">{words.toolEffect}</label>
          <Select.Root
            required
            items={props.targetGrants.map(targetGrantItem)}
            value={props.targetRef === "" ? null : props.targetRef}
            onValueChange={(value) => props.change(value ?? "")}
          >
            <Select.Trigger id="access35-check-target">
              <Select.Value placeholder={words.selectTarget} />
            </Select.Trigger>
            <Select.Popup>
              {props.targetGrants.map(renderTargetGrantOption)}
            </Select.Popup>
          </Select.Root>
        </>
      );
    case "context_read":
      return (
        <>
          <label htmlFor="access35-check-target">{messages.case}</label>
          <Select.Root
            required
            items={props.cases.map(optionItem)}
            value={props.targetRef === "" ? null : props.targetRef}
            onValueChange={(value) => props.change(value ?? "")}
          >
            <Select.Trigger id="access35-check-target">
              <Select.Value placeholder={messages.selectCurrentCase} />
            </Select.Trigger>
            <Select.Popup>{props.cases.map(renderOption)}</Select.Popup>
          </Select.Root>
        </>
      );
  }
}

/**
 * A source is one row: its name, one quiet line (account, action, readers,
 * and "Unavailable" when it is), "Include" for the combined check and
 * "Check destination".
 */
function renderSource(
  selected: ReadonlySet<string>,
  toggle: (source: AccessControlSourcePolicyView) => void,
  check: (source: AccessControlSourcePolicyView) => void,
  source: AccessControlSourcePolicyView,
): React.ReactNode {
  const messages = accessMessages();
  const words = messages.flow;
  const readers =
    source.readers.length === 0
      ? words.noReaders
      : words.readers(
          source.readers.map(subjectLabel).join(messages.listSeparator),
        );
  const meta = [
    source.owner.label,
    serverLabel(source.capability.label, portalLanguage()),
    readers,
  ];
  if (source.availability.kind !== "available")
    meta.push(COMMON_MESSAGES[portalLanguage()].unavailable);
  return (
    <li className="access35-action-row" key={source.sourceRefId}>
      <div className="access35-action-text">
        <h3>{source.resourceLabel}</h3>
        <small>{meta.join(" · ")}</small>
      </div>
      <div className="access35-source-actions">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={selected.has(source.sourceRefId)}
            onChange={toggle.bind(null, source)}
            aria-label={words.includeSource(source.resourceLabel)}
          />
          <span aria-hidden="true">{words.include}</span>
        </label>
        <button
          type="button"
          className="secondary"
          onClick={check.bind(null, source)}
        >
          {messages.checkDestination}
        </button>
      </div>
    </li>
  );
}

function submitDataFlowCheck(
  props: Parameters<typeof DestinationCheckDialog>[0],
  checkKind: DataFlowCheckKind,
  authorityRef: string,
  targetRef: string,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const authority = findOption(props.authorities, authorityRef);
  if (authority === null) return;
  switch (checkKind) {
    case "conversation_delivery": {
      const destination = findOption(props.destinations, targetRef);
      if (destination !== null)
        props.submit({ kind: checkKind, authority, destination });
      return;
    }
    case "tool_effect": {
      const targetGrant = findTargetGrant(props.targetGrants, targetRef);
      if (targetGrant !== null)
        props.submit({ kind: checkKind, authority, targetGrant });
      return;
    }
    case "context_read": {
      const caseOption = findOption(props.cases, targetRef);
      if (caseOption !== null && props.sources.length === 1)
        props.submit({ kind: checkKind, authority, caseOption });
      return;
    }
  }
}

function changeCheckKind(
  setKind: React.Dispatch<React.SetStateAction<DataFlowCheckKind>>,
  setTarget: React.Dispatch<React.SetStateAction<string>>,
  kind: string | null,
): void {
  if (
    kind !== "conversation_delivery" &&
    kind !== "tool_effect" &&
    kind !== "context_read"
  )
    return;
  setKind(kind);
  setTarget("");
}

function findTargetGrant(
  grants: readonly AccessControlGrantView[],
  refId: string,
): AccessControlGrantView | null {
  for (const grant of grants) {
    if (targetGrantValue(grant) === refId) return grant;
  }
  return null;
}

function targetGrantItem(
  grant: AccessControlGrantView,
): Readonly<{ value: string; label: string }> {
  return {
    value: targetGrantValue(grant),
    label: targetGrantText(grant),
  };
}

function renderTargetGrantOption(
  grant: AccessControlGrantView,
): React.ReactNode {
  return (
    <Select.Item
      key={targetGrantValue(grant)}
      value={targetGrantValue(grant)}
      disabled={grant.lifecycle.kind !== "active"}
    >
      {targetGrantText(grant)}
    </Select.Item>
  );
}

/** A grant's action and resource, which the server words, in the language. */
function targetGrantText(grant: AccessControlGrantView): string {
  const language = portalLanguage();
  return `${serverLabel(grant.capability.label, language)} · ${serverLabel(grant.resource.label, language)}`;
}

function targetGrantValue(grant: AccessControlGrantView): string {
  return `${grant.grantId}:${grant.revision}`;
}

function renderSelectedSource(
  source: AccessControlSourcePolicyView,
): React.ReactNode {
  return (
    <li key={source.sourceRefId}>
      {source.resourceLabel} · {source.owner.label}
    </li>
  );
}

function subjectLabel(subject: AccessControlSubjectView): string {
  return serverLabel(subject.label, portalLanguage());
}

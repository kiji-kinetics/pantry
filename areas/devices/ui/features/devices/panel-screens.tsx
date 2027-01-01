import React from "react";
import { Button, ConfirmDialog, useMutation } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { isScreenCode } from "@kiji-kinetics/control-api/portal/screen-pairing";
import type {
  Panel,
  PanelWorkspace,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { changePanel } from "./requests";
import { dateTime } from "./status";
import { PANEL_MESSAGES } from "./panel-messages";

type Decision =
  | { kind: "publish"; panel: Panel; draft: number }
  | { kind: "remove"; panel: Panel };
function progress(panel: Panel, words: typeof PANEL_MESSAGES.en) {
  if (!panel.revision) return words.waiting;
  if (panel.applied === panel.revision)
    return words.applied + " · v" + panel.applied;
  return words.pending + " · v" + panel.revision;
}
function PanelDetails({ panel }: Readonly<{ panel: Panel }>) {
  const words = useMessages(PANEL_MESSAGES);
  const { contact } = panel;
  return (
    <div className="panel-details">
      <strong>{panel.name}</strong> <code>{panel.id.slice(-6)}</code>
      {contact.kind === "never" ? (
        <small>{words.noContact}</small>
      ) : (
        <small>
          <b data-contact={contact.kind}>
            {contact.kind === "online" ? words.connected : words.offline}
          </b>
          {" · "}
          {words.lastContact(dateTime(contact.at))}
          {" · "}
          {contact.firmware
            ? words.firmware(contact.firmware)
            : words.unknownVersion}
        </small>
      )}
    </div>
  );
}

type Rename = Readonly<{ panel: Panel; name: string }>;

export function PanelScreens(
  props: Readonly<{
    organisationId: string;
    workspace: PanelWorkspace;
    publishable: boolean;
    admin: boolean;
    reload: () => Promise<void>;
  }>,
) {
  const words = useMessages(PANEL_MESSAGES);
  const language = useLanguage();
  const [name, setName] = React.useState("");
  const [code, setCode] = React.useState("");
  const [rename, setRename] = React.useState<Rename | null>(null);
  const [decision, setDecision] = React.useState<Decision | null>(null);
  const mutation = useMutation(
    changePanel.bind(null, props.organisationId),
    props.reload,
  );
  const state = mutation.state("panel");
  const playerUrl = new URL("/tv?panel", location.origin).href;
  const { panels, draft } = props.workspace;
  const { layoutId, revision } = draft;
  const confirm = async () => {
    if (!decision) return;
    const { panel } = decision;
    setDecision(null);
    if (decision.kind === "remove")
      await mutation.run("panel", { kind: "remove", id: panel.id });
    else
      await mutation.run("panel", {
        kind: "publish",
        id: panel.id,
        layoutId,
        draft: decision.draft,
        expected: panel.revision,
      });
  };
  return (
    <section className="panel-pairing">
      <div className="panel-toolbar">
        <h3>{words.screens}</h3>
        <Button variant="link" onClick={() => void props.reload()}>
          {words.refresh}
        </Button>
      </div>
      {props.admin ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const result = await mutation.run("panel", {
              kind: "pair",
              name: name.trim(),
              code,
            });
            if (result.kind === "done") {
              setCode("");
              setName("");
            }
          }}
        >
          <p>
            {words.openPlayer}{" "}
            <a href={playerUrl} target="_blank" rel="noreferrer">
              {playerUrl}
            </a>
          </p>
          <label className="panel-field">
            {words.name}
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={64}
              required
            />
          </label>
          <label className="panel-field">
            {words.code}
            <input
              value={code}
              onChange={(event) =>
                setCode(event.target.value.toUpperCase().replace(/\s/g, ""))
              }
              maxLength={6}
              autoComplete="off"
              required
            />
          </label>
          <Button
            type="submit"
            disabled={mutation.busy || !name.trim() || !isScreenCode(code)}
          >
            {words.pair}
          </Button>
        </form>
      ) : null}
      {state.kind === "failed" ? (
        <p role="alert">
          {operationRefusalWords(state.error)?.[language] ?? words.failure}
        </p>
      ) : null}
      {panels.map((panel) => (
        <div className="panel-release" key={panel.id}>
          <PanelDetails panel={panel} />
          <span>{progress(panel, words)}</span>
          {panel.assignment ? (
            <span>
              {
                props.workspace.layouts.find(
                  (layout) => layout.layoutId === panel.assignment?.layoutId,
                )?.name
              }{" "}
              · {words.draft} v{panel.assignment.draft}
            </span>
          ) : null}
          {props.admin && rename?.panel.id === panel.id ? (
            <form
              className="panel-rename"
              onSubmit={async (event) => {
                event.preventDefault();
                const result = await mutation.run("panel", {
                  kind: "rename",
                  id: panel.id,
                  expectedName: rename.panel.name,
                  name: rename.name.trim(),
                });
                if (result.kind === "done") setRename(null);
              }}
            >
              <label className="panel-field">
                {words.name}
                <input
                  required
                  maxLength={64}
                  value={rename.name}
                  onChange={(event) =>
                    setRename({ panel: rename.panel, name: event.target.value })
                  }
                />
              </label>
              <Button
                type="submit"
                disabled={
                  mutation.busy ||
                  !rename.name.trim() ||
                  rename.name.trim() === rename.panel.name
                }
              >
                {words.saveName}
              </Button>
              <Button disabled={mutation.busy} onClick={() => setRename(null)}>
                {words.cancelName}
              </Button>
            </form>
          ) : props.admin ? (
            <>
              <Button
                disabled={mutation.busy || panel.identifyUntil > Date.now()}
                onClick={() =>
                  void mutation.run("panel", { kind: "identify", id: panel.id })
                }
              >
                {panel.identifyUntil > Date.now()
                  ? words.identifying
                  : words.identify}
              </Button>
              <Button
                variant="link"
                disabled={mutation.busy}
                onClick={() => setRename({ panel, name: panel.name })}
              >
                {words.rename}
              </Button>
              <Button
                variant="link"
                disabled={mutation.busy}
                onClick={() => setDecision({ kind: "remove", panel })}
              >
                {words.removePanel}
              </Button>
              <Button
                variant="primary"
                disabled={
                  mutation.busy ||
                  !props.publishable ||
                  (panel.assignment?.layoutId === layoutId &&
                    panel.assignment.draft === revision)
                }
                onClick={() =>
                  setDecision({ kind: "publish", panel, draft: revision })
                }
              >
                {words.publish}
              </Button>
            </>
          ) : null}
        </div>
      ))}
      {!panels.length ? <p>{words.none}</p> : null}
      {decision ? (
        <ConfirmDialog
          open
          question={
            decision.kind === "publish" ? words.publish : words.removePanel
          }
          consequence={
            decision.kind === "publish"
              ? words.send(decision.panel.name, draft.name, decision.draft)
              : words.revoke(decision.panel.name)
          }
          confirmLabel={
            decision.kind === "publish" ? words.publish : words.removePanel
          }
          busy={mutation.busy}
          onConfirm={confirm}
          close={() => setDecision(null)}
        />
      ) : null}
    </section>
  );
}

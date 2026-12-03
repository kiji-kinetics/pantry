import React from "react";
import { changeDraftSharedThread, readDraftSharedThread } from "./requests";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { DESCRIPTION_DRAFT_MESSAGES } from "./description-draft-messages";

type SharedThreadState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; threadUrl: string | null }>
  | Readonly<{ kind: "saving"; threadUrl: string | null }>
  | Readonly<{ kind: "failed"; threadUrl: string | null; message: string }>;

export function SlackThreadControl(props: Readonly<{
  path: string;
  description: string;
}>): React.ReactNode {
  const [state, setState] = React.useState<SharedThreadState>({ kind: "loading" });
  const id = React.useId();
  const text = useMessages(DESCRIPTION_DRAFT_MESSAGES).slack;
  React.useEffect(loadSharedThread.bind(null, props.path, setState), [props.path]);
  if (state.kind === "loading") return <p>{text.loading}</p>;
  return <section className="description-draft-reference collaboration-slack-thread" aria-label={text.label}>
    {state.threadUrl !== null
      ? <p><a href={state.threadUrl} target="_blank" rel="noreferrer">{text.connected}</a></p>
      : null}
    <details>
      <summary>{state.threadUrl === null ? text.connect : text.change}</summary>
      <p>{props.description}</p>
      <form className="stacked-form" onSubmit={saveSharedThread.bind(null, props.path, state.threadUrl, setState)}>
        <label htmlFor={id}>{text.link}</label>
        <input
          id={id}
          name="threadUrl"
          type="url"
          defaultValue={state.threadUrl ?? ""}
          placeholder="https://your-workspace.slack.com/archives/…"
        />
        <div className="description-draft-editor-footer">
          <button type="submit" name="action" value="connect" disabled={state.kind === "saving"}>
            {text.connectAndShare}
          </button>
          {state.threadUrl !== null
            ? <button type="submit" name="action" value="disconnect" className="secondary" disabled={state.kind === "saving"}>
                {text.disconnect}
              </button>
            : null}
        </div>
        {state.kind === "failed" ? <p>{state.message}</p> : null}
      </form>
    </details>
  </section>;
}

function loadSharedThread(
  path: string,
  setState: React.Dispatch<React.SetStateAction<SharedThreadState>>,
): () => void {
  const request = { active: true, setState };
  void readSharedThread(path, request);
  return cancelSharedThreadRead.bind(null, request);
}

function cancelSharedThreadRead(request: { active: boolean }): void {
  request.active = false;
}

async function readSharedThread(
  path: string,
  request: { active: boolean; setState: React.Dispatch<React.SetStateAction<SharedThreadState>> },
): Promise<void> {
  try {
    const threadUrl = await readDraftSharedThread(path);
    if (request.active) request.setState({ kind: "ready", threadUrl });
  } catch {
    if (request.active) {
      request.setState({
        kind: "failed",
        threadUrl: null,
        message: slackText().needsAdmin,
      });
    }
  }
}

async function saveSharedThread(
  path: string,
  threadUrl: string | null,
  setState: React.Dispatch<React.SetStateAction<SharedThreadState>>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
  const disconnect = submitter instanceof HTMLButtonElement && submitter.value === "disconnect";
  const link = form.get("threadUrl");
  if (!disconnect && (typeof link !== "string" || link.trim().length === 0)) {
    setState({
      kind: "failed",
      threadUrl,
      message: slackText().paste,
    });
    return;
  }
  setState({ kind: "saving", threadUrl });
  try {
    const saved = await changeDraftSharedThread(
      path,
      disconnect ? null : typeof link === "string" ? link.trim() : "",
    );
    setState({ kind: "ready", threadUrl: saved });
  } catch {
    setState({
      kind: "failed",
      threadUrl,
      message: slackText().notSaved,
    });
  }
}

function slackText() {
  return DESCRIPTION_DRAFT_MESSAGES[portalLanguage()].slack;
}

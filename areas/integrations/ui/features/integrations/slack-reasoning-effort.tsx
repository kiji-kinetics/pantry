import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  isSlackReasoningEffort,
  SLACK_REASONING_EFFORTS,
  parseSlackReasoningEffortView,
  type SlackReasoningEffort,
} from "@kiji-kinetics/control-api";

import { controlMutation, controlRead } from "@kiji-kinetics/control/portal/control-client";
import { inferencePath } from "@kiji-kinetics/control/portal/control-paths";
import { StatusChip } from "@kiji-kinetics/ui/page-components";
import { effortDescription, effortLabel } from "@kiji-kinetics/ui/features/chat/effort-labels";
import type { OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";
import { AI_ACCOUNT_MESSAGES } from "./ai-account";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";

const MESSAGES = defineMessages({
  en: {
    title: "Thinking level",
    notRead:
      "Unable to read the thinking level. Close this window and open it again.",
    readOnly: (level: string) =>
      `Slack answers use ${level}. An owner or admin can change it.`,
    standard: "Standard",
    chatKeepsItsOwn: "Each Portal chat keeps its own choice.",
    highTier: "The High tier.",
    lowestLevel: "The lowest level.",
    /** "Standard" in a sentence, when the source's level is the lowest one. */
    standardLevel: "the standard level",
    /** The source's own level by its tier name: "High (standard)". */
    withStandard: (level: string) => `${level} (standard)`,
    saved: (level: string) => `Slack answers now use ${level}.`,
    notSaved: "Could not save the reasoning effort. Try again.",
  },
  ja: {
    title: "推論の深さ",
    notRead:
      "推論の深さを読み込めませんでした。このウィンドウを閉じて、もう一度開いてください。",
    readOnly: (level) =>
      `Slack の回答には ${level} を使います。変更できるのはオーナーか管理者です。`,
    standard: "標準",
    chatKeepsItsOwn: "Portal のチャットは、それぞれ独自の設定を使います。",
    highTier: "「高」のレベルです。",
    lowestLevel: "いちばん低いレベルです。",
    standardLevel: "標準のレベル",
    withStandard: (level) => `${level}（標準）`,
    saved: (level) => `Slack の回答に ${level} を使うようにしました。`,
    notSaved: "推論の深さを保存できませんでした。もう一度お試しください。",
  },
});

type EffortMessages = (typeof MESSAGES)["en"];

/** The inference sources, as the settings page names them. */
type InferenceSourceKind = OrganisationInferenceSelection["kind"];

type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; effort: SlackReasoningEffort | null }>
  | Readonly<{ kind: "failed" }>;

type Notice = Readonly<{ kind: "saved" | "failed"; message: string }>;

/** A choice in the form. "standard" is no choice: the source's own level. */
type Draft = SlackReasoningEffort | "standard";

/**
 * The reasoning effort of Slack answers, in the Slack drawer. Portal chat
 * keeps its own choice in each chat; Slack has one choice for the
 * organisation. The panel reads and saves its own record, so a save does not
 * change the configuration version that the other settings on the page hold.
 */
export function SlackReasoningEffortPanel(props: {
  readonly organisationId: string;
  readonly source: InferenceSourceKind;
  readonly canManage: boolean;
}): React.ReactNode {
  const [state, setState] = React.useState<State>({ kind: "loading" });
  const [draft, setDraft] = React.useState<Draft>("standard");
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const account = useMessages(AI_ACCOUNT_MESSAGES);
  React.useEffect(
    startLoad.bind(null, props.organisationId, setState, setDraft),
    [props.organisationId],
  );

  // ChatGPT answers always use one level, so there is nothing to choose.
  if (props.source === "codex_subscription") return null;
  if (state.kind === "loading") return null;
  if (state.kind === "failed")
    return (
      <div className="integration-setup">
        <h4>{messages.title}</h4>
        <p className="error-text">{messages.notRead}</p>
      </div>
    );
  const saved: Draft = state.effort ?? "standard";
  if (!props.canManage)
    return (
      <div className="integration-setup">
        <h4>{messages.title}</h4>
        <p>{messages.readOnly(draftLabel(messages, saved, props.source))}</p>
      </div>
    );
  return (
    <div className="integration-setup">
      <form
        className="stacked-form"
        onSubmit={saveEffort.bind(null, {
          organisationId: props.organisationId,
          source: props.source,
          draft,
          setState,
          setBusy,
          setNotice,
        })}
      >
        <fieldset
          className="inference-choices"
          disabled={busy}
          aria-describedby="slack-reasoning-effort-help"
        >
          <legend>{messages.title}</legend>
          {renderChoice(account.inUse, saved, draft, setDraft, {
            value: "standard",
            label: messages.standard,
            detail: standardDetail(messages, props.source),
          })}
          {SLACK_REASONING_EFFORTS.map(
            renderEffortChoice.bind(
              null,
              account.inUse,
              saved,
              draft,
              setDraft,
            ),
          )}
        </fieldset>
        <p id="slack-reasoning-effort-help" className="field-hint">
          {messages.chatKeepsItsOwn}
        </p>
        {notice?.kind === "failed" ? (
          <p className="error-text" role="alert">
            {notice.message}
          </p>
        ) : null}
        {draft !== saved ? (
          <div className="connection-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={busy}
            >
              {busy
                ? shared.saving
                : account.use(draftLabel(messages, draft, props.source))}
            </Button>
          </div>
        ) : null}
        <p className="visually-hidden" aria-live="polite">
          {notice?.kind === "saved" ? notice.message : ""}
        </p>
      </form>
    </div>
  );
}

function renderChoice(
  inUse: string,
  saved: Draft,
  draft: Draft,
  setDraft: React.Dispatch<React.SetStateAction<Draft>>,
  choice: Readonly<{ value: Draft; label: string; detail: string }>,
): React.ReactNode {
  return (
    <label key={choice.value}>
      <input
        type="radio"
        name="slackReasoningEffort"
        value={choice.value}
        checked={draft === choice.value}
        onChange={updateDraft.bind(null, setDraft)}
      />
      <span>
        <span className="inference-choice-title">
          <strong>{choice.label}</strong>
          {saved === choice.value ? (
            <StatusChip status={{ kind: "success", label: inUse }} />
          ) : null}
        </span>
        <small>{choice.detail}</small>
      </span>
    </label>
  );
}

function renderEffortChoice(
  inUse: string,
  saved: Draft,
  draft: Draft,
  setDraft: React.Dispatch<React.SetStateAction<Draft>>,
  effort: SlackReasoningEffort,
): React.ReactNode {
  return renderChoice(inUse, saved, draft, setDraft, {
    value: effort,
    label: effortLabel(effort),
    detail: effortDescription(effort, "slack"),
  });
}

function updateDraft(
  setDraft: React.Dispatch<React.SetStateAction<Draft>>,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const value = event.currentTarget.value;
  if (value === "standard" || isSlackReasoningEffort(value)) setDraft(value);
}

/** What "Standard" means for the source, as the platform applies it. */
function standardDetail(
  messages: EffortMessages,
  source: InferenceSourceKind,
): string {
  switch (source) {
    case "claude_oauth":
    case "organisation_anthropic_api_key":
    case "organisation_openai_api_key":
    case "organisation_google_api_key":
    case "codex_subscription":
      return messages.highTier;
    case "pantry_platform":
      return messages.lowestLevel;
  }
}

function draftLabel(
  messages: EffortMessages,
  draft: Draft,
  source: InferenceSourceKind,
): string {
  if (draft !== "standard") return effortLabel(draft);
  return source === "pantry_platform"
    ? messages.standardLevel
    : messages.withStandard(effortLabel("high"));
}

function slackReasoningEffortPath(organisationId: string): string {
  return `${inferencePath(organisationId)}/slack-reasoning-effort`;
}

function startLoad(
  organisationId: string,
  setState: React.Dispatch<React.SetStateAction<State>>,
  setDraft: React.Dispatch<React.SetStateAction<Draft>>,
): () => void {
  const lifetime = { active: true };
  void loadEffort(organisationId, lifetime, setState, setDraft);
  return endLoad.bind(null, lifetime);
}

function endLoad(lifetime: { active: boolean }): void {
  lifetime.active = false;
}

async function loadEffort(
  organisationId: string,
  lifetime: { readonly active: boolean },
  setState: React.Dispatch<React.SetStateAction<State>>,
  setDraft: React.Dispatch<React.SetStateAction<Draft>>,
): Promise<void> {
  try {
    const raw = await controlRead(slackReasoningEffortPath(organisationId));
    const view =
      isRecord(raw) && raw.ok === true
        ? parseSlackReasoningEffortView(raw)
        : null;
    if (view === null) throw new Error("Invalid Slack reasoning effort");
    if (!lifetime.active) return;
    setState({ kind: "ready", effort: view.effort });
    setDraft(view.effort ?? "standard");
  } catch {
    if (lifetime.active) setState({ kind: "failed" });
  }
}

async function saveEffort(
  controls: Readonly<{
    organisationId: string;
    source: InferenceSourceKind;
    draft: Draft;
    setState: React.Dispatch<React.SetStateAction<State>>;
    setBusy: React.Dispatch<React.SetStateAction<boolean>>;
    setNotice: React.Dispatch<React.SetStateAction<Notice | null>>;
  }>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const messages = MESSAGES[portalLanguage()];
  const effort = controls.draft === "standard" ? null : controls.draft;
  controls.setBusy(true);
  controls.setNotice(null);
  try {
    const raw = await controlMutation(
      slackReasoningEffortPath(controls.organisationId),
      "PUT",
      { effort },
    );
    const view =
      isRecord(raw) && raw.ok === true
        ? parseSlackReasoningEffortView(raw)
        : null;
    if (view === null) throw new Error("Invalid Slack reasoning effort");
    controls.setState({ kind: "ready", effort: view.effort });
    controls.setNotice({
      kind: "saved",
      message: messages.saved(
        draftLabel(messages, view.effort ?? "standard", controls.source),
      ),
    });
  } catch {
    controls.setNotice({
      kind: "failed",
      message: messages.notSaved,
    });
  } finally {
    controls.setBusy(false);
  }
}

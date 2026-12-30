import React from "react";
import { Select } from "@kiji-kinetics/ui/select";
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

import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { inferencePath } from "@kiji-kinetics/control/portal/control-paths";
import { effortLabel } from "@kiji-kinetics/ui/features/chat/effort-labels";
import type { OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";

const MESSAGES = defineMessages({
  en: {
    title: "Thinking level",
    notRead:
      "Unable to read the thinking level. Close this window and open it again.",
    readOnly: (level: string) =>
      `Slack answers use ${level}. An owner or admin can change it.`,
    standard: "Standard",
    forSlack: "For answers in Slack.",
    standardLevel: "the standard level",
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
    forSlack: "Slack での回答に使います。",
    standardLevel: "標準のレベル",
    withStandard: (level) => `${level}（標準）`,
    saved: (level) => `Slack の回答に ${level} を使うようにしました。`,
    notSaved: "推論の深さを保存できませんでした。もう一度お試しください。",
  },
});

type EffortMessages = (typeof MESSAGES)["en"];

type InferenceSourceKind = OrganisationInferenceSelection["kind"];

type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; effort: SlackReasoningEffort | null }>
  | Readonly<{ kind: "failed" }>;

type Notice = Readonly<{ kind: "saved" | "failed"; message: string }>;

type Draft = SlackReasoningEffort | "standard";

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
  React.useEffect(
    startLoad.bind(null, props.organisationId, setState, setDraft),
    [props.organisationId],
  );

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
  const items = draftItems(messages, props.source);
  return (
    <div className="integration-setup slack-effort">
      <div className="slack-effort-row">
        <div className="slack-effort-text">
          <h4 id="slack-reasoning-effort-title">{messages.title}</h4>
          <p id="slack-reasoning-effort-help">{messages.forSlack}</p>
        </div>
        <Select.Root
          items={items}
          value={draft}
          disabled={busy}
          onValueChange={(next) => {
            if (next !== "standard" && !isSlackReasoningEffort(next)) return;
            if (next === draft) return;
            setDraft(next);
            void saveEffort({
              organisationId: props.organisationId,
              source: props.source,
              draft: next,
              saved,
              setState,
              setDraft,
              setBusy,
              setNotice,
            });
          }}
        >
          <Select.Trigger
            className="slack-effort-select"
            aria-labelledby="slack-reasoning-effort-title"
            aria-describedby="slack-reasoning-effort-help"
          >
            <Select.Value />
          </Select.Trigger>
          <Select.ItemsPopup items={items} />
        </Select.Root>
      </div>
      {notice?.kind === "failed" ? (
        <p className="error-text" role="alert">
          {notice.message}
        </p>
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {notice?.kind === "saved" ? notice.message : ""}
      </p>
    </div>
  );
}

function draftItems(
  messages: EffortMessages,
  source: InferenceSourceKind,
): readonly Readonly<{ value: Draft; label: string }>[] {
  return [
    {
      value: "standard",
      label:
        source === "pantry_platform"
          ? messages.standard
          : messages.withStandard(effortLabel("high")),
    },
    ...SLACK_REASONING_EFFORTS.map((effort) => ({
      value: effort,
      label: effortLabel(effort),
    })),
  ];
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
    saved: Draft;
    setState: React.Dispatch<React.SetStateAction<State>>;
    setDraft: React.Dispatch<React.SetStateAction<Draft>>;
    setBusy: React.Dispatch<React.SetStateAction<boolean>>;
    setNotice: React.Dispatch<React.SetStateAction<Notice | null>>;
  }>,
): Promise<void> {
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
    controls.setDraft(controls.saved);
    controls.setNotice({
      kind: "failed",
      message: messages.notSaved,
    });
  } finally {
    controls.setBusy(false);
  }
}

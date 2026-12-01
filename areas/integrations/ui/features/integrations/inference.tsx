import React from "react";
import { Button, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { ProviderTile, StatusChip } from "@kiji-kinetics/ui/page-components";
import type {
  IntegrationsPageActions,
  SettingsMutationFeedback,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type {
  OrganisationCodexConnection,
  OrganisationInferenceSelection,
} from "@kiji-kinetics/control-api/portal/settings";
import {
  AI_KEY_SOURCES,
  AI_SOURCES,
  OPENAI_KEY_SOURCE,
  aiKeySource,
  aiSourceState,
  aiSourceStatus,
  type AiConnections,
  type AiKeySource,
  type AiSource,
} from "./ai-account";
import {
  ClaudeConnectionPanel,
  type ClaudeConnectionState,
} from "./claude-connection";
import { CodexConnectionPanel } from "./codex";
import {
  mutationFeedbackMessage,
  renderMutationFeedback,
} from "./settings-support";

type InferencePanelProps = Readonly<{
  claudeState: ClaudeConnectionState;
  setClaudeState: React.Dispatch<React.SetStateAction<ClaudeConnectionState>>;
  organisationId: string;
  connection: OrganisationCodexConnection;
  selection: OrganisationInferenceSelection;
  canManage: boolean;
  canConnect: boolean;
  busy: boolean;
  selectionBusy: boolean;
  actions: IntegrationsPageActions;
  feedback: SettingsMutationFeedback;
}>;

/**
 * The accounts as one list. Each card names its account and the one state it
 * has, and the chosen card holds its own setup. The choice alone saves
 * nothing: a sign-in or the button in the card does.
 */
export function InferenceIntegrationPanel(
  props: InferencePanelProps,
): React.ReactNode {
  const connections: AiConnections = {
    selected: props.selection.kind,
    chatgpt: props.connection,
    claude: props.claudeState,
  };
  const [draft, setDraft] = React.useState<AiSource>(
    startingChoice.bind(null, connections, props.canManage),
  );
  // Feedback from before the last choice belongs to another card.
  const [moved, setMoved] = React.useState(false);
  const [seen, setSeen] = React.useState<SettingsMutationFeedback>(null);
  useSignInSelects(props, draft, {
    claude: knownReady("claude_oauth", connections),
    chatgpt: knownReady("codex_subscription", connections),
  });
  const shown = props.feedback === seen ? null : props.feedback;
  const context: PanelContext = {
    props,
    connections,
    draft,
    moved,
    feedback: shown,
    choose: (source) => {
      setMoved(true);
      setDraft(source);
      setSeen(props.feedback);
    },
  };
  const savedKey = aiKeySource(props.selection.kind);
  if (!props.canManage)
    return (
      <div className="inference-choices">
        {renderSavedCard(context)}
        {/* The ChatGPT setup says itself who can change it. */}
        {props.selection.kind === "codex_subscription" ? null : (
          <p className="field-hint">Only an admin can change the AI account.</p>
        )}
      </div>
    );
  return (
    <fieldset className="inference-choices">
      <legend className="visually-hidden">AI account</legend>
      {renderCard(context, {
        source: "codex_subscription",
        label: AI_SOURCES.codex_subscription.label,
        tile: AI_SOURCES.codex_subscription.tile,
        detail: "Use your ChatGPT plan.",
      })}
      {renderCard(context, {
        source: "claude_oauth",
        label: AI_SOURCES.claude_oauth.label,
        tile: AI_SOURCES.claude_oauth.tile,
        detail: "Use your Claude plan.",
      })}
      {renderCard(context, {
        source: "pantry_platform",
        label: AI_SOURCES.pantry_platform.label,
        tile: AI_SOURCES.pantry_platform.tile,
        detail: "Kiji provides the AI. You need no other account.",
      })}
      {renderCard(context, {
        // One card for the three providers: the setup chooses between them,
        // and the row keeps the state of the saved key.
        source: (aiKeySource(draft) ?? savedKey ?? OPENAI_KEY_SOURCE).kind,
        stateOf: savedKey?.kind,
        label: "API key",
        tile: "api_key",
        detail:
          savedKey === null
            ? "Use your own key from OpenAI, Anthropic or Google."
            : `Your ${savedKey.segment} key is saved.`,
      })}
    </fieldset>
  );
}

type PanelContext = Readonly<{
  props: InferencePanelProps;
  connections: AiConnections;
  draft: AiSource;
  /** The person chose a card since the sheet opened. */
  moved: boolean;
  feedback: SettingsMutationFeedback;
  choose: (source: AiSource) => void;
}>;

type Card = Readonly<{
  source: AiSource;
  /** The source whose state the row shows, when it is another one. */
  stateOf?: AiSource | undefined;
  label: string;
  tile: Parameters<typeof ProviderTile>[0]["provider"];
  detail: string;
}>;

/** A sign-in that still runs is the task; otherwise the saved account is. */
function startingChoice(
  connections: AiConnections,
  canManage: boolean,
): AiSource {
  const open = (["codex_subscription", "claude_oauth"] as const).find(
    (source) => aiSourceState(source, connections) === "signing_in",
  );
  return canManage && open !== undefined ? open : connections.selected;
}

/** Whether a sign-in account works; null while that is not known. */
function knownReady(
  source: AiSource,
  connections: AiConnections,
): boolean | null {
  const state = aiSourceState(source, connections);
  return state === "loading" || state === "unavailable"
    ? null
    : state === "ready";
}

type SignInAccounts = Readonly<{
  claude: boolean | null;
  chatgpt: boolean | null;
}>;

/**
 * The sign-in of the chosen account selects that account, so no second press
 * follows it. Only a change from not connected to connected counts: the choice
 * of an account that was connected before waits for its save button.
 */
function useSignInSelects(
  props: InferencePanelProps,
  draft: AiSource,
  accounts: SignInAccounts,
): void {
  const previous = React.useRef(accounts);
  React.useEffect(
    selectAfterSignIn.bind(null, previous, accounts, draft, props),
    [accounts.claude, accounts.chatgpt],
  );
}

function selectAfterSignIn(
  previous: React.RefObject<SignInAccounts>,
  accounts: SignInAccounts,
  draft: AiSource,
  props: InferencePanelProps,
): void {
  const before = previous.current;
  previous.current = accounts;
  if (!props.canManage || draft === props.selection.kind) return;
  if (draft === "claude_oauth" && before.claude === false && accounts.claude)
    void props.actions.selectSignedInAccount({ kind: "claude_oauth" });
  if (
    draft === "codex_subscription" &&
    before.chatgpt === false &&
    accounts.chatgpt
  )
    void props.actions.selectSignedInAccount({ kind: "codex_subscription" });
}

function renderCard(context: PanelContext, card: Card): React.ReactNode {
  const chosen = context.draft === card.source;
  return (
    <div className="inference-choice">
      <label className="inference-choice-row">
        <input
          type="radio"
          name="aiAccount"
          value={aiKeySource(card.source) === null ? card.source : "api_key"}
          checked={chosen}
          disabled={context.props.selectionBusy}
          onChange={context.choose.bind(null, card.source)}
        />
        {renderIdentity(context, card)}
      </label>
      {chosen ? (
        <ChosenSetup label={card.label} reveal={context.moved}>
          {renderSetup(context)}
        </ChosenSetup>
      ) : null}
    </div>
  );
}

/** A person who cannot change the account sees the saved one, with no list. */
function renderSavedCard(context: PanelContext): React.ReactNode {
  const source = context.props.selection.kind;
  const { label, tile } = AI_SOURCES[source];
  return (
    <div className="inference-choice">
      <div className="inference-choice-row">
        {renderIdentity(context, {
          source,
          label,
          tile,
          detail: "The AI account of this workspace.",
        })}
      </div>
      <div className="inference-choice-setup">
        {renderAccount(context, source)}
      </div>
    </div>
  );
}

function renderIdentity(context: PanelContext, card: Card): React.ReactNode {
  const status = aiSourceStatus(
    card.stateOf ?? card.source,
    context.connections,
  );
  return (
    <>
      <span className="inference-choice-mark" aria-hidden="true">
        <ProviderTile provider={card.tile} label={card.label} />
      </span>
      <span className="inference-choice-text">
        <span className="inference-choice-title">
          <strong>{card.label}</strong>
          {status === null ? null : <StatusChip status={status} />}
        </span>
        <small>{card.detail}</small>
      </span>
    </>
  );
}

/**
 * The setup of a card comes into view when the person chooses the card. The
 * sheet itself opens at its top.
 */
function ChosenSetup(props: {
  readonly label: string;
  readonly reveal: boolean;
  readonly children: React.ReactNode;
}): React.ReactNode {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(revealSetup.bind(null, ref, props.reveal), []);
  return (
    <div
      ref={ref}
      className="inference-choice-setup"
      role="group"
      aria-label={`${props.label} setup`}
    >
      {props.children}
    </div>
  );
}

function revealSetup(
  ref: React.RefObject<HTMLDivElement | null>,
  reveal: boolean,
): void {
  if (reveal) ref.current?.scrollIntoView({ block: "nearest" });
}

function renderSetup(context: PanelContext): React.ReactNode {
  const { props, draft } = context;
  const error = mutationFeedbackMessage(context.feedback, {
    kind: "inference_selection",
  });
  const key = aiKeySource(draft);
  const changed = draft !== props.selection.kind;
  // An account that is not connected has no save button: its sign-in saves
  // the choice.
  const save =
    key === null &&
    changed &&
    aiSourceState(draft, context.connections) === "ready";
  return (
    <>
      {key === null ? null : renderKeyForm(context, key, error)}
      {save ? (
        <form onSubmit={props.actions.saveInferenceSelection}>
          <input type="hidden" name="inferenceSelection" value={draft} />
          <div className="connection-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={props.selectionBusy}
            >
              {props.selectionBusy ? "Saving…" : AI_SOURCES[draft].use}
            </Button>
          </div>
        </form>
      ) : null}
      {error === null || key !== null ? null : (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {renderAccount(context, draft)}
      {changed ? (
        <p className="field-hint">{changeConsequence(props)}</p>
      ) : null}
    </>
  );
}

/** A change away from a key source removes its key (spec FND-04). */
function changeConsequence(props: InferencePanelProps): string {
  const removed = aiKeySource(props.selection.kind);
  return removed === null
    ? "A change applies to new conversations only."
    : `A change applies to new conversations only. It removes the saved ${AI_SOURCES[removed.kind].label}.`;
}

function renderAccount(
  context: PanelContext,
  source: AiSource,
): React.ReactNode {
  const { props } = context;
  if (source === "claude_oauth")
    return (
      <ClaudeConnectionPanel
        organisationId={props.organisationId}
        canManage={props.canManage}
        inUse={props.selection.kind === source}
        state={props.claudeState}
        setState={props.setClaudeState}
      />
    );
  if (source === "codex_subscription")
    return (
      <>
        <CodexConnectionPanel
          connection={props.connection}
          inUse={props.selection.kind === source}
          canConnect={props.canConnect}
          busy={props.busy}
          actions={props.actions}
        />
        {renderMutationFeedback(context.feedback, { kind: "codex_connection" })}
      </>
    );
  return null;
}

function renderKeyForm(
  context: PanelContext,
  key: AiKeySource,
  error: string | null,
): React.ReactNode {
  const { props } = context;
  const changed = key.kind !== props.selection.kind;
  const { label, use } = AI_SOURCES[key.kind];
  const about = [
    key.note,
    `${key.provider} bills you.`,
    changed
      ? "Kiji Pantry does not show the key again."
      : "Enter a new key only to replace it.",
  ];
  return (
    <form
      className="stacked-form"
      onSubmit={props.actions.saveInferenceSelection}
    >
      <input type="hidden" name="inferenceSelection" value={key.kind} />
      <SegmentedChoice
        label="Provider of the API key"
        options={KEY_SEGMENTS}
        value={key.kind}
        disabled={props.selectionBusy}
        onChange={context.choose}
      />
      <label>
        {label}
        <input
          key={key.field}
          type="password"
          name={key.field}
          required
          pattern=".*\S.*"
          title={`Enter the ${label}.`}
          autoComplete="off"
          spellCheck={false}
          disabled={props.selectionBusy}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={
            error === null
              ? "inference-api-key-help"
              : "inference-api-key-help inference-api-key-error"
          }
        />
      </label>
      <p id="inference-api-key-help" className="field-hint">
        {about.filter((text) => text !== null).join(" ")}
      </p>
      {error === null ? null : (
        <p id="inference-api-key-error" className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="connection-actions">
        <Button type="submit" variant="primary" disabled={props.selectionBusy}>
          {props.selectionBusy ? "Saving…" : changed ? use : "Replace key"}
        </Button>
      </div>
    </form>
  );
}

const KEY_SEGMENTS = AI_KEY_SOURCES.map((source) => ({
  value: source.kind,
  label: source.segment,
}));

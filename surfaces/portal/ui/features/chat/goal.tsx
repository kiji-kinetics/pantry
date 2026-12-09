import React from "react";
import { Maximize2, Pause, Play, Target, Trash2, X } from "lucide-react";
import {
  parseChatGoalView,
  type ChatGoalView,
  type ChatGoalCommand,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { errorMessage } from "@kiji-kinetics/std";
import {
  controlRead,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { syncDialog, cancelDialog } from "@kiji-kinetics/ui/dialog";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { chatText } from "./chat-messages";
import "./goal.css";

type GoalStateKind = "active" | "paused" | "budget_limited" | "completed";

const GOAL_MESSAGES = defineMessages({
  en: {
    busy: "Wait for the current turn to finish before setting a goal.",
    cannotEdit: "You cannot set a goal in this chat.",
    noInference:
      "Inference is unavailable. Restore the connection before setting a goal.",
    readFailed: "Could not read the goal. Refresh and try again.",
    savedUnreadable:
      "Could not read the saved goal. Refresh to check its state.",
    changedElsewhere:
      "The saved goal changed. Your edits are preserved. Close and reopen this panel to discard your edits and review the latest goal.",
    goal: "Goal",
    clearGoal: "Clear goal",
    resumeGoal: "Resume goal",
    pauseGoal: "Pause goal",
    editGoal: "Edit goal",
    loadingGoal: "Loading goal…",
    viewOnly: "You can view this goal. You need edit access to change it.",
    noInferenceToStart:
      "Inference is unavailable. Restore the connection before starting or resuming a goal.",
    busyToStart:
      "Wait for the current turn to finish before setting or resuming a goal.",
    progress: "Goal progress",
    tokensOf: (used: string, budget: string) => `${used} of ${budget} tokens`,
    modelTime: (seconds: number) => `${seconds} s of model time`,
    unknownUsage: (count: number) =>
      ` · usage is unknown for ${count} operation${count === 1 ? "" : "s"}, so resume is blocked`,
    objective: "Objective",
    objectivePlaceholder: "Describe what you want done",
    tokenBudget: "Token budget",
    budgetHint:
      "The goal pauses when it reaches the budget. A higher budget keeps a paused goal paused.",
    resume: "Resume",
    pause: "Pause",
    completeGoal: "Complete goal",
    completionEvidence: "Completion evidence",
    evidencePlaceholder: "What shows that the goal is done?",
    confirmCompletion: "Confirm completion",
    setGoal: "Set goal",
    closeEditor: "Close edit goal",
    state: {
      active: "Pursuing goal",
      paused: "Goal paused",
      budget_limited: "Goal budget reached",
      completed: "Goal completed",
    } satisfies Record<GoalStateKind, string>,
  },
  ja: {
    busy: "目標を設定する前に、現在のターンが終わるまでお待ちください。",
    cannotEdit: "このチャットでは目標を設定できません。",
    noInference:
      "推論を利用できません。目標を設定する前に、接続を元に戻してください。",
    readFailed:
      "目標を読み込めませんでした。更新して、もう一度お試しください。",
    savedUnreadable:
      "保存した目標を読み込めませんでした。更新して、状態を確認してください。",
    changedElsewhere:
      "保存された目標が変わりました。編集内容は残っています。編集を破棄して最新の目標を確認するには、このパネルを閉じて開き直してください。",
    goal: "目標",
    clearGoal: "目標を削除",
    resumeGoal: "目標を再開",
    pauseGoal: "目標を一時停止",
    editGoal: "目標を編集",
    loadingGoal: "目標を読み込み中…",
    viewOnly: "この目標は閲覧できます。変更するには編集の権限が必要です。",
    noInferenceToStart:
      "推論を利用できません。目標を開始または再開する前に、接続を元に戻してください。",
    busyToStart:
      "目標を設定または再開する前に、現在のターンが終わるまでお待ちください。",
    progress: "目標の進捗",
    tokensOf: (used, budget) => `${budget}トークン中 ${used}`,
    modelTime: (seconds) => `モデルの処理時間 ${seconds}秒`,
    unknownUsage: (count) =>
      ` · ${count}件の操作の使用量が不明なため、再開できません`,
    objective: "目標の内容",
    objectivePlaceholder: "やってほしいことを説明してください",
    tokenBudget: "トークンの上限",
    budgetHint:
      "上限に達すると、目標は一時停止します。上限を上げても、一時停止中の目標は一時停止のままです。",
    resume: "再開",
    pause: "一時停止",
    completeGoal: "目標を完了",
    completionEvidence: "完了の根拠",
    evidencePlaceholder: "目標が達成されたことを示すものは何ですか？",
    confirmCompletion: "完了を確定",
    setGoal: "目標を設定",
    closeEditor: "目標の編集を閉じる",
    state: {
      active: "目標に取り組み中",
      paused: "目標を一時停止中",
      budget_limited: "目標の上限に到達",
      completed: "目標を達成",
    },
  },
});

type GoalText = (typeof GOAL_MESSAGES)["en"];

/** The goal text in the Portal's language. */
function goalText(): GoalText {
  return GOAL_MESSAGES[portalLanguage()];
}

/** Token budget that `/goal <objective>` uses when the chat has no goal yet. */
export const DEFAULT_GOAL_TOKEN_BUDGET = 1_000_000;

type Props = {
  organisationId: string;
  conversationId: ConversationId;
  observationVersion: number;
  /** A request of this chat runs or starts. */
  busy: boolean;
};
type State = {
  view: ChatGoalView | null;
  error: string | null;
  saving: boolean;
  open: boolean;
  completing: boolean;
};

const GOAL_READ_RETRY_MS = 5_000;

export class ChatGoalControl extends React.Component<Props, State> {
  state: State = {
    view: null,
    error: null,
    saving: false,
    open: false,
    completing: false,
  };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private readonly errorNotice = React.createRef<HTMLParagraphElement>();
  private readonly heading = `chat-goal-${crypto.randomUUID()}`;
  private version = 0;
  private reads = 0;
  private retryTimer: number | null = null;
  private observing = false;
  private editingRevision: number | null = null;

  componentDidMount(): void {
    void this.load("background");
  }
  componentDidUpdate(previous: Props, previousState: State): void {
    syncDialog(this.dialog, this.state.open);
    if (
      this.state.open &&
      this.state.error !== null &&
      previousState.error !== this.state.error
    )
      this.errorNotice.current?.focus();
    if (previous.observationVersion !== this.props.observationVersion)
      void this.observe();
    if (previous.busy && !this.props.busy && this.state.view === null)
      void this.load("background");
  }
  componentWillUnmount(): void {
    this.version += 1;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    syncDialog(this.dialog, false);
  }
  /** Opens the drawer for the current goal. */
  openEditor(): void {
    this.setState({ open: true });
    if (this.state.view === null) void this.load();
  }
  /**
   * Sets the goal from `/goal <objective>`. Keeps the budget of an existing
   * goal. Returns false, with the reason shown, when the goal was not set.
   */
  async startGoal(objective: string): Promise<boolean> {
    const view = this.state.view ?? (await this.load());
    if (view === null) return false;
    const reason = this.startBlocker(view);
    if (reason !== null) {
      this.setState({ error: reason });
      return false;
    }
    const goal = view.goal.kind === "present" ? view.goal.goal : null;
    this.editingRevision = null;
    return this.send({
      kind: "set",
      objective,
      tokenBudget: goal?.tokenBudget ?? DEFAULT_GOAL_TOKEN_BUDGET,
    });
  }
  private startBlocker(view: ChatGoalView): string | null {
    const text = goalText();
    if (!view.canEdit) return text.cannotEdit;
    if (view.support.kind !== "supported") return text.noInference;
    if (view.execution === "busy") return text.busy;
    return null;
  }
  private path(): string {
    return `/v1/control/organisations/${encodeURIComponent(this.props.organisationId)}/chat/conversations/${this.props.conversationId}/goal`;
  }
  private async read(): Promise<ChatGoalView> {
    const view = parseChatGoalView(await controlRead(this.path()));
    if (view === null) throw new Error(goalText().readFailed);
    return view;
  }
  /**
   * The server can refuse this read while a request runs, starts or waits for a
   * person. That is not a failure of the person's request, so a background read
   * then says nothing and reads again. With no request running, every failure
   * shows.
   */
  private async load(
    source: "person" | "background" = "person",
  ): Promise<ChatGoalView | null> {
    const version = ++this.version;
    this.reads += 1;
    if (source === "person") this.setState({ error: null });
    try {
      const view = await this.read();
      if (version !== this.version) return null;
      this.setState({ view, error: null });
      return view;
    } catch (error) {
      if (version !== this.version) return null;
      if (!this.props.busy) this.setState({ error: errorMessage(error) });
      else {
        this.retryRead();
        if (source === "person") this.setState({ error: goalText().busy });
      }
      return null;
    } finally {
      this.reads -= 1;
    }
  }
  private retryRead(): void {
    if (this.retryTimer !== null) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (this.state.view === null && this.reads === 0)
        void this.load("background");
    }, GOAL_READ_RETRY_MS);
  }
  private async observe(): Promise<void> {
    if (this.observing) return;
    if (this.state.view === null) {
      if (this.reads === 0) void this.load("background");
      return;
    }
    this.observing = true;
    const version = this.version;
    try {
      const view = await this.read();
      const current = this.state.view;
      if (
        version === this.version &&
        current !== null &&
        view.goal.revision >= current.goal.revision
      )
        this.setState({ view });
    } catch {
      // The bar keeps the goal that it has, and the next observation reads
      // again.
    } finally {
      this.observing = false;
    }
  }
  private close(): void {
    this.editingRevision = null;
    this.setState({ open: false, completing: false });
  }
  private edit(): void {
    if (this.state.view !== null && this.editingRevision === null)
      this.editingRevision = this.state.view.goal.revision;
  }
  private async send(command: ChatGoalCommand["command"]): Promise<boolean> {
    const view = this.state.view;
    if (view === null) return false;
    const expectedRevision = this.editingRevision ?? view.goal.revision;
    this.editingRevision = expectedRevision;
    const version = ++this.version;
    this.setState({ saving: true, error: null });
    try {
      const csrf = readCookie("pantry_csrf");
      if (csrf === null) throw new Error(chatText().signInAgain.changeGoal);
      const raw = await controlWrite(this.path(), "POST", {
        commandId: crypto.randomUUID(),
        expectedRevision,
        command,
      });
      const saved = parseChatGoalView(raw);
      if (saved === null) throw new Error(goalText().savedUnreadable);
      if (version === this.version) {
        this.editingRevision = null;
        this.setState({ view: saved, saving: false });
      }
      return true;
    } catch (error) {
      let latest = view;
      try {
        latest = await this.read();
      } catch {
        // Keep the last known view; the error below explains the failure.
      }
      if (version === this.version)
        this.setState({
          view: latest,
          saving: false,
          error:
            latest.goal.revision !== view.goal.revision
              ? goalText().changedElsewhere
              : errorMessage(error),
        });
      return false;
    }
  }
  private save(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void this.send({
      kind: "set",
      objective: String(data.get("objective") ?? ""),
      tokenBudget: Number(data.get("budget")),
    }).then(this.closeAfterSave.bind(this));
  }
  private closeAfterSave(saved: boolean): void {
    if (saved) this.setState({ open: false });
  }
  private complete(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void this.send({
      kind: "complete",
      evidence: String(data.get("evidence") ?? ""),
    }).then(this.stopCompletingAfterSave.bind(this));
  }
  private stopCompletingAfterSave(saved: boolean): void {
    if (saved) this.setState({ completing: false });
  }
  private toggleCompleting(): void {
    this.setState({ completing: !this.state.completing });
  }
  private pause(): void {
    void this.send({ kind: "pause" });
  }
  private resume(): void {
    void this.send({ kind: "resume" });
  }
  private clear(): void {
    void this.send({ kind: "clear" });
  }
  private renderBar(
    view: ChatGoalView,
    goal: NonNullable<ReturnType<typeof presentGoal>>,
  ): React.ReactNode {
    const { saving } = this.state;
    const kind = goal.state.kind;
    const canResume = this.canResume(view, goal);
    const text = goalText();
    return (
      <section
        className="chat-goal-bar"
        aria-label={text.goal}
        data-state={kind}
      >
        <Target size={16} aria-hidden="true" />
        <p className="chat-goal-bar-text" title={goal.objective}>
          <strong>{stateLabel(kind)}</strong> <span>{goal.objective}</span>
        </p>
        <span className="chat-goal-bar-usage" role="status">
          {compactTokens(goal.tokensUsed)} / {compactTokens(goal.tokenBudget)}
        </span>
        <button
          type="button"
          aria-label={text.clearGoal}
          title={text.clearGoal}
          disabled={saving || !view.canEdit}
          onClick={this.clear.bind(this)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
        {kind === "paused" || kind === "budget_limited" ? (
          <button
            type="button"
            aria-label={text.resumeGoal}
            title={text.resumeGoal}
            disabled={saving || !canResume}
            onClick={this.resume.bind(this)}
          >
            <Play size={16} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={text.pauseGoal}
            title={text.pauseGoal}
            disabled={saving || !view.canEdit || kind !== "active"}
            onClick={this.pause.bind(this)}
          >
            <Pause size={16} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          aria-label={text.editGoal}
          title={text.editGoal}
          aria-haspopup="dialog"
          onClick={this.openEditor.bind(this)}
        >
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      </section>
    );
  }
  private canResume(
    view: ChatGoalView,
    goal: NonNullable<ReturnType<typeof presentGoal>>,
  ): boolean {
    return (
      this.startBlocker(view) === null &&
      goal.unknownOperations === 0 &&
      goal.tokensUsed < goal.tokenBudget
    );
  }
  private renderDrawer(view: ChatGoalView | null): React.ReactNode {
    const text = goalText();
    if (view === null)
      return this.state.error !== null ? (
        <div className="chat-goal-panel">
          <p
            className="chat-goal-notice"
            data-tone="error"
            role="alert"
            ref={this.errorNotice}
            tabIndex={-1}
          >
            {this.state.error}
          </p>
          <button
            type="button"
            className="secondary"
            onClick={this.load.bind(this, "person")}
          >
            {chatText().tryAgain}
          </button>
        </div>
      ) : (
        <p className="chat-goal-loading" role="status">
          {text.loadingGoal}
        </p>
      );
    const { saving, error } = this.state;
    const goal = presentGoal(view);
    const canStart = this.startBlocker(view) === null;
    const kind = goal?.state.kind ?? null;
    return (
      <div className="chat-goal-panel" aria-busy={saving}>
        {error !== null ? (
          <p
            className="chat-goal-notice"
            data-tone="error"
            role="alert"
            ref={this.errorNotice}
            tabIndex={-1}
          >
            {error}
          </p>
        ) : null}
        {!view.canEdit ? (
          <p className="chat-goal-notice">{text.viewOnly}</p>
        ) : null}
        {view.support.kind !== "supported" ? (
          <p className="chat-goal-notice">{text.noInferenceToStart}</p>
        ) : null}
        {view.execution === "busy" ? (
          <p className="chat-goal-notice">{text.busyToStart}</p>
        ) : null}
        {goal !== null ? (
          <section className="chat-goal-summary" aria-label={text.progress}>
            <div className="chat-goal-summary-row">
              <span className="chat-goal-state" data-state={goal.state.kind}>
                {stateLabel(goal.state.kind)}
              </span>
              <span role="status">
                {text.tokensOf(
                  goal.tokensUsed.toLocaleString(portalLocale()),
                  goal.tokenBudget.toLocaleString(portalLocale()),
                )}
              </span>
            </div>
            <div
              className="chat-goal-meter"
              data-state={goal.state.kind}
              aria-hidden="true"
            >
              <span style={meterStyle(goal.tokensUsed, goal.tokenBudget)} />
            </div>
            <p className="chat-goal-hint">
              {text.modelTime(Math.round(goal.activeTimeMs / 1000))}
              {goal.unknownOperations > 0
                ? text.unknownUsage(goal.unknownOperations)
                : ""}
            </p>
          </section>
        ) : null}
        <form
          key={this.editingRevision ?? view.goal.revision}
          className="chat-goal-form"
          onChange={this.edit.bind(this)}
          onSubmit={this.save.bind(this)}
        >
          <fieldset disabled={saving || !canStart}>
            <label>
              <span id={`${this.heading}-objective`}>{text.objective}</span>
              <textarea
                aria-labelledby={`${this.heading}-objective`}
                name="objective"
                required
                maxLength={4000}
                placeholder={text.objectivePlaceholder}
                defaultValue={goal?.objective ?? ""}
              />
            </label>
            <label>
              <span>{text.tokenBudget}</span>
              <input
                name="budget"
                type="number"
                inputMode="numeric"
                min={1}
                max={4294967295}
                step={1}
                required
                defaultValue={goal?.tokenBudget ?? DEFAULT_GOAL_TOKEN_BUDGET}
              />
            </label>
            <p className="chat-goal-hint">{text.budgetHint}</p>
            <div className="chat-goal-actions">
              {kind === "paused" || kind === "budget_limited" ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={goal === null || !this.canResume(view, goal)}
                  onClick={this.resume.bind(this)}
                >
                  {text.resume}
                </button>
              ) : kind === "active" ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={this.pause.bind(this)}
                >
                  {text.pause}
                </button>
              ) : null}
              <button type="submit" className="chat-goal-primary">
                {chatText().save}
              </button>
            </div>
          </fieldset>
        </form>
        {goal !== null ? (
          <div className="chat-goal-more">
            <div className="chat-goal-more-actions">
              <button
                type="button"
                className="secondary"
                aria-expanded={this.state.completing}
                aria-controls={`${this.heading}-complete`}
                disabled={
                  saving || !view.canEdit || goal.state.kind === "completed"
                }
                onClick={this.toggleCompleting.bind(this)}
              >
                {text.completeGoal}
              </button>
              <button
                type="button"
                className="danger"
                disabled={saving || !view.canEdit}
                onClick={this.clear.bind(this)}
              >
                {text.clearGoal}
              </button>
            </div>
            {this.state.completing && goal.state.kind !== "completed" ? (
              <form
                id={`${this.heading}-complete`}
                className="chat-goal-form"
                onSubmit={this.complete.bind(this)}
              >
                <fieldset disabled={saving || !view.canEdit}>
                  <label>
                    <span id={`${this.heading}-evidence`}>
                      {text.completionEvidence}
                    </span>
                    <textarea
                      aria-labelledby={`${this.heading}-evidence`}
                      name="evidence"
                      required
                      maxLength={4000}
                      placeholder={text.evidencePlaceholder}
                    />
                  </label>
                  <div className="chat-goal-actions">
                    <button type="submit" className="chat-goal-primary">
                      {text.confirmCompletion}
                    </button>
                  </div>
                </fieldset>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }
  private closeFromBackdrop(event: React.MouseEvent<HTMLDialogElement>): void {
    if (event.target === event.currentTarget) this.close();
  }
  render(): React.ReactNode {
    const { view, error, open } = this.state;
    const goal = view === null ? null : presentGoal(view);
    const text = goalText();
    return (
      <>
        {view !== null && goal !== null ? this.renderBar(view, goal) : null}
        {!open && error !== null ? (
          <p className="chat-goal-error" role="alert">
            {error}
            {view === null ? (
              <button type="button" onClick={this.load.bind(this, "person")}>
                {chatText().tryAgain}
              </button>
            ) : null}
          </p>
        ) : null}
        <dialog
          ref={this.dialog}
          className="chat-goal-drawer"
          // A drawer slides in from its edge instead of the modal fade.
          data-own-motion=""
          aria-labelledby={this.heading}
          onClick={this.closeFromBackdrop.bind(this)}
          onCancel={cancelDialog.bind(null, this.close.bind(this))}
        >
          <header className="chat-goal-drawer-header">
            <h2 id={this.heading}>
              {goal === null ? text.setGoal : text.editGoal}
            </h2>
            <button
              type="button"
              className="icon-button"
              aria-label={text.closeEditor}
              onClick={this.close.bind(this)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          {open ? this.renderDrawer(view) : null}
        </dialog>
      </>
    );
  }
}

function meterStyle(used: number, budget: number): React.CSSProperties {
  const share = budget <= 0 ? 1 : Math.min(1, used / budget);
  return { inlineSize: `${Math.max(share * 100, used > 0 ? 2 : 0)}%` };
}

function presentGoal(view: ChatGoalView) {
  if (view.goal.kind !== "present") return null;
  return view.goal.goal.state.kind === "cleared" ? null : view.goal.goal;
}

function stateLabel(kind: string): string {
  const text = goalText();
  switch (kind) {
    case "active":
    case "paused":
    case "budget_limited":
    case "completed":
      return text.state[kind];
    default:
      return text.goal;
  }
}

function compactTokens(tokens: number): string {
  return new Intl.NumberFormat(portalLocale(), {
    notation: "compact",
  }).format(tokens);
}

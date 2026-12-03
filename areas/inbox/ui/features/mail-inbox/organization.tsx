import React from "react";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  parseMailOrganizationView,
  parseMailClassifications,
  parseMailRules,
  type MailClassification,
  type MailRule,
  type MailInboxMessage,
} from "@kiji-kinetics/control-api";
import { mailOrganizationRequest } from "./api";
import { mailRuleLabel } from "./rule-label";
import { inboxText, outcomeText } from "./inbox-messages";

import {
  mailProcessingView,
  processingNotice,
  type MailProcessingState,
} from "./processing-state";

type Props = Readonly<{
  organisationId: string;
  accountId: string;
  canManage: boolean;
  messages: readonly MailInboxMessage[];
  classificationMessageIds: readonly string[];
  onChange: (state: MailProcessingState) => void;
}>;
type State = Readonly<{
  processing: MailProcessingState;
  rules: readonly MailRule[];
  error: string | null;
  consent: boolean;
  preview: readonly MailClassification[];
}>;
const RULES_TEXT = defineMessages({
  en: {
    rule: {
      categorize: {
        title: "Category",
        question: "Which emails belong here?",
        remove: "Remove category",
      },
      prioritize: {
        question: "Which emails are important?",
        remove: "Remove priority rule",
      },
      investigate_supplier_delay: {
        question: "Which supplier delay emails need a reply?",
        remove: "Remove supplier delay rule",
      },
    },
    eightRules:
      "Remove a rule before adding another. Eight rules are supported.",
    finishCriteria:
      "Finish your current criteria before adding the suggested rule.",
    suggestionAdded:
      "Suggested criteria added for review. Check them before publishing.",
    unexpectedRules: "Email rules returned an unexpected response.",
    unexpectedPreview: "Preview returned an unexpected response.",
    previousPage: "Preview finished for the previous page.",
    reloaded: (problem: string) =>
      `${problem} Saved processing settings have been reloaded.`,
    needsRule:
      "Add at least one rule with its matching criteria. Categories also need a name.",
    confirmTypeSafe:
      "Confirm TypeSafe processing before previewing or publishing rules.",
    previewDone:
      "Preview complete. Publishing applies these criteria to future messages.",
    published: "Rules published for future messages.",
    resumed: "Automatic JEV processing resumed for future arrivals.",
    paused: "Automatic JEV processing paused.",
    queued: "These messages are queued for classification.",
    selectedMessage: "Selected message",
    categoryName: "Category name",
    describe: "Describe the emails in your own words",
    inboxRules: "Inbox rules",
    active: " · Active",
    pausedMark: " · Paused",
    managedByAdministrator: "A mailbox administrator manages these rules.",
    intro:
      "Describe categories and priorities in your own words. Preview up to five messages from this page, then publish for future arrivals.",
    connectTypeSafe: "Connect TypeSafe in Integrations to classify emails.",
    historyExpired:
      "Gmail history expired. Pause and resume automatic processing to start with future arrivals, then classify missed messages explicitly.",
    startWith:
      "Start with a suggestion above, or add a category or priority rule.",
    addCategory: "Add category",
    addInvestigation: "Add supplier delay reply rule",
    addPriority: "Add priority rule",
    investigationNote:
      "For matching future arrivals, the mailbox’s assigned agent prepares a reply for your review. No email or acknowledgement is sent. Enable the mailbox’s agent and email processing in Integrations before publishing. While this rule is active, JEV routes new arrivals and Cue automatic replies are suspended. Nonmatching emails remain for you to handle. Preview and Classify this page only classify messages.",
    consent:
      "Allow TypeSafe to process email evidence from this mailbox for these rules.",
    consentInvestigation:
      " Allow the assigned agent to prepare review drafts for matching future arrivals.",
    previewPage: "Preview this page",
    publish: "Publish rules",
    classifyPage: "Classify this page",
    refresh: "Refresh rules",
    counts: (pending: number, failed: number, budgetPaused: number) =>
      `${pending} messages pending · ${failed} unavailable · ${budgetPaused} waiting for the daily budget. Unclassified mail remains in All. Rule changes require a new explicit historical classification. Results are loaded for the displayed messages.`,
    sampleMatches: "Sample matches",
    unavailable: "Email organization is unavailable.",
  },
  ja: {
    rule: {
      categorize: {
        title: "カテゴリ",
        question: "どのメールをここに入れますか？",
        remove: "カテゴリを削除",
      },
      prioritize: {
        question: "どのメールが重要ですか？",
        remove: "優先度のルールを削除",
      },
      investigate_supplier_delay: {
        question: "仕入れ先の遅延に関する、どのメールに返信が必要ですか？",
        remove: "仕入れ先の遅延のルールを削除",
      },
    },
    eightRules:
      "別のルールを追加する前に、ルールを1つ削除してください。ルールは8件まで使えます。",
    finishCriteria: "提案のルールを追加する前に、今の条件を仕上げてください。",
    suggestionAdded:
      "提案の条件を確認用に追加しました。公開する前に確認してください。",
    unexpectedRules: "メールのルールから、予期しない応答がありました。",
    unexpectedPreview: "プレビューから、予期しない応答がありました。",
    previousPage: "前のページのプレビューが終わりました。",
    reloaded: (problem) =>
      `${problem} 保存された処理の設定を読み込み直しました。`,
    needsRule:
      "条件付きのルールを1件以上追加してください。カテゴリには名前も必要です。",
    confirmTypeSafe:
      "ルールをプレビューまたは公開する前に、TypeSafe による処理を確認してください。",
    previewDone:
      "プレビューが終わりました。公開すると、これからのメッセージにこの条件を適用します。",
    published: "これからのメッセージ向けに、ルールを公開しました。",
    resumed: "これから届くメールについて、JEV の自動処理を再開しました。",
    paused: "JEV の自動処理を一時停止しました。",
    queued: "これらのメッセージを、分類の順番待ちに入れました。",
    selectedMessage: "選んだメッセージ",
    categoryName: "カテゴリ名",
    describe: "メールの内容を自分の言葉で説明してください",
    inboxRules: "受信トレイのルール",
    active: " · 有効",
    pausedMark: " · 一時停止中",
    managedByAdministrator:
      "これらのルールは、メールボックスの管理者が管理します。",
    intro:
      "カテゴリと優先度を、自分の言葉で説明してください。このページのメッセージを5件までプレビューしてから、これから届くメール向けに公開します。",
    connectTypeSafe:
      "メールを分類するには、連携で TypeSafe を接続してください。",
    historyExpired:
      "Gmail の履歴の期限が切れました。自動処理を一時停止してから再開すると、これから届くメールから処理を始めます。そのあと、取りこぼしたメッセージを明示的に分類してください。",
    startWith:
      "上の候補から始めるか、カテゴリか優先度のルールを追加してください。",
    addCategory: "カテゴリを追加",
    addInvestigation: "仕入れ先の遅延への返信ルールを追加",
    addPriority: "優先度のルールを追加",
    investigationNote:
      "条件に合うこれからのメールには、メールボックスに割り当てたエージェントが確認用の返信を用意します。メールや受付の返信は送りません。公開する前に、連携でメールボックスのエージェントとメール処理を有効にしてください。このルールが有効な間は、JEV が新しいメールを振り分け、Cue の自動返信は停止します。条件に合わないメールは、あなたが対応します。「このページをプレビュー」と「このページを分類」は、メッセージを分類するだけです。",
    consent:
      "これらのルールのために、TypeSafe がこのメールボックスのメールの内容を処理することを許可します。",
    consentInvestigation:
      "条件に合うこれからのメールについて、割り当てたエージェントが確認用の下書きを用意することを許可します。",
    previewPage: "このページをプレビュー",
    publish: "ルールを公開",
    classifyPage: "このページを分類",
    refresh: "ルールを更新",
    counts: (pending, failed, budgetPaused) =>
      `保留 ${pending}件 · 利用不可 ${failed}件 · 1日の予算待ち ${budgetPaused}件。未分類のメールは「すべて」に残ります。ルールを変えたら、過去のメールをあらためて明示的に分類する必要があります。結果は、表示中のメッセージについて読み込みます。`,
    sampleMatches: "一致したサンプル",
    unavailable: "メールの整理を使えません。",
  },
});

type RulesText = (typeof RULES_TEXT)["en"];

function rulesText(): RulesText {
  return RULES_TEXT[portalLanguage()];
}

/** The words of one kind of rule in the editor. */
function ruleCopy(
  kind: MailRule["kind"],
): Readonly<{ title: string; question: string; remove: string }> {
  const rule = rulesText().rule;
  switch (kind) {
    case "categorize":
      return rule.categorize;
    case "prioritize":
      return { title: inboxText().priority, ...rule.prioritize };
    case "investigate_supplier_delay":
      return {
        title: inboxText().supplierDelayReply,
        ...rule.investigate_supplier_delay,
      };
  }
}
export class MailOrganizationPanel extends React.Component<Props, State> {
  state: State = {
    processing: { kind: "loading" },
    rules: [],
    error: null,
    consent: false,
    preview: [],
  };
  private readRequest: AbortController | null = null;
  private commandRequest: AbortController | null = null;
  private rulesInitialized = false;
  private poll: number | null = null;
  private editor = React.createRef<HTMLElement>();
  componentDidMount(): void {
    void this.load();
  }
  componentWillUnmount(): void {
    this.readRequest?.abort();
    this.commandRequest?.abort();
    if (this.poll !== null) window.clearTimeout(this.poll);
  }
  componentDidUpdate(previous: Props): void {
    if (
      previous.messages.map(messageId).join(",") !==
      this.props.messages.map(messageId).join(",")
    ) {
      this.setState({ preview: [] });
      this.setNotice("");
    }
    if (
      previous.classificationMessageIds.join(",") !==
      this.props.classificationMessageIds.join(",")
    )
      void this.load();
  }
  reviewSuggestedRule(rule: MailRule): void {
    if (this.state.rules.length >= 8) {
      this.setState({
        error: rulesText().eightRules,
      });
      return;
    }
    const rules = parseMailRules([...this.state.rules, rule]);
    if (rules === null) {
      this.setState({
        error: rulesText().finishCriteria,
      });
      return;
    }
    this.setState(
      {
        rules,
        preview: [],
        consent: false,
      },
      this.focusSuggestedRule,
    );
    this.setNotice(rulesText().suggestionAdded);
  }
  private setNotice = (notice: string): void => {
    const processing = this.state.processing;
    if (processing.kind === "ready")
      this.changeProcessing({ kind: "ready", view: processing.view, notice });
  };
  private focusSuggestedRule = (): void => {
    const editor = this.editor.current;
    if (editor === null) return;
    const criteria = editor.querySelectorAll<HTMLTextAreaElement>("textarea");
    criteria.item(criteria.length - 1)?.focus();
  };
  private changeProcessing = (processing: MailProcessingState): void => {
    this.setState({ processing });
    this.props.onChange(processing);
  };
  private load = async (notice = ""): Promise<void> => {
    // Navigation reads wait for the command, which reconciles the latest page.
    if (this.commandRequest !== null) return;
    this.readRequest?.abort();
    if (this.poll !== null) window.clearTimeout(this.poll);
    const request = new AbortController();
    this.readRequest = request;
    // A read of a view the page already shows stays silent: the poll while
    // mail waits for classification runs every few seconds.
    if (mailProcessingView(this.state.processing) === null)
      this.changeProcessing({ kind: "loading" });
    try {
      const raw = await mailOrganizationRequest(
        this.props.organisationId,
        this.props.accountId,
        { kind: "read", messageIds: this.props.classificationMessageIds },
        request.signal,
      );
      if (request.signal.aborted) return;
      const view = parseMailOrganizationView(raw);
      if (view === null) throw new Error(rulesText().unexpectedRules);
      const rules = this.rulesInitialized ? this.state.rules : view.rules.rules;
      this.rulesInitialized = true;
      this.setState({ rules, error: null });
      this.changeProcessing({ kind: "ready", view, notice });
      if (view.pending > 0)
        this.poll = window.setTimeout(this.refreshView, 3000);
    } catch (error) {
      if (!request.signal.aborted) {
        const message = errorText(error);
        this.changeProcessing({ kind: "unavailable", message });
        this.setState({ error: message });
      }
    } finally {
      if (this.readRequest === request) this.readRequest = null;
    }
  };
  private editRule = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void => {
    const ruleId = event.target.dataset.ruleId;
    const field = event.target.dataset.field;
    const rules: MailRule[] = [];
    for (const rule of this.state.rules) {
      if (rule.ruleId !== ruleId) {
        rules.push(rule);
        continue;
      }
      const instruction =
        field === "instruction" ? event.target.value : rule.instruction;
      if (rule.kind === "categorize")
        rules.push({
          kind: "categorize",
          ruleId: rule.ruleId,
          instruction,
          category: field === "category" ? event.target.value : rule.category,
        });
      else rules.push({ kind: rule.kind, ruleId: rule.ruleId, instruction });
    }
    this.setState({ rules, preview: [], consent: false });
    this.setNotice("");
  };
  private addRule = (kind: MailRule["kind"]): void => {
    const ruleId = `rule_${crypto.randomUUID().replaceAll("-", "")}`;
    const rule: MailRule =
      kind === "categorize"
        ? { kind, ruleId, instruction: "", category: "" }
        : { kind, ruleId, instruction: "" };
    this.setState({
      rules: [...this.state.rules, rule],
      preview: [],
      consent: false,
    });
  };
  private addCategory = (): void => this.addRule("categorize");
  private addPriority = (): void => this.addRule("prioritize");
  private addInvestigation = (): void =>
    this.addRule("investigate_supplier_delay");
  private removeRule = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const rules: MailRule[] = [];
    for (const rule of this.state.rules)
      if (rule.ruleId !== event.currentTarget.dataset.ruleId) rules.push(rule);
    this.setState({ rules, preview: [], consent: false });
  };
  private consent = (event: React.ChangeEvent<HTMLInputElement>): void =>
    this.setState({ consent: event.target.checked });
  private act = async (
    command: import("@kiji-kinetics/control-api").MailOrganizationCommand,
    notice: string,
  ): Promise<void> => {
    if (this.state.processing.kind !== "ready" || this.commandRequest !== null)
      return;
    this.readRequest?.abort();
    if (this.poll !== null) window.clearTimeout(this.poll);
    const request = new AbortController();
    this.commandRequest = request;
    const messageIds = this.props.messages.map(messageId).join(",");
    this.setState({ error: null });
    this.changeProcessing({
      kind: "updating",
      view: this.state.processing.view,
    });
    let reconciliationNotice = notice;
    try {
      const raw = await mailOrganizationRequest(
        this.props.organisationId,
        this.props.accountId,
        command,
        request.signal,
      );
      if (request.signal.aborted) return;
      if (command.kind === "preview") {
        const preview =
          isRecord(raw) && raw.kind === "preview"
            ? parseMailClassifications(raw.classifications)
            : null;
        if (preview === null) throw new Error(rulesText().unexpectedPreview);
        if (messageIds === this.props.messages.map(messageId).join(","))
          this.setState({ preview });
        else reconciliationNotice = rulesText().previousPage;
      }
    } catch (error) {
      if (!request.signal.aborted)
        reconciliationNotice = rulesText().reloaded(errorText(error));
    } finally {
      if (this.commandRequest === request) this.commandRequest = null;
    }
    // A failed response can still follow a committed command. Read; never resend.
    if (!request.signal.aborted) await this.load(reconciliationNotice);
  };
  private reviewedRules = (): readonly MailRule[] | null => {
    const rules = parseMailRules(this.state.rules);
    if (rules === null) {
      this.setState({ error: rulesText().needsRule });
      return null;
    }
    if (!this.state.consent) {
      this.setState({ error: rulesText().confirmTypeSafe });
      return null;
    }
    return rules;
  };
  private preview = (): void => {
    const rules = this.reviewedRules();
    if (rules !== null)
      void this.act(
        {
          kind: "preview",
          rules,
          messageIds: this.props.messages.slice(0, 5).map(messageId),
          consent: true,
        },
        rulesText().previewDone,
      );
  };
  private publish = (): void => {
    const rules = this.reviewedRules();
    const view = mailProcessingView(this.state.processing);
    if (rules !== null && view !== null)
      void this.act(
        {
          kind: "publish",
          expectedRevision: view.rules.revision,
          rules,
          consent: true,
        },
        rulesText().published,
      );
  };
  setAutomaticProcessing(enabled: boolean): void {
    const view = mailProcessingView(this.state.processing);
    if (
      !this.props.canManage ||
      this.state.processing.kind !== "ready" ||
      view === null ||
      (enabled ? view.rules.kind !== "paused" : view.rules.kind !== "published")
    )
      return;
    void this.act(
      {
        kind: enabled ? "resume" : "pause",
        expectedRevision: view.rules.revision,
      },
      enabled ? rulesText().resumed : rulesText().paused,
    );
  }
  private classify = (): void => {
    const view = mailProcessingView(this.state.processing);
    if (view !== null)
      void this.act(
        {
          kind: "classify",
          expectedRevision: view.rules.revision,
          messageIds: this.props.messages.map(messageId),
        },
        rulesText().queued,
      );
  };
  refreshView = (): void => {
    void this.load();
  };
  private renderPreview = (result: MailClassification): React.ReactNode => {
    let subject = rulesText().selectedMessage;
    for (const message of this.props.messages)
      if (message.messageId === result.messageId)
        subject = message.subject || inboxText().noSubject;
    let label = inboxText().priority;
    for (const rule of this.state.rules)
      if (rule.ruleId === result.ruleId) label = mailRuleLabel(rule);
    return (
      <li key={`${result.messageId}:${result.ruleId}`}>
        <strong>{subject}</strong> · {label}: {outcomeText(result.outcome)}
      </li>
    );
  };
  private renderRule = (rule: MailRule, index: number): React.ReactNode => {
    const copy = ruleCopy(rule.kind);
    const text = rulesText();
    return (
      <fieldset key={rule.ruleId} className="mail-rule">
        <legend>
          {copy.title} {index + 1}
        </legend>
        {rule.kind === "categorize" ? (
          <label>
            {text.categoryName}
            <input
              value={rule.category}
              maxLength={60}
              data-rule-id={rule.ruleId}
              data-field="category"
              onChange={this.editRule}
            />
          </label>
        ) : null}
        <label>
          {copy.question}
          <textarea
            value={rule.instruction}
            maxLength={1000}
            data-rule-id={rule.ruleId}
            data-field="instruction"
            onChange={this.editRule}
            placeholder={text.describe}
          />
        </label>
        <button
          type="button"
          data-rule-id={rule.ruleId}
          onClick={this.removeRule}
        >
          {copy.remove}
        </button>
      </fieldset>
    );
  };
  render(): React.ReactNode {
    const view = mailProcessingView(this.state.processing);
    const busy = this.state.processing.kind !== "ready";
    const hasInvestigation = this.state.rules.some(isInvestigationRule);
    const text = rulesText();
    if (!this.props.canManage)
      return (
        <section className="mail-organization" aria-label={text.inboxRules}>
          <h3>{text.inboxRules}</h3>
          <p className="mail-inbox-note">{text.managedByAdministrator}</p>
          <ul>{view?.rules.rules.map(renderReadonlyRule)}</ul>
          {this.state.error !== null ? (
            <p role="alert">{this.state.error}</p>
          ) : null}
        </section>
      );
    return (
      <section
        ref={this.editor}
        className="mail-organization"
        aria-label={text.inboxRules}
      >
        <h3>
          {text.inboxRules}
          {view?.rules.kind === "published"
            ? text.active
            : view?.rules.kind === "paused"
              ? text.pausedMark
              : ""}
        </h3>
        <p className="mail-inbox-note">{text.intro}</p>
        {view?.readiness === "typesafe_unavailable" ? (
          <p>{text.connectTypeSafe}</p>
        ) : null}
        {view?.readiness === "eligibility_required" ? (
          <p>{inboxText().typeSafeApproval}</p>
        ) : null}
        {view?.readiness === "history_expired" ? (
          <p role="alert">{text.historyExpired}</p>
        ) : null}
        {this.state.rules.length === 0 ? (
          <p className="mail-inbox-note">{text.startWith}</p>
        ) : null}
        <div>{this.state.rules.map(this.renderRule)}</div>
        <div className="mail-rule-actions">
          <button
            type="button"
            onClick={this.addCategory}
            disabled={busy || this.state.rules.length >= 8}
          >
            {text.addCategory}
          </button>
          <button
            type="button"
            onClick={this.addInvestigation}
            disabled={busy || this.state.rules.length >= 8 || hasInvestigation}
          >
            {text.addInvestigation}
          </button>
          <button
            type="button"
            onClick={this.addPriority}
            disabled={busy || this.state.rules.length >= 8}
          >
            {text.addPriority}
          </button>
        </div>
        {hasInvestigation ? (
          <p className="mail-inbox-note">{text.investigationNote}</p>
        ) : null}
        <label className="mail-rule-consent">
          <input
            type="checkbox"
            checked={this.state.consent}
            onChange={this.consent}
          />
          {text.consent}
          {hasInvestigation ? text.consentInvestigation : ""}
        </label>
        <div className="mail-rule-actions">
          <button
            type="button"
            onClick={this.preview}
            disabled={busy || this.props.messages.length === 0}
          >
            {text.previewPage}
          </button>
          <button
            className="connection-primary-action"
            type="button"
            onClick={this.publish}
            disabled={busy}
          >
            {text.publish}
          </button>
          <button
            type="button"
            onClick={this.classify}
            disabled={
              busy ||
              view?.rules.kind !== "published" ||
              this.props.messages.length === 0
            }
          >
            {text.classifyPage}
          </button>
          <button
            type="button"
            onClick={this.refreshView}
            disabled={this.commandRequest !== null}
          >
            {text.refresh}
          </button>
        </div>
        <p role="status">
          {this.state.processing.kind === "unavailable"
            ? ""
            : processingNotice(this.state.processing)}
        </p>
        {this.state.error !== null ? (
          <p role="alert">{this.state.error}</p>
        ) : null}
        {view !== null ? (
          <p className="mail-inbox-note">
            {text.counts(view.pending, view.failed, view.budgetPaused)}
          </p>
        ) : null}
        {this.state.preview.length > 0 ? (
          <div className="mail-preview">
            <h4>{text.sampleMatches}</h4>
            <ul className="mail-preview-results">
              {this.state.preview.map(this.renderPreview)}
            </ul>
          </div>
        ) : null}
      </section>
    );
  }
}
function messageId(message: MailInboxMessage): string {
  return message.messageId;
}
function renderReadonlyRule(rule: MailRule): React.ReactNode {
  return (
    <li key={rule.ruleId}>
      <strong>{mailRuleLabel(rule)}</strong>
      <p>{rule.instruction}</p>
    </li>
  );
}
function isInvestigationRule(rule: MailRule): boolean {
  return rule.kind === "investigate_supplier_delay";
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : rulesText().unavailable;
}

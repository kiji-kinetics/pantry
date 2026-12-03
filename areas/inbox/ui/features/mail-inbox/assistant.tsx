import React from "react";
import {
  parseMailAssistantStatus,
  parseMailAssistantResult,
  type MailAssistantStatus,
  type MailAssistantResult,
  type MailAssistantCommand,
  type MailRule,
  type MailDecision,
} from "@kiji-kinetics/control-api";
import { mailAssistantRequest } from "./api";
import { mailRuleLabel } from "./rule-label";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type Props = Readonly<{
  organisationId: string;
  accountId: string;
  decision: MailDecision | null;
  revision: number;
  canManage: boolean;
  onRule: (rule: MailRule) => void;
}>;
type RuleSuggestion = Readonly<{ label: string; instruction: string }>;

const ASSISTANT_TEXT = defineMessages({
  en: {
    suggestions: [
      {
        label: "Supplier delays",
        instruction:
          "Prioritize emails from suppliers reporting delivery delays.",
      },
      {
        label: "Receipts",
        instruction:
          "Create a Receipts category for receipts and order confirmations.",
      },
      {
        label: "Wholesale",
        instruction: "Create a Wholesale category for wholesale inquiries.",
      },
    ] as readonly RuleSuggestion[],
    unexpected: "Inbox assistance returned an unexpected response.",
    assistant: "Inbox assistant",
    whatMatters: "What matters to you?",
    intro:
      "Tell JEV what to prioritize or group. Review sample matches before publishing. You can also explain a selected classification.",
    suggested: "Suggested instructions",
    eligibility:
      "Processing approval is required for this mailbox and the workspace model.",
    noModel: "Configure a workspace model to use Inbox assistance.",
    consent: (recipient: string, model: string) =>
      `Allow this request and selected email evidence to be processed by ${recipient} using ${model}.`,
    openRouter: "OpenRouter and the selected model provider",
    yourInstruction: "Your instruction",
    placeholder:
      "Prioritize supplier delivery delays. Group receipts into their own tab.",
    suggestRule: "Suggest a rule",
    explain: "Explain selected decision",
    preparing: "Preparing a transient response…",
    suggestedCriteria: "Suggested criteria",
    explanation: "Decision explanation",
    reviewInEditor: "Review in rule editor",
    askAdministrator: "Ask a mailbox administrator to publish this rule.",
    explanationNote: (changed: boolean) =>
      `${
        changed
          ? "The email has changed since classification. This explanation uses current evidence."
          : "This explanation was reconstructed from the criteria and current email."
      } JEV's original reasoning was not recorded.`,
    responsesClear:
      "Responses clear when you close JEV or leave this conversation. JEV supports rule suggestions and classification explanations here.",
    unavailable: "Inbox assistance is unavailable.",
  },
  ja: {
    suggestions: [
      {
        label: "仕入れ先の遅延",
        instruction: "納品の遅れを知らせる仕入れ先のメールを優先してください。",
      },
      {
        label: "領収書",
        instruction:
          "領収書と注文確認のメールのために「領収書」カテゴリを作ってください。",
      },
      {
        label: "卸売",
        instruction:
          "卸売の問い合わせのために「卸売」カテゴリを作ってください。",
      },
    ],
    unexpected: "受信トレイのアシスタントから、予期しない応答がありました。",
    assistant: "受信トレイのアシスタント",
    whatMatters: "どのメールが大切ですか？",
    intro:
      "優先するものや、まとめるものを JEV に伝えてください。公開する前に、一致するサンプルを確認してください。選んだ分類の説明を求めることもできます。",
    suggested: "指示の候補",
    eligibility:
      "このメールボックスとワークスペースのモデルには、処理の承認が必要です。",
    noModel:
      "受信トレイのアシスタントを使うには、ワークスペースのモデルを設定してください。",
    consent: (recipient, model) =>
      `このリクエストと選んだメールの内容を、${recipient} が ${model} で処理することを許可します。`,
    openRouter: "OpenRouter と選んだモデルプロバイダー",
    yourInstruction: "あなたの指示",
    placeholder:
      "仕入れ先の納品の遅れを優先する。領収書を専用のタブにまとめる。",
    suggestRule: "ルールを提案",
    explain: "選んだ判定を説明",
    preparing: "一時的な回答を準備中…",
    suggestedCriteria: "条件の提案",
    explanation: "判定の説明",
    reviewInEditor: "ルールの編集画面で確認",
    askAdministrator:
      "このルールの公開は、メールボックスの管理者に依頼してください。",
    explanationNote: (changed) =>
      `${
        changed
          ? "分類の後にメールが変わりました。この説明は現在の内容に基づいています。"
          : "この説明は、条件と現在のメールから組み立て直したものです。"
      }JEV の元の判断理由は記録されていません。`,
    responsesClear:
      "JEV を閉じるか、この会話から移動すると、回答は消えます。ここで JEV が対応するのは、ルールの提案と分類の説明です。",
    unavailable: "受信トレイのアシスタントを使えません。",
  },
});

type AssistantText = (typeof ASSISTANT_TEXT)["en"];

function assistantText(): AssistantText {
  return ASSISTANT_TEXT[portalLanguage()];
}
type Work =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "working"; command: MailAssistantCommand }>;
type State = Readonly<{
  status: MailAssistantStatus | null;
  work: Work;
  prompt: string;
  consent: boolean;
  result: MailAssistantResult | null;
  error: string | null;
}>;
export class MailAssistantPanel extends React.Component<Props, State> {
  state: State = {
    status: null,
    work: { kind: "idle" },
    prompt: "",
    consent: false,
    result: null,
    error: null,
  };
  private request: AbortController | null = null;
  private resultHeading = React.createRef<HTMLHeadingElement>();
  componentDidMount(): void {
    void this.load();
  }
  componentWillUnmount(): void {
    this.request?.abort();
  }
  componentDidUpdate(previous: Props): void {
    if (previous.decision !== this.props.decision) {
      if (this.state.work.kind === "working") this.request?.abort();
      this.setState({ result: null, work: { kind: "idle" }, error: null });
    }
  }
  private load = async (): Promise<void> => {
    const request = new AbortController();
    this.request = request;
    try {
      const status = parseMailAssistantStatus(
        await mailAssistantRequest(
          this.props.organisationId,
          this.props.accountId,
          null,
          request.signal,
        ),
      );
      if (status === null) throw new Error(assistantText().unexpected);
      if (!request.signal.aborted) this.setState({ status });
    } catch (error) {
      if (!request.signal.aborted) this.setState({ error: errorText(error) });
    }
  };
  private edit = (event: React.ChangeEvent<HTMLTextAreaElement>): void => {
    this.setState({ prompt: event.target.value });
  };
  private consent = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.setState({ consent: event.target.checked });
  };
  private chooseSuggestion = (
    event: React.MouseEvent<HTMLButtonElement>,
  ): void => {
    const instruction = event.currentTarget.dataset.instruction;
    if (instruction !== undefined) this.setState({ prompt: instruction });
  };
  private renderSuggestion = (suggestion: RuleSuggestion): React.ReactNode => {
    return (
      <button
        key={suggestion.label}
        type="button"
        data-instruction={suggestion.instruction}
        onClick={this.chooseSuggestion}
        disabled={this.state.work.kind === "working"}
      >
        {suggestion.label}
      </button>
    );
  };
  private submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (
      this.state.prompt.trim().length > 0 &&
      this.state.status?.kind === "ready"
    )
      void this.run({
        kind: "proposeRule",
        prompt: this.state.prompt,
        modelRouteDigest: this.state.status.modelRouteDigest,
        consent: true,
      });
  };
  private explain = (): void => {
    const decision = this.props.decision;
    if (decision !== null && this.state.status?.kind === "ready")
      void this.run({
        kind: "explainDecision",
        messageId: decision.classification.messageId,
        ruleId: decision.rule.ruleId,
        expectedRevision: this.props.revision,
        modelRouteDigest: this.state.status.modelRouteDigest,
        consent: true,
      });
  };
  private run = async (command: MailAssistantCommand): Promise<void> => {
    if (
      !this.state.consent ||
      this.state.status?.kind !== "ready" ||
      this.state.work.kind === "working"
    )
      return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.setState({
      work: { kind: "working", command },
      result: null,
      error: null,
    });
    try {
      const result = parseMailAssistantResult(
        await mailAssistantRequest(
          this.props.organisationId,
          this.props.accountId,
          command,
          request.signal,
        ),
      );
      if (result === null) throw new Error(assistantText().unexpected);
      if (!request.signal.aborted)
        this.setState({ work: { kind: "idle" }, result }, this.focusResult);
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ work: { kind: "idle" }, error: errorText(error) });
    }
  };
  private focusResult = (): void => {
    this.resultHeading.current?.focus();
  };
  private reviewRule = (): void => {
    const result = this.state.result;
    if (result?.kind === "ruleProposal") {
      this.props.onRule(result.rule);
      this.setState({ result: null, prompt: "" });
    }
  };
  render(): React.ReactNode {
    const { status, work, result } = this.state;
    const disabled =
      status?.kind !== "ready" ||
      !this.state.consent ||
      work.kind === "working";
    const text = assistantText();
    return (
      <section className="mail-assistant" aria-label={text.assistant}>
        <h3>{text.whatMatters}</h3>
        <p>{text.intro}</p>
        <div className="mail-assistant-suggestions" aria-label={text.suggested}>
          {text.suggestions.map(this.renderSuggestion)}
        </div>
        {status?.kind === "blocked" ? (
          <p role="status">
            {status.reason === "eligibility_required"
              ? text.eligibility
              : text.noModel}
          </p>
        ) : null}
        {status?.kind === "ready" ? (
          <label className="mail-assistant-consent">
            <input
              type="checkbox"
              checked={this.state.consent}
              onChange={this.consent}
            />
            {text.consent(recipientName(text, status.recipient), status.model)}
          </label>
        ) : null}
        <form onSubmit={this.submit}>
          <label htmlFor="mail-assistant-prompt">{text.yourInstruction}</label>
          <textarea
            id="mail-assistant-prompt"
            maxLength={2000}
            value={this.state.prompt}
            onChange={this.edit}
            placeholder={text.placeholder}
            disabled={work.kind === "working"}
          />
          <button
            type="submit"
            disabled={disabled || this.state.prompt.trim().length === 0}
          >
            {text.suggestRule}
          </button>
        </form>
        {this.props.decision !== null ? (
          <button type="button" disabled={disabled} onClick={this.explain}>
            {text.explain}
          </button>
        ) : null}
        {work.kind === "working" ? <p role="status">{text.preparing}</p> : null}
        {this.state.error !== null ? (
          <p role="alert">{this.state.error}</p>
        ) : null}
        {result !== null ? (
          <div className="mail-assistant-result">
            <h3 ref={this.resultHeading} tabIndex={-1}>
              {result.kind === "ruleProposal"
                ? text.suggestedCriteria
                : text.explanation}
            </h3>
            {result.kind === "ruleProposal" ? (
              <>
                <p>{mailRuleLabel(result.rule)}</p>
                <p>{result.rule.instruction}</p>
                {this.props.canManage ? (
                  <button type="button" onClick={this.reviewRule}>
                    {text.reviewInEditor}
                  </button>
                ) : (
                  <p>{text.askAdministrator}</p>
                )}
              </>
            ) : (
              <>
                <p className="mail-assistant-text">{result.text}</p>
                <p>{text.explanationNote(result.evidence === "changed")}</p>
              </>
            )}
          </div>
        ) : null}
        <p className="mail-inbox-note">{text.responsesClear}</p>
      </section>
    );
  }
}
function recipientName(
  text: AssistantText,
  recipient: Variant<MailAssistantStatus, "ready">["recipient"],
): string {
  switch (recipient) {
    case "openrouter":
      return text.openRouter;
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    case "google":
      return "Google";
  }
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : assistantText().unavailable;
}

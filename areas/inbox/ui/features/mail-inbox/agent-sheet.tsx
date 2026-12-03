import React from "react";
import { WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS } from "@kiji-kinetics/control-api";
import type { WhatsAppAgentMode } from "@kiji-kinetics/control-api";
import { Check } from "lucide-react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  parseWhatsAppSurface,
  type WhatsAppAccountView,
} from "@kiji-kinetics/control-api/portal/whatsapp";
import {
  whatsappAccountActionPath,
  whatsappAccountsPath,
} from "@kiji-kinetics/area-inbox-contract/ui/whatsapp";
import { ConnectionDialog } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/connection-dialog";
import { disableMailAgent } from "./api";
import type { MailAgentState } from "@kiji-kinetics/control-api/portal/mail-agent";
import { INBOX_TEXT } from "./inbox-messages";

const SHEET_TEXT = defineMessages({
  en: {
    title: "How should the agent help?",
    description: "Choose for each channel. You can change it later.",
    noAgent: "No agent",
    agentDrafts: "Agent drafts",
    agentAnswers: "Agent answers",
    email: {
      off: "People read and answer every email. The agent does not read this mailbox.",
      draft:
        "The agent prepares each reply. A person approves it before it is sent. A reply to a linked supplier contact can go at once.",
      answer: "Not available for email.",
    },
    whatsapp: {
      off: "People answer every message. Only your fixed acknowledgement goes by itself.",
      draft:
        "The agent prepares each reply. A person approves it before it is sent.",
      answer:
        "The agent answers your published topics. A person can take over at any time.",
    },
    topics: "Topics that always wait for a person",
    turnOnFirst:
      "Turn on message handling for this number in Integrations first.",
    saveFailed: "The setting did not save. Try again.",
    save: "Save",
  },
  ja: {
    title: "エージェントにどう手伝ってもらいますか？",
    description: "チャネルごとに選んでください。あとで変更できます。",
    noAgent: "エージェントなし",
    agentDrafts: "エージェントが下書き",
    agentAnswers: "エージェントが返信",
    email: {
      off: "すべてのメールを人が読んで返信します。エージェントはこのメールボックスを読みません。",
      draft:
        "エージェントが各返信を用意し、送信の前に人が承認します。紐付けた仕入れ先の連絡先への返信は、すぐに送られることがあります。",
      answer: "メールでは使えません。",
    },
    whatsapp: {
      off: "すべてのメッセージに人が返信します。自動で送られるのは、決まった受付の返信だけです。",
      draft: "エージェントが各返信を用意し、送信の前に人が承認します。",
      answer:
        "公開したトピックには、エージェントが返信します。人はいつでも対応を引き継げます。",
    },
    topics: "常に人の対応を待つトピック",
    turnOnFirst: "先に、連携でこの番号のメッセージ処理をオンにしてください。",
    saveFailed: "設定を保存できませんでした。もう一度お試しください。",
    save: "保存",
  },
});

type Channel = "email" | "whatsapp";
type Props = Readonly<{
  open: boolean;
  organisationId: string;
  /** The open mailbox, if the Organisation has one. */
  accountId: string | null;
  agent: MailAgentState | null;
  /** Whether a WhatsApp number is connected. */
  hasWhatsApp: boolean;
  close: () => void;
  /** The mailbox's agent must turn on. The Inbox opens its own sheet. */
  onTurnOnMailbox: () => void;
  onSaved: () => void;
}>;

/**
 * How the agent helps on each channel (Plan 83). The agent is optional: with
 * none, people read and answer every message.
 */
export function InboxAgentSheet(props: Props): React.ReactNode {
  const { open, organisationId } = props;
  const language = useLanguage();
  const text = SHEET_TEXT[language];
  const words = INBOX_TEXT[language];
  const [channel, setChannel] = React.useState<Channel>(
    props.accountId === null ? "whatsapp" : "email",
  );
  const [accounts, setAccounts] = React.useState<
    readonly WhatsAppAccountView[]
  >([]);
  const [emailMode, setEmailMode] = React.useState<"off" | "draft">("draft");
  const [mode, setMode] = React.useState<WhatsAppAgentMode>("answer");
  const [topics, setTopics] = React.useState(
    WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS,
  );
  const [run, setRun] = React.useState<"idle" | "saving" | "failed">("idle");
  const account = accounts[0] ?? null;
  const policy = account?.policy ?? null;

  React.useEffect(() => {
    if (!open) return;
    setRun("idle");
    setEmailMode(props.agent?.kind === "off" ? "off" : "draft");
    if (!props.hasWhatsApp) return;
    let current = true;
    void controlRead(whatsappAccountsPath(organisationId)).then((raw) => {
      if (!current) return;
      const surface = parseWhatsAppSurface(raw, { ok: true, proposals: [] });
      const selected = surface.accounts.filter(
        (candidate) => candidate.selectedAt !== null,
      );
      setAccounts(selected);
      const enabled = selected[0]?.policy;
      if (enabled?.kind === "enabled") {
        setMode(enabled.agentMode);
        setTopics(
          enabled.alwaysWaitTopics === ""
            ? WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS
            : enabled.alwaysWaitTopics,
        );
      }
    });
    return () => {
      current = false;
    };
  }, [open, organisationId, props.agent, props.hasWhatsApp]);

  const save = async (): Promise<void> => {
    setRun("saving");
    try {
      if (channel === "email" && props.accountId !== null) {
        if (emailMode === "off" && props.agent?.kind !== "off")
          await disableMailAgent(organisationId, props.accountId);
        if (emailMode === "draft" && props.agent?.kind === "off") {
          props.onTurnOnMailbox();
          return;
        }
      }
      if (channel === "whatsapp" && account !== null)
        await controlMutation(
          whatsappAccountActionPath(
            organisationId,
            account.integrationAccountId,
            "policy",
          ),
          "POST",
          { agent: { agentMode: mode, alwaysWaitTopics: topics } },
        );
      setRun("idle");
      props.onSaved();
    } catch {
      setRun("failed");
    }
  };

  const whatsappEnabled = policy?.kind === "enabled";
  return (
    <ConnectionDialog
      open={open}
      title={text.title}
      description={text.description}
      close={props.close}
      language={language}
    >
      <div className="inbox-agent-sheet">
        {props.accountId !== null && props.hasWhatsApp ? (
          <div
            className="inbox-agent-channels"
            role="group"
            aria-label={words.channel}
          >
            <button
              type="button"
              aria-pressed={channel === "email"}
              onClick={() => setChannel("email")}
            >
              {words.email}
            </button>
            <button
              type="button"
              aria-pressed={channel === "whatsapp"}
              onClick={() => setChannel("whatsapp")}
            >
              WhatsApp
            </button>
          </div>
        ) : null}
        {channel === "email" ? (
          <div
            className="inbox-agent-choices"
            role="group"
            aria-label={words.agent}
          >
            <Choice
              title={text.noAgent}
              detail={text.email.off}
              selected={emailMode === "off"}
              onSelect={() => setEmailMode("off")}
            />
            <Choice
              title={text.agentDrafts}
              detail={text.email.draft}
              selected={emailMode === "draft"}
              onSelect={() => setEmailMode("draft")}
            />
            <Choice
              title={text.agentAnswers}
              detail={text.email.answer}
              selected={false}
              disabled={true}
              onSelect={() => undefined}
            />
          </div>
        ) : whatsappEnabled ? (
          <>
            <div
              className="inbox-agent-choices"
              role="group"
              aria-label={words.agent}
            >
              <Choice
                title={text.noAgent}
                detail={text.whatsapp.off}
                selected={mode === "off"}
                onSelect={() => setMode("off")}
              />
              <Choice
                title={text.agentDrafts}
                detail={text.whatsapp.draft}
                selected={mode === "draft"}
                onSelect={() => setMode("draft")}
              />
              <Choice
                title={text.agentAnswers}
                detail={text.whatsapp.answer}
                selected={mode === "answer"}
                onSelect={() => setMode("answer")}
              />
            </div>
            {mode === "answer" ? (
              <label className="inbox-agent-topics">
                {text.topics}
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={topics}
                  onChange={(event) => setTopics(event.target.value)}
                />
              </label>
            ) : null}
          </>
        ) : (
          <p className="notice-text">{text.turnOnFirst}</p>
        )}
        {run === "failed" ? (
          <p className="error-text" role="alert">
            {text.saveFailed}
          </p>
        ) : null}
        <div className="connection-actions">
          <button
            type="button"
            className="connection-primary-action"
            disabled={
              run === "saving" || (channel === "whatsapp" && !whatsappEnabled)
            }
            onClick={() => void save()}
          >
            {text.save}
          </button>
          <button type="button" onClick={props.close}>
            {words.cancel}
          </button>
        </div>
      </div>
    </ConnectionDialog>
  );
}

function Choice(
  props: Readonly<{
    title: string;
    detail: string;
    selected: boolean;
    disabled?: boolean;
    onSelect: () => void;
  }>,
): React.ReactNode {
  return (
    <button
      type="button"
      className="inbox-agent-choice"
      aria-pressed={props.selected}
      disabled={props.disabled}
      onClick={props.onSelect}
    >
      <span className="inbox-agent-choice-text">
        <span className="inbox-agent-choice-title">{props.title}</span>
        <span className="inbox-agent-choice-detail">{props.detail}</span>
      </span>
      <span className="inbox-agent-choice-mark" aria-hidden="true">
        {props.selected ? <Check size={13} /> : null}
      </span>
    </button>
  );
}

import React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, RefreshCw, Settings } from "lucide-react";
import type { MailInboxAccount } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import type { MailAgentState } from "@kiji-kinetics/control-api/portal/mail-agent";
import { GlideHighlight } from "@kiji-kinetics/ui/glide-highlight";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import "@kiji-kinetics/ui/action-menu.css";
import { INBOX_TEXT, type InboxText } from "./inbox-messages";

const STATUS_TEXT = defineMessages({
  en: {
    trigger: (mailbox: string, state: string | null) =>
      `Mailbox: ${mailbox}${state === null ? "" : `. ${state}`}`,
    none: "none",
    mailbox: "Mailbox",
    stateUnavailable: "Agent state unavailable",
    refresh: "Refresh",
    reconnectNeeded: (mailbox: string) => `${mailbox} · Reconnect needed`,
  },
  ja: {
    trigger: (mailbox, state) =>
      `メールボックス: ${mailbox}${state === null ? "" : `。${state}`}`,
    none: "なし",
    mailbox: "メールボックス",
    stateUnavailable: "エージェントの状態を表示できません",
    refresh: "更新",
    reconnectNeeded: (mailbox) => `${mailbox} · 再接続が必要`,
  },
});

type Props = Readonly<{
  accounts: readonly MailInboxAccount[];
  accountId: string | null;
  /** Null until the agent state is read, and when it cannot be read. */
  agent: MailAgentState | null;
  /** When the agent reads the new mail that a check found, if one did. */
  mailCheckAt: number | null;
  settingsHref: string | null;
  onMailbox: (accountId: string) => void;
  onRefresh: () => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
}>;

/**
 * One small control for the open mailbox: its name, whether its agent works,
 * and the choice of another mailbox. Refresh asks Gmail for new mail.
 */
export function MailStatusMenu(props: Props): React.ReactNode {
  const language = useLanguage();
  const text = STATUS_TEXT[language];
  const words = INBOX_TEXT[language];
  const mailbox =
    props.accounts.find(isOpenAccount.bind(null, props.accountId)) ?? null;
  const state = agentState(props.agent, words);
  return (
    <>
      <Menu.Root>
        <Menu.Trigger asChild>
          <button
            ref={props.trigger}
            type="button"
            className="mail-status-trigger"
            data-agent={props.agent?.kind ?? "unknown"}
            aria-label={text.trigger(mailbox?.displayName ?? text.none, state)}
          >
            <span className="mail-status-dot" aria-hidden="true" />
            <span className="mail-status-name">
              {mailbox?.displayName ?? text.mailbox}
            </span>
            {/* A working agent is the usual state, and its dot says it. */}
            {state === null || props.agent?.kind === "on" ? null : (
              <span className="mail-status-word">{state}</span>
            )}
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            className="action-menu mail-status-menu"
            aria-label={text.mailbox}
            align="end"
            sideOffset={6}
            collisionPadding={12}
          >
            <GlideHighlight target="[data-highlighted]" />
            {props.accounts.length > 1 ? (
              <Menu.Group className="action-menu-section">
                <Menu.Label className="action-menu-heading">
                  {text.mailbox}
                </Menu.Label>
                <Menu.RadioGroup
                  value={props.accountId ?? ""}
                  onValueChange={props.onMailbox}
                >
                  {props.accounts.map(renderAccount.bind(null, language))}
                </Menu.RadioGroup>
              </Menu.Group>
            ) : null}
            <Menu.Group className="action-menu-section">
              <Menu.Label className="action-menu-heading">
                {props.accounts.length > 1
                  ? words.agent
                  : (mailbox?.displayName ?? text.mailbox)}
              </Menu.Label>
              <p className="mail-status-state" data-agent={props.agent?.kind}>
                {state ?? text.stateUnavailable}
              </p>
              <Menu.Item
                className="action-menu-item"
                onSelect={props.onRefresh}
              >
                <RefreshCw size={16} aria-hidden="true" /> {text.refresh}
              </Menu.Item>
              {props.settingsHref === null ? null : (
                <Menu.Item className="action-menu-item" asChild>
                  <a href={props.settingsHref}>
                    <Settings size={16} aria-hidden="true" />{" "}
                    {words.mailboxSettings}
                  </a>
                </Menu.Item>
              )}
            </Menu.Group>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {/* The region stays, so that a later check is read out. */}
      <p className="mail-agent-check" role="status">
        {props.mailCheckAt === null
          ? null
          : words.readsNewMailAt(formatMailCheckTime(props.mailCheckAt))}
      </p>
    </>
  );
}

function renderAccount(
  language: Language,
  account: MailInboxAccount,
): React.ReactNode {
  return (
    <Menu.RadioItem
      key={account.integrationAccountId}
      className="action-menu-item"
      value={account.integrationAccountId}
    >
      <span className="action-menu-icon mail-status-check" aria-hidden="true">
        <Menu.ItemIndicator>
          <Check size={16} />
        </Menu.ItemIndicator>
      </span>
      {account.access === "reconnect_required"
        ? STATUS_TEXT[language].reconnectNeeded(account.displayName)
        : account.displayName}
    </Menu.RadioItem>
  );
}

function isOpenAccount(
  accountId: string | null,
  account: MailInboxAccount,
): boolean {
  return account.integrationAccountId === accountId;
}

/** The state in words. Null while the state is not read. */
function agentState(
  agent: MailAgentState | null,
  words: InboxText,
): string | null {
  if (agent === null) return null;
  switch (agent.kind) {
    case "on":
    case "paused":
    case "held":
    case "off":
      return words.agentState[agent.kind];
    default:
      return assertNever(agent);
  }
}

export function formatMailCheckTime(at: number): string {
  return new Intl.DateTimeFormat(portalLocale(), { timeStyle: "short" }).format(
    at,
  );
}

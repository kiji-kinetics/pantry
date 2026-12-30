import React from "react";
import type { MailInboxThreadMessage } from "@kiji-kinetics/control-api";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import {
  OverflowToolbar,
  type ToolbarItem,
  type ToolbarMenuEntry,
} from "@kiji-kinetics/ui/overflow-toolbar";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { Menu } from "@kiji-kinetics/ui/action-menu";
import { MailConversation, type MailDraftDecision } from "./conversation";
import { conversationSender } from "./thread";
import { INBOX_TEXT } from "./inbox-messages";

const CASE_TEXT = defineMessages({
  en: {
    openJev: "Open JEV",
    askJev: "Ask about this mail or the Inbox rules.",
    refreshConversation: "Refresh conversation",
    previous: "Previous conversation",
    next: "Next conversation",
    close: "Close conversation",
  },
  ja: {
    openJev: "JEV を開く",
    askJev: "このメールや受信トレイのルールについて質問します。",
    refreshConversation: "会話を更新",
    previous: "前の会話",
    next: "次の会話",
    close: "会話を閉じる",
  },
});

export type MailThread =
  | Readonly<{ kind: "closed" }>
  | Readonly<{ kind: "loading"; threadId: string }>
  | Readonly<{ kind: "failed"; threadId: string; message: string }>
  | Readonly<{
      kind: "ready";
      threadId: string;
      messages: readonly MailInboxThreadMessage[];
    }>;

type OpenThread = Exclude<MailThread, Readonly<{ kind: "closed" }>>;

export type MailCaseNavigation = Readonly<{
  kind: "drawer";
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
}>;

type Props = Readonly<{
  navigation: MailCaseNavigation;
  organisationId: string;
  accountId: string;
  thread: OpenThread;
  title: string;
  mailboxAddresses: readonly string[];
  draftExpected: boolean;
  openedByDecision: boolean;
  canManage: boolean;
  supplierHref: (supplierId: string) => string;
  orderHref: (orderId: string) => string;
  memoryHref: (memoryId: string) => string;
  suppliersPath: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onReviewChanged: () => Promise<void>;
  onDecided: (decision: MailDraftDecision) => void;
  onPersonReplied?: (threadId: string) => void;
  onJev: (opener: HTMLElement | null) => void;
  children?: React.ReactNode;
}>;

export function MailCase(props: Props): React.ReactNode {
  const words = INBOX_TEXT[useLanguage()];
  const conversation = React.useRef<MailConversation>(null);
  const thread = props.thread;
  const sender =
    thread.kind === "ready"
      ? conversationSender(thread.messages, props.mailboxAddresses)
      : null;
  return (
    <section
      className="mail-case"
      data-navigation={props.navigation.kind}
      aria-label={words.conversation}
    >
      <div className="mail-case-bar">
        <div className="mail-case-heading">
          <h2
            id="mail-case-title"
            tabIndex={-1}
            ref={props.heading}
            title={props.title}
          >
            {props.title}
          </h2>
          <span className="mail-case-channel">
            {words.email}
            {sender === null ? "" : ` · ${sender}`}
          </span>
        </div>
        <OverflowToolbar
          className="mail-case-tools"
          overflowLabel={words.moreConversationTools}
          items={[
            ...navigationItems(props.navigation),
            {
              key: "options",
              label: words.conversationOptions,
              node: renderCaseMenu.bind(
                null,
                thread.threadId,
                props.onJev,
                refreshConversation.bind(null, conversation),
              ),
            },
            closeItem(props.navigation),
          ]}
        />
      </div>
      <div className="mail-case-body">
        {thread.kind === "loading" ? (
          <p className="mail-case-state" role="status">
            {words.loadingConversation}
          </p>
        ) : null}
        {thread.kind === "failed" ? (
          <p className="mail-case-state" role="alert">
            {thread.message}
          </p>
        ) : null}
        {thread.kind === "ready" ? (
          <MailConversation
            ref={conversation}
            key={`${props.organisationId}:${props.accountId}:${thread.threadId}`}
            organisationId={props.organisationId}
            accountId={props.accountId}
            threadId={thread.threadId}
            messages={thread.messages}
            mailboxAddresses={props.mailboxAddresses}
            draftExpected={props.draftExpected}
            openedByDecision={props.openedByDecision}
            canManage={props.canManage}
            supplierHref={props.supplierHref}
            orderHref={props.orderHref}
            memoryHref={props.memoryHref}
            suppliersPath={props.suppliersPath}
            onReviewChanged={props.onReviewChanged}
            onDecided={props.onDecided}
            onPersonReplied={props.onPersonReplied}
          >
            {props.children}
          </MailConversation>
        ) : null}
      </div>
    </section>
  );
}

function renderCaseMenu(
  threadId: string,
  onJev: (opener: HTMLElement | null) => void,
  onRefresh: () => void,
  overflow: readonly ToolbarMenuEntry[],
): React.ReactNode {
  return (
    <CaseMenu
      threadId={threadId}
      onJev={onJev}
      onRefresh={onRefresh}
      overflow={overflow}
    />
  );
}

function refreshConversation(
  conversation: React.RefObject<MailConversation | null>,
): void {
  conversation.current?.refresh();
}

function CaseMenu(
  props: Readonly<{
    threadId: string;
    onJev: (opener: HTMLElement | null) => void;
    onRefresh: () => void;
    overflow: readonly ToolbarMenuEntry[];
  }>,
): React.ReactNode {
  const trigger = React.useRef<HTMLButtonElement>(null);
  const jevChosen = React.useRef(false);
  const language = useLanguage();
  const text = CASE_TEXT[language];
  const words = INBOX_TEXT[language];
  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) jevChosen.current = false;
      }}
      onOpenChangeComplete={openChosenJev.bind(
        null,
        jevChosen,
        trigger,
        props.onJev,
      )}
    >
      <Menu.Trigger
        render={
          <button
            ref={trigger}
            type="button"
            className="mail-icon-button"
            aria-label={words.conversationOptions}
          >
            <MoreHorizontal size={18} aria-hidden="true" />
          </button>
        }
      />
      <Menu.Popup
        className="mail-case-menu"
        aria-label={words.conversationOptions}
        align="end"
        finalFocus={() => !jevChosen.current}
      >
        {renderOverflowEntries(props.overflow)}
        <Menu.Item onClick={chooseJev.bind(null, jevChosen)}>
          <span className="action-menu-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <span className="action-menu-copy">
            <span>{text.openJev}</span>
            <small>{text.askJev}</small>
          </span>
        </Menu.Item>
        <Menu.Item onClick={openInGmail.bind(null, props.threadId)}>
          <span className="action-menu-icon" aria-hidden="true">
            <ExternalLink size={16} />
          </span>
          {words.openInGmail}
        </Menu.Item>
        <Menu.Item onClick={props.onRefresh}>
          <span className="action-menu-icon" aria-hidden="true">
            <RefreshCw size={16} />
          </span>
          {text.refreshConversation}
        </Menu.Item>
      </Menu.Popup>
    </Menu.Root>
  );
}

export function renderOverflowEntries(
  overflow: readonly ToolbarMenuEntry[],
): React.ReactNode {
  if (overflow.length === 0) return null;
  return (
    <>
      {overflow.map(renderOverflowEntry)}
      <Menu.Separator />
    </>
  );
}

function renderOverflowEntry(entry: ToolbarMenuEntry): React.ReactNode {
  return (
    <Menu.Item
      key={entry.key}
      disabled={entry.disabled}
      onClick={entry.onSelect}
    >
      <span className="action-menu-icon" aria-hidden="true">
        {entry.icon}
      </span>
      {entry.label}
    </Menu.Item>
  );
}

function chooseJev(chosen: React.RefObject<boolean>): void {
  chosen.current = true;
}

function openChosenJev(
  chosen: React.RefObject<boolean>,
  trigger: React.RefObject<HTMLButtonElement | null>,
  onJev: (opener: HTMLElement | null) => void,
  open: boolean,
): void {
  if (!open && chosen.current) onJev(trigger.current);
}

export function navigationItems(
  navigation: MailCaseNavigation,
): readonly ToolbarItem[] {
  const text = caseText();
  return [
    {
      key: "previous",
      label: text.previous,
      node: (
        <button
          type="button"
          className="mail-icon-button"
          aria-label={text.previous}
          onClick={navigation.onPrevious ?? undefined}
          disabled={navigation.onPrevious === null}
        >
          <ChevronUp size={18} aria-hidden="true" />
        </button>
      ),
      menuEntry: {
        key: "previous",
        label: text.previous,
        icon: <ChevronUp size={16} />,
        onSelect: navigation.onPrevious ?? noop,
        disabled: navigation.onPrevious === null,
      },
    },
    {
      key: "next",
      label: text.next,
      node: (
        <button
          type="button"
          className="mail-icon-button"
          aria-label={text.next}
          onClick={navigation.onNext ?? undefined}
          disabled={navigation.onNext === null}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      ),
      menuEntry: {
        key: "next",
        label: text.next,
        icon: <ChevronDown size={16} />,
        onSelect: navigation.onNext ?? noop,
        disabled: navigation.onNext === null,
      },
    },
  ];
}

export function closeItem(navigation: MailCaseNavigation): ToolbarItem {
  const text = caseText();
  return {
    key: "close",
    label: text.close,
    node: (
      <button
        type="button"
        className="mail-icon-button"
        aria-label={text.close}
        onClick={navigation.onClose}
      >
        <X size={18} aria-hidden="true" />
      </button>
    ),
    menuEntry: {
      key: "close",
      label: text.close,
      icon: <X size={16} />,
      onSelect: navigation.onClose,
    },
  };
}

function noop(): void {}

function caseText(): (typeof CASE_TEXT)["en"] {
  return CASE_TEXT[portalLanguage()];
}

function openInGmail(threadId: string): void {
  window.open(
    `https://mail.google.com/mail/#all/${encodeURIComponent(threadId)}`,
    "_blank",
    "noreferrer",
  );
}

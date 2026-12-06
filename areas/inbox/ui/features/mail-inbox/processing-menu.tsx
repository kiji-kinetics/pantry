import React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  Info,
  Mails,
  MoreHorizontal,
  OctagonAlert,
  Settings,
  Settings2,
} from "lucide-react";
import type { MailOrganizationView } from "@kiji-kinetics/control-api";
import {
  mailProcessingView,
  type MailProcessingState,
} from "./processing-state";
import {
  cancelDialog,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import { GlideHighlight } from "@kiji-kinetics/ui/glide-highlight";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import "@kiji-kinetics/ui/action-menu.css";
import { INBOX_TEXT } from "./inbox-messages";

const PROCESSING_TEXT = defineMessages({
  en: {
    inboxOptions: "Inbox options",
    show: "Show",
    automaticProcessing: "Automatic mailbox processing",
    jevApplies: "JEV applies published rules to new emails.",
    unavailable: "Unavailable",
    checking: "Checking…",
    updating: "Updating…",
    on: "On",
    off: "Off",
    privacy: "Email processing and privacy",
    reviewRules: "Review Inbox rules",
    privacyParagraphs: [
      "JEV receives email evidence through TypeSafe to categorize and prioritize new mail using your published rules. Resuming starts with future arrivals. Saved rules and classifications remain when you pause; older mail is classified only when you request it.",
      "Matching reply rules can delegate work to the assigned mailbox agent. That work uses the model provider selected in Integrations, such as OpenAI through your ChatGPT connection. Prepared replies require your approval before sending.",
      "Email evidence sent to TypeSafe or your agent’s model provider is subject to that provider’s terms, data settings and service providers. Training settings and retention are separate controls; disabling training does not establish a deletion period.",
      "A fixed retention period and complete downstream-provider list for the current ChatGPT Pro/Codex pilot have not been verified. This disclosure records that uncertainty; your processing choices remain under your control.",
      "This toggle controls JEV rules. General mailbox-agent processing is managed separately in Integrations. Gmail browsing remains available while JEV is off.",
    ],
    manageIntegrations: "Manage integrations",
    note: {
      loading: "Loading processing settings…",
      unavailable:
        "Processing status is unavailable. Refresh the Inbox to retry.",
      updating: "Updating processing settings…",
      notManager: "A mailbox administrator manages automatic processing.",
      empty: "Publish Inbox rules to start automatic processing.",
      published: "Turn off to pause JEV classification and rule follow-up.",
      typesafe: "Connect TypeSafe in Integrations to resume.",
      eligibility:
        "Review and publish rules for the current mailbox connection.",
      paused: "Turn on to resume the saved rules for future arrivals.",
    },
  },
  ja: {
    inboxOptions: "受信トレイのオプション",
    show: "表示",
    automaticProcessing: "メールボックスの自動処理",
    jevApplies: "JEV は、公開したルールを新しいメールに適用します。",
    unavailable: "利用不可",
    checking: "確認中…",
    updating: "更新中…",
    on: "オン",
    off: "オフ",
    privacy: "メールの処理とプライバシー",
    reviewRules: "受信トレイのルールを確認",
    privacyParagraphs: [
      "JEV は、公開したルールで新しいメールを分類して優先度を付けるため、TypeSafe を通してメールの内容を受け取ります。再開すると、それ以降に届くメールから処理します。一時停止しても、保存したルールと分類は残ります。以前のメールは、リクエストしたときにだけ分類します。",
      "条件に合う返信のルールは、割り当てたメールボックスのエージェントに作業を任せられます。その作業には、連携で選んだモデルプロバイダー（ChatGPT の接続を通した OpenAI など）を使います。用意された返信は、送信の前にあなたの承認が必要です。",
      "TypeSafe やエージェントのモデルプロバイダーに送るメールの内容には、そのプロバイダーの利用規約、データ設定、委託先が適用されます。学習の設定と保存期間は別の設定です。学習をオフにしても、削除までの期間は決まりません。",
      "現在の ChatGPT Pro/Codex の試験運用について、決まった保存期間と、すべての委託先の一覧はまだ確認できていません。この説明は、その不確かさを記録するものです。処理の選択は、引き続きあなたが管理できます。",
      "このスイッチは JEV のルールを切り替えます。メールボックスのエージェントによる一般的な処理は、連携で別に管理します。JEV がオフの間も、Gmail のメールは閲覧できます。",
    ],
    manageIntegrations: "連携を管理",
    note: {
      loading: "処理の設定を読み込み中…",
      unavailable:
        "処理の状態を表示できません。受信トレイを更新して再試行してください。",
      updating: "処理の設定を更新中…",
      notManager: "自動処理は、メールボックスの管理者が管理します。",
      empty: "自動処理を始めるには、受信トレイのルールを公開してください。",
      published: "オフにすると、JEV の分類とルールによる対応を一時停止します。",
      typesafe: "再開するには、連携で TypeSafe を接続してください。",
      eligibility:
        "現在のメールボックスの接続に合わせて、ルールを確認して公開してください。",
      paused:
        "オンにすると、保存したルールをこれから届くメールに再び適用します。",
    },
  },
});

type ProcessingText = (typeof PROCESSING_TEXT)["en"];

type Props = Readonly<{
  processing: MailProcessingState;
  canManage: boolean;
  integrationsPath: string;
  /** The settings of the open mailbox, where its limits are set. */
  settingsHref: string | null;
  onToggle: (enabled: boolean) => void;
  /** Opens the rules. Focus returns to the given control when they close. */
  onRules: (opener: HTMLElement | null) => void;
  /** Shows all mail of the mailbox, or Gmail's Spam. */
  onView: (view: "all" | "spam") => void;
}>;

export function MailProcessingMenu(props: Props): React.ReactNode {
  const language = useLanguage();
  const text = PROCESSING_TEXT[language];
  const words = INBOX_TEXT[language];
  const [infoOpen, setInfoOpen] = React.useState(false);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  /** The choice that moves focus, run when the menu has closed. */
  const selected = React.useRef<Choice | null>(null);
  React.useLayoutEffect(
    syncProcessingDialog.bind(null, dialog, trigger, infoOpen),
    [infoOpen],
  );
  const close = setInfoOpen.bind(null, false);
  const view = mailProcessingView(props.processing);
  const enabled = view?.rules.kind === "published";
  const canResume =
    view?.rules.kind === "paused" &&
    (view.readiness === "ready" || view.readiness === "history_expired");
  return (
    <>
      <Menu.Root>
        <Menu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            className="mail-icon-button"
            aria-label={text.inboxOptions}
          >
            <MoreHorizontal size={18} aria-hidden="true" />
          </button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            className="action-menu mail-processing-menu"
            aria-label={text.inboxOptions}
            align="end"
            sideOffset={6}
            collisionPadding={12}
            onCloseAutoFocus={finishMenuFocus.bind(
              null,
              dialog,
              trigger,
              selected,
              props,
            )}
          >
            <GlideHighlight target="[data-highlighted]" />
            <Menu.Group className="action-menu-section">
              <Menu.Label className="action-menu-heading">
                {text.show}
              </Menu.Label>
              <Menu.Item
                className="action-menu-item"
                onSelect={choose.bind(null, selected, "all")}
              >
                <Mails size={16} aria-hidden="true" /> {words.allMail}
              </Menu.Item>
              <Menu.Item
                className="action-menu-item"
                onSelect={choose.bind(null, selected, "spam")}
              >
                <OctagonAlert size={16} aria-hidden="true" /> {words.spam}
              </Menu.Item>
            </Menu.Group>
            <Menu.Label className="action-menu-heading">
              {words.inbox}
            </Menu.Label>
            {view === null ? (
              <Menu.Item className="action-menu-item" disabled>
                <span className="action-menu-copy">
                  <span>{text.automaticProcessing}</span>
                  <small>{text.jevApplies}</small>
                </span>
                <span className="mail-processing-state">
                  {props.processing.kind === "unavailable"
                    ? text.unavailable
                    : text.checking}
                </span>
              </Menu.Item>
            ) : (
              <Menu.CheckboxItem
                className="action-menu-item"
                checked={enabled}
                disabled={
                  props.processing.kind !== "ready" ||
                  !props.canManage ||
                  (!enabled && !canResume)
                }
                onCheckedChange={changeProcessing.bind(null, props.onToggle)}
                aria-describedby="mail-processing-menu-note"
              >
                <span
                  className="action-menu-icon mail-processing-check"
                  aria-hidden="true"
                >
                  <Menu.ItemIndicator>
                    <Check size={16} />
                  </Menu.ItemIndicator>
                </span>
                <span className="action-menu-copy">
                  <span>{text.automaticProcessing}</span>
                  <small>{text.jevApplies}</small>
                </span>
                <span className="mail-processing-state">
                  {props.processing.kind === "updating"
                    ? text.updating
                    : enabled
                      ? text.on
                      : text.off}
                </span>
              </Menu.CheckboxItem>
            )}
            <p id="mail-processing-menu-note" className="action-menu-heading">
              {processingNote(props, text)}
            </p>
            <Menu.Item
              className="action-menu-item"
              onSelect={setInfoOpen.bind(null, true)}
            >
              <Info size={16} aria-hidden="true" /> {text.privacy}
            </Menu.Item>
            <Menu.Item
              className="action-menu-item"
              onSelect={choose.bind(null, selected, "rules")}
            >
              <Settings2 size={16} aria-hidden="true" /> {text.reviewRules}
            </Menu.Item>
            {props.settingsHref === null ? null : (
              <Menu.Item className="action-menu-item" asChild>
                <a href={props.settingsHref}>
                  <Settings size={16} aria-hidden="true" />{" "}
                  {words.mailboxSettings}
                </a>
              </Menu.Item>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <dialog
        ref={dialog}
        className="connection-dialog mail-processing-dialog"
        aria-labelledby="mail-processing-dialog-title"
        onCancel={cancelDialog.bind(null, close)}
      >
        <DialogHeading
          id="mail-processing-dialog-title"
          title={text.privacy}
          close={close}
        />
        <div className="connection-dialog-content">
          {text.privacyParagraphs.map(renderParagraph)}
          <div className="mail-processing-dialog-actions">
            <a href={props.integrationsPath}>{text.manageIntegrations}</a>
            <button type="button" onClick={close}>
              {words.close}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function renderParagraph(text: string): React.ReactNode {
  return <p key={text}>{text}</p>;
}

function processingNote(props: Props, text: ProcessingText): string {
  const note = text.note;
  if (props.processing.kind === "loading") return note.loading;
  if (props.processing.kind === "unavailable") return note.unavailable;
  if (props.processing.kind === "updating") return note.updating;
  if (!props.canManage) return note.notManager;
  const view: MailOrganizationView = props.processing.view;
  if (view.rules.kind === "empty") return note.empty;
  if (view.rules.kind === "published") return note.published;
  if (view.readiness === "typesafe_unavailable") return note.typesafe;
  if (view.readiness === "eligibility_required") return note.eligibility;
  return note.paused;
}

function changeProcessing(
  onToggle: Props["onToggle"],
  checked: boolean | "indeterminate",
): void {
  if (typeof checked === "boolean") onToggle(checked);
}

type Choice = "rules" | "all" | "spam";

function choose(
  selected: React.RefObject<Choice | null>,
  choice: Choice,
): void {
  selected.current = choice;
}

/** The chosen view or panel takes focus, so the trigger does not take it. */
function finishMenuFocus(
  dialog: React.RefObject<HTMLDialogElement | null>,
  trigger: React.RefObject<HTMLButtonElement | null>,
  selected: React.RefObject<Choice | null>,
  props: Props,
  event: Event,
): void {
  const choice = selected.current;
  selected.current = null;
  if (choice !== null) {
    event.preventDefault();
    if (choice === "rules") props.onRules(trigger.current);
    else props.onView(choice);
  } else if (dialog.current?.open) event.preventDefault();
}

function syncProcessingDialog(
  dialog: React.RefObject<HTMLDialogElement | null>,
  trigger: React.RefObject<HTMLButtonElement | null>,
  open: boolean,
): void {
  const wasOpen = dialog.current?.open === true;
  syncDialog(dialog, open);
  if (wasOpen && !open) trigger.current?.focus();
}

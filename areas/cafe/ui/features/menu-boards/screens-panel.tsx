import React from "react";
import {
  isMenuScreenCode,
  parseMenuBoardSummaries,
  parseMenuScreenSummaries,
  type MenuBoardSummary,
  type MenuScreenSummary,
} from "@kiji-kinetics/cafe-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { DialogHeading, cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { Select } from "@kiji-kinetics/ui/select";
import { Button, EmptyState } from "@kiji-kinetics/ui/index";
import { MonitorPlay, Plus } from "lucide-react";
import { controlAnswer, controlRead, controlWrite } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import {
  defineMessages,
  MENU_LANGUAGE_NAMES,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { readMenuDraft } from "./menu-board-requests";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES, formatBoardTime } from "./menu-board-messages";
import "./menu-boards.css";

/**
 * Menu Designer › Screens (Plan 40B phase 1). A TV or a tablet opens `/tv`, which
 * shows a six-letter code. A member enters the code here and picks the
 * board that the screen plays. The list shows which screens are live; a
 * removed screen goes back to its code.
 */

type ScreensState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{
      kind: "ready";
      screens: readonly MenuScreenSummary[];
      boards: readonly MenuBoardSummary[];
      /** Plan 103: the menu's source language first, then its translations. */
      languages: readonly MenuLanguage[];
    }>
  | Readonly<{ kind: "failed" }>;

const REFRESH_MS = 15_000;

const MESSAGES = defineMessages({
  en: {
    changeRole: "Only staff, admins and owners can change a screen.",
    changeFailed: "The screen could not be changed. Try again.",
    screens: "Screens",
    lead: "A TV or a tablet that plays one of your menus.",
    summary: (count: number, live: number) =>
      `${count === 1 ? "1 screen" : `${count} screens`} · ${live} live`,
    addScreen: "Add a screen",
    notLoaded: "The screens could not be loaded. Reload the page.",
    menuFirst: "Make a menu first, then add the screen that plays it.",
    noScreens: "No screens yet.",
    menuFor: (screen: string) => `Menu for ${screen}`,
    languagesFor: (screen: string) => `Language of ${screen}`,
    removeQuestion: (screen: string) =>
      `Remove ${screen}? It goes back to its pairing code.`,
    remove: "Remove",
    /** The name that a new screen starts with. */
    defaultName: "Counter TV",
    openAddress: (address: React.ReactNode): React.ReactNode => (
      <>
        On the TV or tablet, open <strong>{address}</strong> in its browser. It
        shows a six-letter code.
      </>
    ),
    code: "Code from the screen",
    menuForThisScreen: "Menu for this screen",
    pairing: "Pairing…",
    pair: "Pair screen",
    pairFailure: {
      unknown:
        "No screen shows this code now. Check the code on the screen; a code lasts ten minutes.",
      used: "This code paired a screen already. Open /tv again on the screen for a new code.",
      role: "Only staff, admins and owners can add a screen.",
      limit: "This shop has 40 screens. Remove one before you add another.",
      boardMissing: "This menu no longer exists. Choose another menu.",
      failed: "The screen could not be paired. Try again.",
    },
    live: "Live",
    notConnected: "Not connected yet",
    offlineSince: (time: string) =>
      `Offline since ${time} · shows its saved copy`,
  },
  ja: {
    changeRole: "画面を変更できるのはスタッフ、管理者、オーナーだけです。",
    changeFailed: "画面を変更できませんでした。もう一度お試しください。",
    screens: "画面",
    lead: "メニューを表示するTVまたはタブレットです。",
    summary: (count, live) => `画面${count}台 · ${live}台が表示中`,
    addScreen: "画面を追加",
    notLoaded: "画面を読み込めませんでした。ページを再読み込みしてください。",
    menuFirst:
      "先にメニューを作ってから、そのメニューを表示する画面を追加してください。",
    noScreens: "画面はまだありません。",
    menuFor: (screen) => `${screen}のメニュー`,
    languagesFor: (screen) => `${screen}の表示言語`,
    removeQuestion: (screen) =>
      `${screen}を外しますか？ ペアリングコードの表示に戻ります。`,
    remove: "外す",
    defaultName: "カウンターのTV",
    openAddress: (address) => (
      <>
        TVまたはタブレットのブラウザで<strong>{address}</strong>
        を開いてください。6文字のコードが表示されます。
      </>
    ),
    code: "画面に表示されたコード",
    menuForThisScreen: "この画面のメニュー",
    pairing: "ペアリング中…",
    pair: "画面をペアリング",
    pairFailure: {
      unknown:
        "このコードを表示している画面はありません。画面のコードを確認してください。コードの有効期間は10分です。",
      used: "このコードはすでに画面とペアリング済みです。画面で /tv を開き直して、新しいコードを表示してください。",
      role: "画面を追加できるのはスタッフ、管理者、オーナーだけです。",
      limit: "このショップの画面は40台です。追加する前に、1台外してください。",
      boardMissing:
        "このメニューはもうありません。別のメニューを選んでください。",
      failed: "画面をペアリングできませんでした。もう一度お試しください。",
    },
    live: "表示中",
    notConnected: "まだ接続していません",
    offlineSince: (time) => `${time}からオフライン · 保存済みのコピーを表示中`,
  },
});

type Messages = (typeof MESSAGES)["en"];

export function MenuScreensPanel(props: Readonly<{ organisationId: string }>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const [state, setState] = React.useState<ScreensState>({ kind: "loading" });
  const [pairing, setPairing] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const reload = React.useCallback(async () => {
    setState(await readScreens(props.organisationId));
  }, [props.organisationId]);
  React.useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  const boards = state.kind === "ready" ? state.boards : [];
  const screens = state.kind === "ready" ? state.screens : [];
  const languages = state.kind === "ready" ? state.languages : [];
  const change = async (method: "PUT" | "DELETE", screenId: string, body?: unknown): Promise<void> => {
    const answer = await controlAnswer(
      controlWrite(controlPath(props.organisationId, `menu-screens/${encodeURIComponent(screenId)}`), method, body),
    );
    setMessage(answer.ok
      ? null
      : answer.status === 404
        ? messages.changeRole
        : messages.changeFailed);
    await reload();
  };
  // The sheet's title names the screens; each row says if it plays a saved copy.
  return <section className="menu-screens" aria-label={messages.screens}>
    <header className="menu-screens-header">
      <div>
        <p>{messages.lead}</p>
        {screens.length === 0 ? null : <p className="menu-screens-summary">
          {messages.summary(screens.length, screens.filter((screen) => screen.connected).length)}
        </p>}
      </div>
      <Button variant="primary" disabled={boards.length === 0} onClick={() => setPairing(true)}>
        <Plus size={16} aria-hidden="true" />
        {messages.addScreen}
      </Button>
    </header>
    {state.kind === "failed" ? <p className="description-draft-error" role="alert">
      {messages.notLoaded}
    </p> : null}
    {state.kind === "ready" && boards.length === 0 ? <p className="content-studio-menu-empty">
      {messages.menuFirst}
    </p> : null}
    {state.kind === "ready" && boards.length > 0 && screens.length === 0 ? <EmptyState
      title={messages.noScreens}
      description={messages.openAddress(`${window.location.origin}/tv`)}
      icon={<MonitorPlay size={20} />}
    /> : null}
    {message === null ? null : <p className="description-draft-error" role="alert">{message}</p>}
    {screens.length === 0 ? null : <ul className="menu-screens-list">
      {screens.map((screen) => <ScreenRow
        key={screen.screenId}
        screen={screen}
        boards={boards}
        languages={languages}
        onAssign={(boardId) => void change("PUT", screen.screenId, { boardId })}
        onLanguages={(chosen) => void change("PUT", screen.screenId, { languages: chosen })}
        onRemove={() => void change("DELETE", screen.screenId)}
      />)}
    </ul>}
    <PairDialog
      open={pairing}
      organisationId={props.organisationId}
      boards={boards}
      onClose={() => setPairing(false)}
      onPaired={async () => {
        setPairing(false);
        await reload();
      }}
    />
  </section>;
}

function ScreenRow(props: Readonly<{
  screen: MenuScreenSummary;
  boards: readonly MenuBoardSummary[];
  languages: readonly MenuLanguage[];
  onAssign: (boardId: string) => void;
  onLanguages: (languages: readonly MenuLanguage[]) => void;
  onRemove: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const [confirming, setConfirming] = React.useState(false);
  const { screen } = props;
  return <li className="menu-screens-row">
    <span className="menu-screens-icon" data-live={screen.connected ? "true" : "false"} aria-hidden="true">
      <MonitorPlay size={18} />
    </span>
    <div className="menu-screens-name">
      <strong>{screen.name}</strong>
      <span className="menu-screens-status" data-live={screen.connected ? "true" : "false"}>
        <span aria-hidden="true" />
        {screenStatus(screen, messages)}
      </span>
    </div>
    <div className="menu-screens-controls">
    <Select.Root
      items={props.boards.map((board) => ({ value: board.boardId, label: board.title }))}
      value={screen.boardId}
      onValueChange={(value) => {
        if (value !== null) props.onAssign(value);
      }}
    >
      <Select.Trigger size="sm" aria-label={messages.menuFor(screen.name)}><Select.Value /></Select.Trigger>
      <Select.Popup>{props.boards.map((board) => <Select.Item key={board.boardId} value={board.boardId}>{board.title}</Select.Item>)}</Select.Popup>
    </Select.Root>
    {props.languages.length > 1 ? <ScreenLanguages
      screen={screen}
      languages={props.languages}
      label={messages.languagesFor(screen.name)}
      onChange={props.onLanguages}
    /> : null}
    </div>
    {confirming ? <div className="menu-screens-confirm">
      <span>{messages.removeQuestion(screen.name)}</span>
      <Button variant="secondary" onClick={() => setConfirming(false)}>{shared.keep}</Button>
      <Button variant="danger" onClick={props.onRemove}>{messages.remove}</Button>
    </div> : <button type="button" className="menu-board-text-button" onClick={() => setConfirming(true)}>{messages.remove}</button>}
  </li>;
}

function PairDialog(props: Readonly<{
  open: boolean;
  organisationId: string;
  boards: readonly MenuBoardSummary[];
  onClose: () => void;
  onPaired: () => Promise<void>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState(messages.defaultName);
  const [boardId, setBoardId] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => syncDialog(dialog, props.open), [props.open]);
  React.useEffect(() => {
    if (props.open) {
      setCode("");
      setError(null);
      setBoardId((current) => current.length > 0 ? current : props.boards[0]?.boardId ?? "");
    }
  }, [props.open, props.boards]);
  const normalized = code.trim().toUpperCase();
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const answer = await controlAnswer(
      controlWrite(controlPath(props.organisationId, "menu-screens"), "POST", { code: normalized, name: name.trim(), boardId }),
    );
    const raw = answer.body;
    setBusy(false);
    if (answer.ok) {
      await props.onPaired();
      return;
    }
    setError(messages.pairFailure[pairFailure(isRecord(raw) ? raw.error : undefined)]);
  };
  return <dialog
    ref={dialog}
    className="menu-screens-dialog"
    aria-labelledby="menu-screens-pair-title"
    onCancel={cancelDialog.bind(null, props.onClose)}
  >
    <DialogHeading id="menu-screens-pair-title" title={messages.addScreen} close={props.onClose} />
    <form onSubmit={(event) => void submit(event)}>
      <p>{messages.openAddress(`${window.location.origin}/tv`)}</p>
      <label>
        <span>{messages.code}</span>
        <input
          className="menu-screens-code"
          value={code}
          maxLength={6}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(event) => setCode(event.target.value)}
          required
        />
      </label>
      <label>
        <span>{shared.name}</span>
        <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} required />
      </label>
      <label>
        <span>{messages.menuForThisScreen}</span>
        <Select.Root items={props.boards.map((board) => ({ value: board.boardId, label: board.title }))} value={boardId} onValueChange={(value) => { if (value !== null) setBoardId(value); }}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{props.boards.map((board) => <Select.Item key={board.boardId} value={board.boardId}>{board.title}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
      {error === null ? null : <p className="description-draft-error" role="alert">{error}</p>}
      <div className="menu-screens-dialog-actions">
        <Button variant="secondary" onClick={props.onClose}>{common.cancel}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !isMenuScreenCode(normalized) || name.trim().length === 0 || boardId.length === 0}
        >
          {busy ? messages.pairing : messages.pair}
        </Button>
      </div>
    </form>
  </dialog>;
}

function pairFailure(code: unknown): keyof Messages["pairFailure"] {
  switch (code) {
    case "menu_screen_code_unknown":
      return "unknown";
    case "menu_screen_code_used":
      return "used";
    case "organisation_role_insufficient":
      return "role";
    case "menu_screen_limit":
      return "limit";
    case "menu_board_missing":
      return "boardMissing";
    default:
      return "failed";
  }
}

/**
 * A screen's languages (Plan 103 D8): one language, or two, where the
 * second shows under each item name and section title. The menu's own
 * language is the empty list, so the screen follows a change of it.
 */
function ScreenLanguages(props: Readonly<{
  screen: MenuScreenSummary;
  languages: readonly MenuLanguage[];
  label: string;
  onChange: (languages: readonly MenuLanguage[]) => void;
}>): React.ReactNode {
  const [source] = props.languages;
  const choices: (readonly MenuLanguage[])[] = [];
  for (const first of props.languages) {
    choices.push([first]);
    for (const second of props.languages)
      if (second !== first) choices.push([first, second]);
  }
  const key = (languages: readonly MenuLanguage[]): string => languages.join("+");
  const items = choices.map((languages) => ({
    value: key(languages),
    label: languages.map((language) => MENU_LANGUAGE_NAMES[language]).join(" + "),
  }));
  const current =
    props.screen.languages.length === 0 && source !== undefined
      ? [source]
      : props.screen.languages;
  return <Select.Root
    items={items}
    value={key(current)}
    onValueChange={(value) => {
      const chosen = choices.find((languages) => key(languages) === value);
      if (chosen === undefined) return;
      props.onChange(chosen.length === 1 && chosen[0] === source ? [] : chosen);
    }}
  >
    <Select.Trigger size="sm" aria-label={props.label}><Select.Value /></Select.Trigger>
    <Select.Popup>{items.map((item) => <Select.Item key={item.value} value={item.value}>{item.label}</Select.Item>)}</Select.Popup>
  </Select.Root>;
}

function screenStatus(screen: MenuScreenSummary, messages: Messages): string {
  if (screen.connected) return messages.live;
  if (screen.lastSeenAt === null) return messages.notConnected;
  return messages.offlineSince(formatBoardTime(screen.lastSeenAt));
}

async function readScreens(organisationId: string): Promise<ScreensState> {
  // A refusal's body has no list either: each read is used as it came.
  const [screensAnswer, boardsAnswer, saved] = await Promise.all([
    controlAnswer(controlRead(controlPath(organisationId, "menu-screens"))),
    controlAnswer(controlRead(controlPath(organisationId, "menu-boards"))),
    readMenuDraft(organisationId),
  ]);
  const screensRaw = screensAnswer.body;
  const boardsRaw = boardsAnswer.body;
  const screens = isRecord(screensRaw) ? parseMenuScreenSummaries(screensRaw.screens) : null;
  const boards = isRecord(boardsRaw) ? parseMenuBoardSummaries(boardsRaw.boards) : null;
  // A menu that the person cannot read leaves the screens in its own language.
  const menu = saved?.draft ?? null;
  const languages = menu?.sourceLanguage === undefined || menu.sourceLanguage === null
    ? []
    : [menu.sourceLanguage, ...(menu.languages ?? [])];
  return screens === null || boards === null
    ? { kind: "failed" }
    : { kind: "ready", screens, boards, languages };
}

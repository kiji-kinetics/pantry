import React from "react";
import {
  parseMenuBoardVersions,
  type MenuBoardVersionSummary,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { controlAnswer, controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES, formatBoardTime } from "./menu-board-messages";
import { restoreBoardVersion, saveBoardVersion, type BoardChangeEnd } from "./menu-board-requests";
import "./board-history.css";

/**
 * The version history of a board (Plan 40B phase 5, slice 7). A person
 * names the board as it is, or restores a saved version. A restore is one
 * edit of the shared draft that every open editor sees at once; it first
 * saves the draft as "Before a restore", so restoring that undoes it.
 * Screens change only when a person publishes.
 */

const VERSION_LABEL_LIMIT = 80;

const MESSAGES = defineMessages({
  en: {
    menuHistory: "Menu history",
    menu: "Menu",
    versionSaved: "Version saved.",
    nameVersion: "Name this version",
    saveVersion: "Save version",
    notLoaded: "The history could not be loaded. Try again.",
    restored: (name: string, beforeRestore: string) =>
      `Restored “${name}”. To undo it, restore “${beforeRestore}” at the top. Screens change when you publish.`,
    restoring: "Restoring…",
    published: (label: string) => `Published: ${label}`,
    /** The names of the versions that Pantry saves itself. */
    created: "Menu made",
    beforeRestore: "Before a restore",
    auto: "Saved automatically",
    failure: {
      role: "Only staff, admins and owners can save or restore a version.",
      missing: "That version is no longer in the history.",
      failed: "The history could not be changed. Try again.",
    },
  },
  ja: {
    menuHistory: "メニューの履歴",
    menu: "メニュー",
    versionSaved: "版を保存しました。",
    nameVersion: "この版に名前を付ける",
    saveVersion: "版を保存",
    notLoaded: "履歴を読み込めませんでした。もう一度お試しください。",
    restored: (name, beforeRestore) =>
      `「${name}」を復元しました。元に戻すには、いちばん上の「${beforeRestore}」を復元してください。画面は公開したときに変わります。`,
    restoring: "復元中…",
    published: (label) => `公開: ${label}`,
    created: "メニューを作成",
    beforeRestore: "復元する前",
    auto: "自動保存",
    failure: {
      role: "版を保存・復元できるのはスタッフ、管理者、オーナーだけです。",
      missing: "その版は履歴にもうありません。",
      failed: "履歴を変更できませんでした。もう一度お試しください。",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

type HistoryState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; versions: readonly MenuBoardVersionSummary[] }>
  | Readonly<{ kind: "failed" }>;

export function BoardHistoryPanel(props: Readonly<{
  organisationId: string;
  boardId: string;
  editable: boolean;
  /** The draft revision that the editor shows; a new one reads the list again. */
  documentRevision: number | null;
  onClose: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const path = controlPath(props.organisationId, `menu-boards/${encodeURIComponent(props.boardId)}/versions`);
  const [history, setHistory] = React.useState<HistoryState>({ kind: "loading" });
  const [label, setLabel] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<Readonly<{ kind: "done" | "failed"; text: string }> | null>(null);
  React.useEffect(() => {
    let current = true;
    void readVersions(path).then((read) => {
      if (current) setHistory(read.ok ? { kind: "ready", versions: read.versions } : { kind: "failed" });
    });
    return () => {
      current = false;
    };
  }, [path, props.documentRevision]);
  const run = async (key: string, change: Promise<BoardChangeEnd>, done: string): Promise<boolean> => {
    setBusy(key);
    const changed = await change;
    // The list after the change, with the version that the board kept.
    const read = changed.ok ? await readVersions(path) : null;
    setBusy(null);
    if (changed.ok) {
      if (read?.ok === true) setHistory({ kind: "ready", versions: read.versions });
      setMessage({ kind: "done", text: done });
      return true;
    }
    setMessage({ kind: "failed", text: messages.failure[versionFailure(changed.code)] });
    return false;
  };
  const versions = history.kind === "ready" ? history.versions : [];
  return <aside className="menu-boards-drawer menu-board-history" aria-label={messages.menuHistory}>
    <header>
      <div>
        <span>{messages.menu}</span>
        <h3>{shared.history}</h3>
      </div>
      <button type="button" className="secondary" onClick={props.onClose}>{shared.done}</button>
    </header>
    {props.editable ? <form
      className="menu-board-history-save"
      onSubmit={(event) => {
        event.preventDefault();
        void run("save", saveBoardVersion(props.organisationId, props.boardId, label.trim()), messages.versionSaved).then((saved) => {
          if (saved) setLabel("");
        });
      }}
    >
      <label>
        <span>{messages.nameVersion}</span>
        <input value={label} maxLength={VERSION_LABEL_LIMIT} onChange={(event) => setLabel(event.target.value)} placeholder={shared.exampleMenuName} />
      </label>
      <button type="submit" className="secondary" disabled={busy !== null || label.trim().length === 0}>{messages.saveVersion}</button>
    </form> : null}
    {message === null ? null : <p className={message.kind === "failed" ? "description-draft-error" : "content-studio-published"} role={message.kind === "failed" ? "alert" : "status"}>
      {message.text}
    </p>}
    {history.kind === "failed" ? <p className="description-draft-error" role="alert">{messages.notLoaded}</p> : null}
    <ol className="menu-board-history-list">
      {versions.map((version) => <li key={version.versionId} data-version-kind={version.kind}>
        <div>
          <strong>{versionName(version, messages)}</strong>
          <span>
            {formatBoardTime(version.createdAt)}
            {version.createdBy === null ? "" : ` · ${version.createdBy}`}
          </span>
        </div>
        {props.editable ? <button
          type="button"
          className="secondary"
          disabled={busy !== null}
          aria-label={shared.restoreNamed(versionName(version, messages))}
          onClick={() => void run(
            version.versionId,
            restoreBoardVersion(props.organisationId, props.boardId, version.versionId),
            messages.restored(versionName(version, messages), messages.beforeRestore),
          )}
        >
          {busy === version.versionId ? messages.restoring : shared.restore}
        </button> : null}
      </li>)}
    </ol>
  </aside>;
}

function versionName(version: MenuBoardVersionSummary, messages: Messages): string {
  switch (version.kind) {
    case "named":
      return version.label;
    case "published":
      return messages.published(version.label);
    case "created":
      return messages.created;
    case "before_restore":
      return messages.beforeRestore;
    case "auto":
      return messages.auto;
    default:
      return version.kind satisfies never;
  }
}

type VersionResponse =
  | Readonly<{ ok: true; versions: readonly MenuBoardVersionSummary[] }>
  | Readonly<{ ok: false; failure: keyof Messages["failure"] }>;

async function readVersions(path: string): Promise<VersionResponse> {
  const answer = await controlAnswer(controlRead(path));
  const raw = answer.body;
  const versions = answer.ok && isRecord(raw) ? parseMenuBoardVersions(raw.versions) : null;
  if (versions !== null) return { ok: true, versions };
  return { ok: false, failure: versionFailure(isRecord(raw) ? raw.error : null) };
}

function versionFailure(code: unknown): keyof Messages["failure"] {
  return code === "organisation_role_insufficient"
    ? "role"
    : code === "menu_board_version_missing" ? "missing" : "failed";
}

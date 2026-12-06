import React from "react";
import { newConversationId, type ConversationId } from "@kiji-kinetics/control-api";
import type { CollaborationAgentActivity } from "@kiji-kinetics/collaboration";
import {
  menuBoardElementProps,
  type MenuBoardElement,
  type MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt/board";
import { captureBakeryBrowserContext } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-browser-context";
import { boardChat } from "@kiji-kinetics/area-cafe-contract/ui/features/menu-boards/board-chat";
import { controlAnswer, controlRead, controlWrite } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import type { MenuBoardClient } from "./board-client";
import "./prompt-edit.css";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";

/**
 * Prompt to edit (Plan 40B phase 5, slice 9): the person selects elements
 * and tells the agent what to change. The message goes to a new Portal chat
 * with the board page, so the agent knows what "this" is. The agent edits
 * the shared draft with its own board tools, under the person's own checks;
 * the person sees the change at once and can undo it here.
 */

type Ask =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "sending" }>
  | Readonly<{
      kind: "asked";
      conversationId: ConversationId;
      /** The selected elements as they were when the person asked. */
      before: readonly MenuBoardElement[];
      /** The words that the person sent, to ask again after a permission. */
      words: string;
      /** The chat's answers before this request; a new one is the reply. */
      answersBefore: number;
      reply: string | null;
      /**
       * A step that the platform held: this private chat's words may reach
       * the shared board only when the person allows it.
       */
      held: string | null;
      /** The agent's label showed on one of them. */
      byAgent: string | null;
      undone: boolean;
    }>
  | Readonly<{ kind: "failed"; message: string }>;

const REPLY_POLL_MS = 1_500;

const MESSAGES = defineMessages({
  en: {
    noAnswer: "Sous Chef did not answer. Open the chat for details.",
    connectAi: "Connect an AI before you ask the agent.",
    notSent: "The request could not be sent. Try again.",
    /** The line under the person's words that names the selection for the agent. */
    about: (names: readonly string[], menu: string) =>
      `(About the selected ${names.map((name) => name.toLowerCase()).join(", ")} on the menu “${menu}”.)`,
    permissionNotSaved:
      "The permission could not be saved. Allow it under Permission requests in the account menu.",
    ask: "Ask the agent",
    askToChange: (count: number) =>
      `Ask Sous Chef to change ${count === 1 ? "this element" : `these ${count} elements`}`,
    placeholder: "Say that the soup changes every day",
    sending: "Sending…",
    askSousChef: "Ask Sous Chef",
    working: "Sous Chef is working on it…",
    needsPermission:
      "Sous Chef needs your permission to put the words of this chat on the shared menu.",
    allow: "Allow and ask again",
    changed: (agent: string | null, names: readonly string[]) =>
      `${agent === null ? "Changed since you asked" : `${agent} changed`}: ${names.join(", ")}.`,
    undoChanges: (agent: string | null) =>
      agent === null ? "Undo these changes" : `Undo ${agent}’s change`,
    undone: "Undone. Your menu has the words again.",
    bringBack: "Bring the change back",
    openChat: "Open the chat",
  },
  ja: {
    noAnswer:
      "Sous Chefから返答がありませんでした。詳しくはチャットを開いてください。",
    connectAi: "エージェントに頼む前に、AIを接続してください。",
    notSent: "依頼を送信できませんでした。もう一度お試しください。",
    about: (names, menu) =>
      `（メニュー「${menu}」で選択中の${names.join("、")}について）`,
    permissionNotSaved:
      "許可を保存できませんでした。アカウントメニューの「権限リクエスト」で許可してください。",
    ask: "エージェントに頼む",
    askToChange: (count) =>
      `${count === 1 ? "この要素" : `選択中の${count}件の要素`}の変更をSous Chefに頼む`,
    placeholder: "例: スープは日替わりと書いて",
    sending: "送信中…",
    askSousChef: "Sous Chefに頼む",
    working: "Sous Chefが作業中です…",
    needsPermission:
      "Sous Chefがこのチャットの文章を共有メニューに載せるには、あなたの許可が必要です。",
    allow: "許可してもう一度頼む",
    changed: (agent, names) =>
      `${agent === null ? "依頼後に変更された要素" : `${agent}が変更した要素`}：${names.join("、")}。`,
    undoChanges: (agent) =>
      agent === null ? "これらの変更を元に戻す" : `${agent}の変更を元に戻す`,
    undone: "元に戻しました。メニューの文章は元どおりです。",
    bringBack: "変更をやり直す",
    openChat: "チャットを開く",
  },
});

export function PromptEdit(props: Readonly<{
  organisationId: string;
  board: MenuBoardSnapshot;
  selection: readonly MenuBoardElement[];
  agents: readonly CollaborationAgentActivity[];
  editable: boolean;
  client: React.RefObject<MenuBoardClient | null>;
}>): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const names = MENU_BOARD_MESSAGES[language].elementNames;
  const [text, setText] = React.useState("");
  const [ask, setAsk] = React.useState<Ask>({ kind: "idle" });
  const conversationId = ask.kind === "asked" ? ask.conversationId : null;
  const waiting = ask.kind === "asked" && ask.reply === null;
  const answersBefore = ask.kind === "asked" ? ask.answersBefore : 0;
  // The agent's reply, read from the chat until the turn ends.
  React.useEffect(() => {
    if (conversationId === null || !waiting) return;
    let current = true;
    const timer = setInterval(() => {
      void boardChat(language).read(props.organisationId, conversationId).then((data) => {
        const chat = data.conversation;
        if (!current || chat === null || chat.work.kind !== "ready") return;
        const answers = chat.messages.filter((message) => message.kind === "assistant");
        if (answers.length <= answersBefore) return;
        const answer = answers.at(-1);
        void heldStep(props.organisationId, conversationId).then((held) => {
          if (!current) return;
          setAsk((state) => state.kind === "asked" && state.conversationId === conversationId
            ? { ...state, reply: answer?.text ?? messages.noAnswer, held }
            : state);
        });
      }).catch(() => undefined);
    }, REPLY_POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [props.organisationId, conversationId, waiting, answersBefore, language, messages.noAnswer]);
  // The agent's label on a selected element names it as the author.
  const asked = ask.kind === "asked" ? ask : null;
  const agentOnSelection = asked === null ? undefined : props.agents.find((activity) =>
    asked.before.some((element) => element.id === activity.target));
  React.useEffect(() => {
    if (agentOnSelection === undefined) return;
    setAsk((state) => state.kind === "asked" && state.byAgent === null
      ? { ...state, byAgent: agentOnSelection.agent.displayName }
      : state);
  }, [agentOnSelection]);
  const changed = asked === null ? [] : changedSince(asked.before, props.board);
  /** Sends the words in a new chat, or again in the same chat. */
  const sendWords = async (words: string, previous: Variant<Ask, "asked"> | null): Promise<void> => {
    setAsk({ kind: "sending" });
    try {
      const data = await boardChat(language).read(props.organisationId, previous?.conversationId ?? null);
      const model = data.conversation?.model ?? (data.model.kind === "ready" ? data.model.selected : null);
      if (model === null) {
        setAsk({ kind: "failed", message: messages.connectAi });
        return;
      }
      const id = previous?.conversationId ?? newConversationId();
      await boardChat(language).send(props.organisationId, {
        conversationId: id,
        requestId: crypto.randomUUID(),
        model,
        text: words,
        browserContext: await captureBakeryBrowserContext(props.organisationId, id),
      });
      setAsk({
        kind: "asked",
        conversationId: id,
        before: previous?.before ?? props.selection,
        words,
        answersBefore: data.conversation?.messages.filter((message) => message.kind === "assistant").length ?? 0,
        reply: null,
        held: null,
        byAgent: null,
        undone: false,
      });
    } catch (error) {
      setAsk({ kind: "failed", message: error instanceof Error ? error.message : messages.notSent });
    }
  };
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const instruction = text.trim();
    if (instruction.length === 0 || props.selection.length === 0) return;
    const selected = props.selection.map((element) => names[element.kind]);
    setText("");
    await sendWords(`${instruction}\n\n${messages.about(selected, props.board.title)}`, null);
  };
  /** The person allows the held step and asks again with the same words. */
  const allow = async (held: string, previous: Variant<Ask, "asked">): Promise<void> => {
    const answer = await controlAnswer(controlWrite(
      controlPath(props.organisationId, `access-control/held-outputs/${encodeURIComponent(held)}/decision`),
      "POST",
      { decision: "allow" },
    ));
    if (!answer.ok) {
      setAsk({ kind: "failed", message: messages.permissionNotSaved });
      return;
    }
    await sendWords(previous.words, previous);
  };
  if (!props.editable) return null;
  return <section className="menu-board-prompt" aria-label={messages.ask}>
    <form onSubmit={(event) => void submit(event)}>
      <label>
        <span>{messages.askToChange(props.selection.length)}</span>
        <textarea
          value={text}
          rows={2}
          maxLength={2000}
          placeholder={messages.placeholder}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button type="submit" className="secondary" disabled={ask.kind === "sending" || waiting || text.trim().length === 0}>
        {ask.kind === "sending" ? messages.sending : messages.askSousChef}
      </button>
    </form>
    {ask.kind === "failed" ? <p className="description-draft-error" role="alert">{ask.message}</p> : null}
    {asked === null ? null : <div className="menu-board-prompt-result" role="status">
      <p>{asked.reply === null ? messages.working : asked.reply}</p>
      {asked.held === null ? null : <>
        <p>{messages.needsPermission}</p>
        <button type="button" className="secondary" onClick={() => void allow(asked.held ?? "", asked)}>
          {messages.allow}
        </button>
      </>}
      {changed.length > 0 && !asked.undone ? <>
        <p>{messages.changed(asked.byAgent, changed.map((element) => names[element.kind]))}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            props.client.current?.restoreElements(changed);
            setAsk({ ...asked, undone: true });
          }}
        >
          {messages.undoChanges(asked.byAgent)}
        </button>
      </> : null}
      {asked.undone ? <>
        <p>{messages.undone}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            // The undo was this person's own edit, so their Undo takes it back.
            props.client.current?.undo();
            setAsk({ ...asked, undone: false });
          }}
        >
          {messages.bringBack}
        </button>
      </> : null}
      {chatLink(asked.conversationId, messages.openChat)}
    </div>}
  </section>;
}

/** The held step of this chat, if the platform holds one, or null. */
async function heldStep(organisationId: string, conversationId: ConversationId): Promise<string | null> {
  const answer = await controlAnswer(controlRead(controlPath(organisationId, "access-control/permission-requests")));
  const raw = answer.body;
  if (!answer.ok || typeof raw !== "object" || raw === null) return null;
  const held = Reflect.get(raw, "heldOutputs");
  if (!Array.isArray(held)) return null;
  for (const entry of held as unknown[])
    if (typeof entry === "object" && entry !== null && Reflect.get(entry, "conversationId") === conversationId) {
      const id = Reflect.get(entry, "requestId");
      if (typeof id === "string" && /^[0-9a-f]{32}$/u.test(id)) return id;
    }
  return null;
}

/** The asked elements, as they were, that differ from the board now. */
function changedSince(before: readonly MenuBoardElement[], board: MenuBoardSnapshot): MenuBoardElement[] {
  const now = new Map([...board.elements, ...board.unplaced].map((element) => [element.id, element]));
  return before.filter((element) => {
    const current = now.get(element.id);
    return current === undefined || signature(current) !== signature(element);
  });
}

function signature(element: MenuBoardElement): string {
  return JSON.stringify([menuBoardElementProps(element), element.placement]);
}

/** A link to the chat, beside the Portal's own pages. */
function chatLink(conversationId: ConversationId, label: string): React.ReactNode {
  const path = window.location.pathname;
  if (!path.startsWith("/portal/")) return null;
  const href = `${path.replace(/\/[^/]*$/u, "/chat")}?conversation=${encodeURIComponent(conversationId)}`;
  return <a href={href}>{label}</a>;
}

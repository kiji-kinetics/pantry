// The board editor in another language (Plan 103 D8). A switch shows the
// board in the menu's source language or in one of its translations. In a
// translation, a text field of the selected element edits the translation:
// the source text shows as its placeholder, and a mark says when a guest
// would read the source text.
import React from "react";
import { Button, SegmentedChoice } from "@kiji-kinetics/ui/index";
import {
  translationState,
  type MenuDraftSnapshot,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  MENU_BOARD_TEXT_LIMIT,
  type MenuBoardElement,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  defineMessages,
  MENU_LANGUAGE_NAMES,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { MenuBoardClient } from "./board-client";

const MESSAGES = defineMessages({
  en: {
    showIn: "Show the board in",
    missing: "Not translated: the screen shows the source text.",
    outdated: "The source changed: the screen shows the source text.",
    agent: "Translated by Sous Chef.",
    check: "Mark as checked",
  },
  ja: {
    showIn: "ボードの表示言語",
    missing: "未翻訳：画面には元の文が表示されます。",
    outdated: "元の文が変更されました：画面には元の文が表示されます。",
    agent: "Sous Chef が翻訳しました。",
    check: "確認済みにする",
  },
});

/** The menu's languages, its source first; empty for a menu in one language. */
export function menuLanguages(menu: MenuDraftSnapshot): readonly MenuLanguage[] {
  return menu.sourceLanguage === undefined || menu.sourceLanguage === null
    ? []
    : [menu.sourceLanguage, ...(menu.languages ?? [])];
}

/**
 * The language that the editor shows. Null shows the source language; a
 * language the menu no longer has also shows the source language.
 */
export function shownLanguage(
  menu: MenuDraftSnapshot,
  showing: MenuLanguage | null,
): MenuLanguage | null {
  return showing !== null && (menu.languages ?? []).includes(showing)
    ? showing
    : null;
}

export function BoardLanguageSwitch(props: Readonly<{
  menu: MenuDraftSnapshot;
  showing: MenuLanguage | null;
  onShow: (language: MenuLanguage | null) => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const languages = menuLanguages(props.menu);
  const [source] = languages;
  if (source === undefined || languages.length < 2) return null;
  return (
    <div className="menu-boards-language">
      <SegmentedChoice
        label={messages.showIn}
        options={languages.map((language) => ({
          value: language,
          label: MENU_LANGUAGE_NAMES[language],
          lang: language,
        }))}
        value={shownLanguage(props.menu, props.showing) ?? source}
        onChange={(language) => props.onShow(language === source ? null : language)}
      />
    </div>
  );
}

/** One text prop of the selected element, in a translation language. */
export function TranslationField(props: Readonly<{
  element: MenuBoardElement;
  prop: string;
  label: string;
  language: MenuLanguage;
  editable: boolean;
  client: React.RefObject<MenuBoardClient | null>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const source = String(
    (props.element as unknown as Readonly<Record<string, unknown>>)[props.prop] ?? "",
  );
  const translation = props.element.translations?.[props.language]?.[props.prop];
  const state = translationState(source, translation);
  const note =
    source.trim().length === 0
      ? null
      : state === "missing"
        ? messages.missing
        : state === "outdated"
          ? messages.outdated
          : translation?.by === "agent"
            ? messages.agent
            : null;
  return (
    <label data-translation-state={state}>
      <span>
        {props.label} · {MENU_LANGUAGE_NAMES[props.language]}
      </span>
      <input
        lang={props.language}
        value={translation?.text ?? ""}
        placeholder={source}
        maxLength={MENU_BOARD_TEXT_LIMIT}
        disabled={!props.editable}
        onChange={(event) =>
          props.client.current?.translate({
            elementId: props.element.id,
            prop: props.prop,
            language: props.language,
            text: event.target.value,
          })
        }
      />
      {note === null ? null : <small>{note}</small>}
      {translation !== undefined &&
      (state === "outdated" || translation.by === "agent") ? (
        <Button
          variant="secondary"
          disabled={!props.editable}
          onClick={() =>
            props.client.current?.confirmTranslation(
              props.element.id,
              props.prop,
              props.language,
            )
          }
        >
          {messages.check}
        </Button>
      ) : null}
    </label>
  );
}

// The languages of the shared menu (Plan 103): the source language, the
// translation languages, and the sheet where people translate the menu. A
// translation that Sous Chef wrote keeps its mark until a person checks it
// or edits it; an outdated one shows its source text to a buyer.
import React from "react";
import { Button, ConfirmInPlace, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import {
  MENU_TEXT_LIMIT,
  menuTexts,
  translationState,
  type MenuDraftSnapshot,
  type MenuText,
  type MenuTextTarget,
  type MenuTranslationState,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  defineMessages,
  isMenuLanguage,
  MENU_LANGUAGE_NAMES,
  MENU_LANGUAGES,
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { assertNever } from "@kiji-kinetics/std";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { MenuDraftClient } from "./menu-client";
import "./menu-languages.css";

const MESSAGES = defineMessages({
  en: {
    languages: "Menu languages",
    sourceLanguage: "Written in",
    chooseLanguage: "Choose a language",
    chooseFirst: "Choose the language of the menu, then add a translation.",
    add: (language: string) => `Add ${language}`,
    remove: (language: string) => `Remove ${language}…`,
    removeQuestion: (language: string) => `Remove ${language}?`,
    removeConsequence: (count: number) =>
      count === 1
        ? "Its 1 translation is deleted. Guests then read the menu in its own language."
        : `Its ${count} translations are deleted. Guests then read the menu in its own language.`,
    removeConfirm: "Remove",
    editIn: "Edit in",
    menuName: "Menu name",
    section: "Section",
    itemName: "Item name",
    description: "Description",
    optionGroup: "Option group",
    option: "Option",
    translationOf: (label: string, language: string) => `${label} in ${language}`,
    state: {
      missing: "Not translated: guests read the source text",
      outdated: "Source changed: guests read the source text",
      agent: "Translated by Sous Chef",
      current: "Translated",
    },
    check: "Mark as checked",
    counts: (language: string, count: number) =>
      count === 1
        ? `${language}: 1 text shows the source text.`
        : `${language}: ${count} texts show the source text.`,
  },
  ja: {
    languages: "メニューの言語",
    sourceLanguage: "作成言語",
    chooseLanguage: "言語を選択",
    chooseFirst: "メニューの作成言語を選んでから、翻訳を追加してください。",
    add: (language) => `${language}を追加`,
    remove: (language) => `${language}を削除…`,
    removeQuestion: (language) => `${language}を削除しますか？`,
    removeConsequence: (count) =>
      `${count}件の翻訳が削除されます。お客様にはメニューの作成言語で表示されます。`,
    removeConfirm: "削除",
    editIn: "編集する言語",
    menuName: "メニュー名",
    section: "セクション",
    itemName: "商品名",
    description: "説明",
    optionGroup: "オプショングループ",
    option: "オプション",
    translationOf: (label, language) => `${label}（${language}）`,
    state: {
      missing: "未翻訳：お客様には元の文が表示されます",
      outdated: "元の文が変更されました：お客様には元の文が表示されます",
      agent: "Sous Chef が翻訳",
      current: "翻訳済み",
    },
    check: "確認済みにする",
    counts: (language, count) =>
      `${language}：${count}件は元の文で表示されます。`,
  },
});

type Messages = (typeof MESSAGES)["en"];

/**
 * The language row of the menu: the source language, each translation
 * language with Add or Remove, and the language that the sheet shows.
 */
export function MenuLanguageBar(props: Readonly<{
  draft: MenuDraftSnapshot;
  readOnly: boolean;
  client: React.RefObject<MenuDraftClient | null>;
  showing: MenuLanguage | null;
  onShow: (language: MenuLanguage | null) => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const source = props.draft.sourceLanguage ?? null;
  const languages = props.draft.languages ?? [];
  const sourceItems = [
    ...(source === null ? [{ value: "", label: messages.chooseLanguage }] : []),
    ...MENU_LANGUAGES.map((language) => ({
      value: language,
      label: MENU_LANGUAGE_NAMES[language],
    })),
  ];
  const setSource = (value: string | null): void => {
    if (!isMenuLanguage(value) || value === source) return;
    props.client.current?.setLanguages(
      value,
      languages.filter((language) => language !== value),
    );
    props.onShow(null);
  };
  return (
    <div className="menu-language-bar" role="group" aria-label={messages.languages}>
      <label className="menu-language-source">
        <span>{messages.sourceLanguage}</span>
        <Select.Root
          items={sourceItems}
          value={source ?? ""}
          disabled={props.readOnly}
          onValueChange={setSource}
        >
          <Select.Trigger size="sm" aria-label={messages.sourceLanguage}>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {sourceItems.map((item) => (
              <Select.Item key={item.value} value={item.value}>
                {item.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      {source === null ? (
        <p className="menu-language-note">{messages.chooseFirst}</p>
      ) : (
        MENU_LANGUAGES.filter((language) => language !== source).map(
          (language) =>
            languages.includes(language) ? (
              <ConfirmInPlace
                key={language}
                label={messages.remove(MENU_LANGUAGE_NAMES[language])}
                question={messages.removeQuestion(MENU_LANGUAGE_NAMES[language])}
                consequence={messages.removeConsequence(
                  translationCount(props.draft, language),
                )}
                confirmLabel={messages.removeConfirm}
                labelVariant="secondary"
                busy={props.readOnly}
                onConfirm={() => {
                  props.client.current?.setLanguages(
                    source,
                    languages.filter((candidate) => candidate !== language),
                  );
                  if (props.showing === language) props.onShow(null);
                }}
              />
            ) : (
              <Button
                key={language}
                variant="secondary"
                disabled={
                  props.readOnly || languages.length >= MENU_TRANSLATION_LIMIT
                }
                onClick={() =>
                  props.client.current?.setLanguages(source, [
                    ...languages,
                    language,
                  ])
                }
              >
                {messages.add(MENU_LANGUAGE_NAMES[language])}
              </Button>
            ),
        )
      )}
      {source !== null && languages.length > 0 ? (
        <SegmentedChoice
          label={messages.editIn}
          options={[source, ...languages].map((language) => ({
            value: language,
            label: MENU_LANGUAGE_NAMES[language],
            lang: language,
          }))}
          value={props.showing ?? source}
          onChange={(language) =>
            props.onShow(language === source ? null : language)
          }
        />
      ) : null}
    </div>
  );
}

/** Every text of the menu beside its translation in one language. */
export function MenuTranslationSheet(props: Readonly<{
  draft: MenuDraftSnapshot;
  language: MenuLanguage;
  readOnly: boolean;
  client: React.RefObject<MenuDraftClient | null>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const source = props.draft.sourceLanguage ?? undefined;
  const texts = menuTexts(props.draft).filter(
    (text) => text.source.trim().length > 0,
  );
  return (
    <ol className="menu-translation-sheet" lang={source}>
      {texts.map((text) => {
        const translation = text.translations[props.language];
        const state = translationState(text.source, translation);
        const label = textLabel(text.target, props.draft, messages);
        const shown = stateLabel(state, translation?.by, messages);
        const multiline = text.target.kind === "item_description";
        const write = (
          event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
        ): void =>
          props.client.current?.translate({
            target: text.target,
            language: props.language,
            text: event.currentTarget.value,
          });
        const fieldProps = {
          "aria-label": messages.translationOf(
            label,
            MENU_LANGUAGE_NAMES[props.language],
          ),
          lang: props.language,
          value: translation?.text ?? "",
          maxLength: MENU_TEXT_LIMIT,
          readOnly: props.readOnly,
          onChange: write,
        };
        return (
          <li
            key={targetKey(text.target)}
            className="menu-translation-row"
            data-state={state}
            data-by={translation?.by}
          >
            <span className="menu-translation-label">{label}</span>
            <p className="menu-translation-source">{text.source}</p>
            {multiline ? (
              <textarea rows={2} {...fieldProps} />
            ) : (
              <input {...fieldProps} />
            )}
            <span className="menu-translation-state">{shown}</span>
            {translation !== undefined &&
            (state === "outdated" || translation.by === "agent") ? (
              <Button
                variant="secondary"
                disabled={props.readOnly}
                onClick={() =>
                  props.client.current?.confirmTranslation(
                    text.target,
                    props.language,
                  )
                }
              >
                {messages.check}
              </Button>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * After a publication: for each translation language, how many texts a
 * guest reads in the source language.
 */
export function MenuSourceTextNote(props: Readonly<{
  counts: Readonly<Partial<Record<MenuLanguage, number>>>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const lines = MENU_LANGUAGES.flatMap((language) => {
    const count = props.counts[language];
    return count === undefined || count === 0
      ? []
      : [messages.counts(MENU_LANGUAGE_NAMES[language], count)];
  });
  return lines.length === 0 ? null : (
    <p className="menu-language-note">{lines.join(" ")}</p>
  );
}

function translationCount(
  draft: MenuDraftSnapshot,
  language: MenuLanguage,
): number {
  return menuTexts(draft).filter(
    (text: MenuText) => text.translations[language] !== undefined,
  ).length;
}

function textLabel(
  target: MenuTextTarget,
  draft: MenuDraftSnapshot,
  messages: Messages,
): string {
  switch (target.kind) {
    case "menu_title":
      return messages.menuName;
    case "section_title":
      return messages.section;
    case "item_name":
      return messages.itemName;
    case "item_description": {
      const item = draft.items.find((candidate) => candidate.id === target.itemId);
      return item === undefined
        ? messages.description
        : `${messages.description} · ${item.displayName}`;
    }
    case "option_group_name":
      return messages.optionGroup;
    case "option_name": {
      const group = draft.optionGroups?.find((candidate) => candidate.id === target.groupId);
      return group === undefined
        ? messages.option
        : `${messages.option} · ${group.name}`;
    }
    default:
      return assertNever(target);
  }
}

function stateLabel(
  state: MenuTranslationState,
  by: "person" | "agent" | undefined,
  messages: Messages,
): string {
  switch (state) {
    case "missing":
      return messages.state.missing;
    case "outdated":
      return messages.state.outdated;
    case "current":
      return by === "agent" ? messages.state.agent : messages.state.current;
    default:
      return assertNever(state);
  }
}

function targetKey(target: MenuTextTarget): string {
  switch (target.kind) {
    case "menu_title":
      return "menu";
    case "section_title":
      return `section:${target.sectionId}`;
    case "item_name":
      return `name:${target.itemId}`;
    case "item_description":
      return `description:${target.itemId}`;
    case "option_group_name":
      return `option-group:${target.groupId}`;
    case "option_name":
      return `option:${target.groupId}:${target.optionId}`;
    default:
      return assertNever(target);
  }
}

import React from "react";
import { Select } from "@kiji-kinetics/ui/select";
import { Switch } from "@kiji-kinetics/ui/index";
import {
  MENU_BOARD_ITEM_ROWS,
  MENU_BOARD_DEFAULT_STYLE,
  MENU_BOARD_STYLE_PRESETS,
  MENU_BOARD_STYLE_TOKENS,
  MENU_BOARD_TYPE_BASE_LIMITS,
  MENU_BOARD_TYPE_RATIOS,
  READABLE_CONTRAST,
  contrastRatio,
  type MenuBoardColorToken,
  type MenuBoardFontFamily,
  type MenuBoardStyle,
  type MenuBoardTypeRatio,
} from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuBoardClient } from "./board-client";
import { boardColors } from "./board-view";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import "./board-style-panel.css";

/**
 * A board's style tokens (Plan 40B phase 5): a preset, four colours, the
 * fonts of headings and text, and the type scale. Every board, screen and
 * preview reads the same tokens. A token that is not set keeps the default.
 *
 * Without the design tools the panel shows the presets, the two fonts and
 * three text sizes. The design tools add the exact colours with their
 * contrast, the type scale and the item rows. A contrast that is hard to
 * read shows in both.
 */

const MESSAGES = defineMessages({
  en: {
    menuStyle: "Menu style",
    style: "Style",
    useDefault: "Use the default",
    presets: "Presets",
    colours: "Colours",
    /** The colour tokens, in the order of the panel. */
    colors: {
      background: "Background",
      surface: "Cards",
      ink: "Text",
      accent: "Accent",
    } satisfies Record<MenuBoardColorToken, string>,
    textOnBackground: "Text on the background",
    textOnCards: "Text on cards",
    accentOnBackground: "Accent on the background",
    hardToRead: (ratio: number) =>
      `Hard to read from across the shop. Use at least ${ratio} : 1.`,
    headings: "Headings",
    /** The body text: its font, and its step of the type scale. */
    body: "Text",
    fonts: {
      serif: "Serif",
      sans: "Sans serif",
      rounded: "Rounded",
      mono: "Monospace",
    } satisfies Record<MenuBoardFontFamily, string>,
    textSize: "Text size",
    /** The three text sizes of the simple panel. */
    textSizes: { small: "Small", medium: "Medium", large: "Large" },
    scale: "Scale",
    ratios: {
      "1.125": "1.125 · gentle",
      "1.2": "1.2 · calm",
      "1.25": "1.25 · balanced",
      "1.333": "1.333 · clear",
      "1.414": "1.414 · strong",
      "1.5": "1.5 · bold",
    } satisfies Record<MenuBoardTypeRatio, string>,
    typeScale: "Type scale",
    steps: {
      display: "Large display",
      menuTitle: "Menu title",
      featured: "Featured item",
      itemName: "Item name",
      small: "Small text",
    },
    units: "Sizes are menu units: a landscape menu is 1600 wide.",
    designTools: "Design tools",
    designToolsHint: "Rulers, alignment, layout, exact colours and sizes",
  },
  ja: {
    menuStyle: "メニューのスタイル",
    style: "スタイル",
    useDefault: "既定に戻す",
    presets: "プリセット",
    colours: "色",
    colors: {
      background: "背景",
      surface: "カード",
      ink: "文字",
      accent: "アクセント",
    },
    textOnBackground: "背景の上の文字",
    textOnCards: "カードの上の文字",
    accentOnBackground: "背景の上のアクセント",
    hardToRead: (ratio) =>
      `店内の離れた場所からは読みにくい配色です。${ratio} : 1 以上にしてください。`,
    headings: "見出し",
    body: "本文",
    fonts: {
      serif: "明朝体",
      sans: "ゴシック体",
      rounded: "丸ゴシック体",
      mono: "等幅",
    },
    textSize: "文字サイズ",
    textSizes: { small: "小", medium: "中", large: "大" },
    scale: "比率",
    ratios: {
      "1.125": "1.125 · ゆるやか",
      "1.2": "1.2 · おだやか",
      "1.25": "1.25 · バランス",
      "1.333": "1.333 · くっきり",
      "1.414": "1.414 · 強め",
      "1.5": "1.5 · 大胆",
    },
    typeScale: "文字サイズの段階",
    steps: {
      display: "特大の表示",
      menuTitle: "メニュー名",
      featured: "おすすめ商品",
      itemName: "商品名",
      small: "小さな文字",
    },
    units: "サイズはメニューの単位です。横向きのメニューは幅1600です。",
    designTools: "デザインツール",
    designToolsHint: "定規、整列、レイアウト、正確な色とサイズ",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The three text sizes of the simple panel, as the base of the type scale. */
const TEXT_SIZES: readonly Readonly<{ name: keyof Messages["textSizes"]; base: number; upTo: number }>[] = [
  { name: "small", base: 16, upTo: 16 },
  { name: "medium", base: 18, upTo: 20 },
  { name: "large", base: 22, upTo: Number.POSITIVE_INFINITY },
];

/** The steps of the type scale that the design tools list, with their names. */
const SCALE_STEPS: readonly Readonly<{ step: number; name: keyof Messages["steps"] | "body" }>[] = [
  { step: 7, name: "display" },
  { step: 6, name: "menuTitle" },
  { step: 3, name: "featured" },
  { step: 1, name: "itemName" },
  { step: 0, name: "body" },
  { step: -1, name: "small" },
];

const DEFAULTS = MENU_BOARD_DEFAULT_STYLE;

export function BoardStylePanel(props: Readonly<{
  style: MenuBoardStyle;
  editable: boolean;
  client: React.RefObject<MenuBoardClient | null>;
  designTools: boolean;
  onDesignTools: (on: boolean) => void;
}>): React.ReactNode {
  const { style, designTools } = props;
  const set = (changes: Partial<Record<keyof MenuBoardStyle, string | number | null>>): void => {
    props.client.current?.setStyle(changes);
  };
  const resolved = { ...DEFAULTS, ...style, ...boardColors(style) };
  const textContrast = contrastRatio(resolved.ink, resolved.background);
  const accentContrast = contrastRatio(resolved.accent, resolved.background);
  const cardContrast = contrastRatio(resolved.ink, resolved.surface);
  const base = resolved.typeBase;
  const ratio = Number(resolved.typeRatio);
  const preset = presetOf(style);
  const toolsName = React.useId();
  const toolsHint = React.useId();
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  return <aside className="menu-boards-drawer menu-board-style" aria-label={messages.menuStyle}>
    <header>
      <h3>{messages.style}</h3>
      {designTools ? <button
        type="button"
        className="secondary"
        disabled={!props.editable || Object.keys(style).length === 0}
        onClick={() => set(Object.fromEntries(MENU_BOARD_STYLE_TOKENS.map((token) => [token, null])))}
      >
        {messages.useDefault}
      </button> : null}
    </header>
    <div className="menu-board-style-presets" role="group" aria-label={messages.presets}>
      {(Object.keys(MENU_BOARD_STYLE_PRESETS) as (keyof typeof MENU_BOARD_STYLE_PRESETS)[]).map((key) => {
        const candidate = MENU_BOARD_STYLE_PRESETS[key];
        return <button
          key={key}
          type="button"
          aria-pressed={preset === key}
          disabled={!props.editable}
          onClick={() => set(candidate.style)}
        >
          <span className="menu-board-style-swatch" aria-hidden="true" style={{ background: candidate.style.background }}>
            <span style={{ background: candidate.style.surface }} />
            <span style={{ background: candidate.style.ink }} />
            <span style={{ background: candidate.style.accent }} />
          </span>
          {candidate.name}
        </button>;
      })}
    </div>
    {designTools ? <fieldset className="menu-board-style-colors">
      <legend>{messages.colours}</legend>
      {(Object.keys(messages.colors) as MenuBoardColorToken[]).map((token) => <label key={token}>
        <input
          type="color"
          value={resolved[token]}
          disabled={!props.editable}
          onChange={(event) => set({ [token]: event.target.value.toLowerCase() })}
        />
        <span>{messages.colors[token]}</span>
        <code>{resolved[token]}</code>
      </label>)}
    </fieldset> : null}
    <ContrastLine label={messages.textOnBackground} ratio={textContrast} always={designTools} />
    <ContrastLine label={messages.textOnCards} ratio={cardContrast} always={designTools} />
    <ContrastLine label={messages.accentOnBackground} ratio={accentContrast} always={designTools} />
    <label>
      <span>{messages.headings}</span>
      <Select.Root items={messages.fonts} value={resolved.fontDisplay} disabled={!props.editable} onValueChange={(value) => { if (value !== null) set({ fontDisplay: value }); }}>
        <Select.Trigger><Select.Value /></Select.Trigger>
        <Select.Popup>{(Object.keys(messages.fonts) as MenuBoardFontFamily[]).map((family) => <Select.Item key={family} value={family}>{messages.fonts[family]}</Select.Item>)}</Select.Popup>
      </Select.Root>
    </label>
    <label>
      <span>{messages.body}</span>
      <Select.Root items={messages.fonts} value={resolved.fontBody} disabled={!props.editable} onValueChange={(value) => { if (value !== null) set({ fontBody: value }); }}>
        <Select.Trigger><Select.Value /></Select.Trigger>
        <Select.Popup>{(Object.keys(messages.fonts) as MenuBoardFontFamily[]).map((family) => <Select.Item key={family} value={family}>{messages.fonts[family]}</Select.Item>)}</Select.Popup>
      </Select.Root>
    </label>
    {designTools ? null : <div className="menu-board-style-size">
      <span id="menu-board-text-size">{messages.textSize}</span>
      <div className="menu-board-looks" role="group" aria-labelledby="menu-board-text-size">
        {TEXT_SIZES.map((size, index) => <button
          key={size.name}
          type="button"
          aria-pressed={base <= size.upTo && base > (TEXT_SIZES[index - 1]?.upTo ?? 0)}
          disabled={!props.editable}
          onClick={() => set({ typeBase: size.base })}
        >
          {messages.textSizes[size.name]}
        </button>)}
      </div>
    </div>}
    {designTools ? <><div className="menu-board-style-type">
      <label>
        <span>{messages.textSize}</span>
        <input
          type="number"
          min={MENU_BOARD_TYPE_BASE_LIMITS.min}
          max={MENU_BOARD_TYPE_BASE_LIMITS.max}
          value={base}
          disabled={!props.editable}
          onChange={(event) => {
            const value = Math.round(Number(event.target.value));
            if (value >= MENU_BOARD_TYPE_BASE_LIMITS.min && value <= MENU_BOARD_TYPE_BASE_LIMITS.max) set({ typeBase: value });
          }}
        />
      </label>
      <label>
        <span>{messages.scale}</span>
        <Select.Root items={messages.ratios} value={resolved.typeRatio} disabled={!props.editable} onValueChange={(value) => { if (value !== null) set({ typeRatio: value }); }}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{MENU_BOARD_TYPE_RATIOS.map((value) => <Select.Item key={value} value={value}>{messages.ratios[value]}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
    </div>
    <ol className="menu-board-style-scale" aria-label={messages.typeScale}>
      {SCALE_STEPS.map(({ step, name }) => {
        const size = Math.round(base * ratio ** step);
        return <li key={step}>
          <span className="menu-board-style-scale-name">{name === "body" ? messages.body : messages.steps[name]}</span>
          <span>{size}</span>
        </li>;
      })}
    </ol>
    <label>
      <span>{shared.itemRows}</span>
      <Select.Root
        items={shared.itemRowNames}
        value={style.itemRow ?? "line"}
        disabled={!props.editable}
        onValueChange={(value) => {
          if (value !== null) set({ itemRow: value === "line" ? null : value });
        }}
      >
        <Select.Trigger><Select.Value /></Select.Trigger>
        <Select.Popup>{MENU_BOARD_ITEM_ROWS.map((row) => <Select.Item key={row} value={row}>{shared.itemRowNames[row]}</Select.Item>)}</Select.Popup>
      </Select.Root>
    </label>
    <p className="menu-boards-drawer-note">{messages.units}</p></> : null}
    <div className="menu-board-style-tools">
      <span>
        <strong id={toolsName}>{messages.designTools}</strong>
        <span id={toolsHint}>{messages.designToolsHint}</span>
      </span>
      <Switch checked={designTools} onCheckedChange={props.onDesignTools} aria-labelledby={toolsName} aria-describedby={toolsHint} />
    </div>
  </aside>;
}

function ContrastLine(props: Readonly<{ label: string; ratio: number; always: boolean }>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const readable = props.ratio >= READABLE_CONTRAST;
  if (readable && !props.always) return null;
  return <p className="menu-board-style-contrast" data-readable={readable ? "true" : "false"} role={readable ? undefined : "status"}>
    <span>{props.label}</span>
    <strong>{props.ratio.toFixed(1)} : 1</strong>
    {readable ? null : <span>{messages.hardToRead(READABLE_CONTRAST)}</span>}
  </p>;
}

/** The preset that the board shows: a token that the board does not set has its default value. */
function presetOf(style: MenuBoardStyle): string | null {
  for (const [key, preset] of Object.entries(MENU_BOARD_STYLE_PRESETS))
    if ((Object.keys(preset.style) as (keyof typeof preset.style)[]).every((token) => (style[token] ?? DEFAULTS[token]) === preset.style[token])) return key;
  return null;
}

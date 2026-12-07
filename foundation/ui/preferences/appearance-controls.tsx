import "./appearance-controls.css";
import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Monitor, Moon, Sun, Palette } from "lucide-react";
import {
  DEFAULT_APPEARANCE,
  type AppearancePreferences,
  type PortalPalette,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useUserPreferences } from "./context";
import type { UserPreferenceOwner } from "./owner";
import { usePortalTheme } from "../use-portal-theme";
import { useMessages } from "../language";
import { Popover } from "../popover";
import { SegmentedChoice } from "../segmented-choice";

type Mode = AppearancePreferences["mode"];
const MESSAGES = defineMessages({
  en: {
    accountAppearance: "Account appearance",
    kitchenAppearance: "Kitchen appearance",
    themeAndAppearance: "Theme & appearance",
    useAccountAppearance: "Use account appearance",
    themeMode: (theme: string) => `${theme} mode`,
    modes: {
      system: "Use device appearance",
      light: "Light",
      dark: "Dark",
    } satisfies Record<Mode, string>,
  },
  ja: {
    accountAppearance: "アカウントの外観",
    kitchenAppearance: "Kitchen の外観",
    themeAndAppearance: "テーマと外観",
    useAccountAppearance: "アカウントの外観を使う",
    themeMode: (theme: string) => `${theme} のモード`,
    modes: {
      system: "デバイスの設定に合わせる",
      light: "ライト",
      dark: "ダーク",
    },
  },
});
type ModeChoice = Readonly<{ value: Mode; label: string }>;
const MODES: readonly Mode[] = ["system", "light", "dark"];
/** The segments of a theme row, in the order of the toggle. */
const MODE_ICONS: readonly Readonly<{ value: Mode; icon: React.ReactNode }>[] =
  [
    { value: "light", icon: <Sun size={14} aria-hidden="true" /> },
    { value: "dark", icon: <Moon size={14} aria-hidden="true" /> },
    { value: "system", icon: <Monitor size={14} aria-hidden="true" /> },
  ];
/** The themes keep their names in each language. */
type PaletteChoice = Readonly<{ value: PortalPalette; label: string }>;
const PALETTES: readonly PaletteChoice[] = [
  { value: "paper", label: "Paper" },
  { value: "slate-coral", label: "Slate" },
  { value: "espresso", label: "Espresso" },
];
/**
 * The appearance button and its panel: one row for each theme, with a
 * light, dark and device toggle in the row. The name picks the theme and
 * keeps the mode; a segment picks the theme and that mode. `side` says where
 * the panel opens: under the button in a top bar, over it at the foot of the
 * sidebar, and beside it on the collapsed rail.
 */
export function AccountAppearanceControl(
  props: Readonly<{ side?: "bottom" | "top" | "right" }>,
): React.ReactNode {
  const appearance = usePortalTheme("appearance", false);
  const messages = useMessages(MESSAGES);
  const modes = MODE_ICONS.map((choice) => ({
    ...choice,
    label: messages.modes[choice.value],
  }));
  return (
    <Popover.Root>
      <Popover.Trigger
        className="portal-theme-toggle"
        aria-label={messages.accountAppearance}
      >
        {appearance.theme === "dark" ? (
          <Sun size={18} aria-hidden="true" />
        ) : (
          <Moon size={18} aria-hidden="true" />
        )}
      </Popover.Trigger>
      <Popover.Popup
        className="preference-theme-panel"
        side={props.side ?? "bottom"}
        sideOffset={8}
        align="end"
        aria-label={messages.accountAppearance}
      >
        <ul className="preference-theme-list">
          {PALETTES.map((choice) => (
            <ThemeRow
              key={choice.value}
              choice={choice}
              selected={choice.value === appearance.palette}
              mode={appearance.mode}
              modes={modes}
              modeLabel={messages.themeMode(choice.label)}
              setAppearance={appearance.setAppearance}
            />
          ))}
        </ul>
      </Popover.Popup>
    </Popover.Root>
  );
}

function ThemeRow(
  props: Readonly<{
    choice: PaletteChoice;
    selected: boolean;
    mode: Mode;
    modes: readonly Readonly<{
      value: Mode;
      label: string;
      icon: React.ReactNode;
    }>[];
    modeLabel: string;
    setAppearance: (value: AppearancePreferences) => void;
  }>,
): React.ReactNode {
  const palette = props.choice.value;
  return (
    <li className="preference-theme-row">
      <button
        type="button"
        className="preference-theme-name"
        aria-pressed={props.selected}
        onClick={props.setAppearance.bind(null, { mode: props.mode, palette })}
      >
        <span className="preference-appearance-check">
          {props.selected ? <Check size={16} aria-hidden="true" /> : null}
        </span>
        <span
          className="preference-palette-swatch"
          data-palette={palette}
          aria-hidden="true"
        />
        {props.choice.label}
      </button>
      <SegmentedChoice
        size="sm"
        label={props.modeLabel}
        options={props.modes}
        value={props.selected ? props.mode : null}
        onChange={chooseMode.bind(null, props.setAppearance, palette)}
      />
    </li>
  );
}

function chooseMode(
  setAppearance: (value: AppearancePreferences) => void,
  palette: PortalPalette,
  mode: Mode,
): void {
  setAppearance({ mode, palette });
}

function modeChoices(
  labels: Readonly<Record<Mode, string>>,
): readonly ModeChoice[] {
  return MODES.map((value) => ({ value, label: labels[value] }));
}
function renderMode(
  select: (mode: AppearancePreferences["mode"]) => void,
  choice: ModeChoice,
): React.ReactNode {
  return (
    <DropdownMenu.RadioItem
      key={choice.value}
      value={choice.value}
      onSelect={select.bind(null, choice.value)}
    >
      <span className="preference-appearance-check">
        <DropdownMenu.ItemIndicator>
          <Check size={16} aria-hidden="true" />
        </DropdownMenu.ItemIndicator>
      </span>
      {choice.label}
    </DropdownMenu.RadioItem>
  );
}
export function BakeryAppearanceControl(): React.ReactNode {
  const owner = useUserPreferences("kitchen");
  const messages = useMessages(MESSAGES);
  if (owner === null) return null;
  const document = owner.document("kitchen");
  if (document.area !== "kitchen") return null;
  const override = document.values.appearance;
  const mode = override.kind === "inherit" ? "inherit" : override.value.mode;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={messages.kitchenAppearance}
          data-tooltip={messages.themeAndAppearance}
        >
          <Palette aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="preference-appearance-menu"
          side="top"
          sideOffset={8}
          align="end"
          collisionPadding={12}
          aria-label={messages.kitchenAppearance}
        >
          <DropdownMenu.RadioGroup value={mode}>
            <DropdownMenu.RadioItem
              value="inherit"
              onSelect={inheritAppearance.bind(null, owner)}
            >
              <span className="preference-appearance-check">
                <DropdownMenu.ItemIndicator>
                  <Check size={16} aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </span>
              {messages.useAccountAppearance}
            </DropdownMenu.RadioItem>
            <DropdownMenu.Separator />
            {modeChoices(messages.modes).map(
              renderMode.bind(null, customizeAppearance.bind(null, owner)),
            )}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
function inheritAppearance(owner: UserPreferenceOwner): void {
  owner.edit({
    area: "kitchen",
    command: { kind: "set_surface_appearance", value: { kind: "inherit" } },
  });
}
function customizeAppearance(
  owner: UserPreferenceOwner,
  mode: AppearancePreferences["mode"],
): void {
  owner.edit({
    area: "kitchen",
    command: {
      kind: "set_surface_appearance",
      // The surface keeps only the mode; the account theme always applies.
      value: {
        kind: "custom",
        value: { mode, palette: DEFAULT_APPEARANCE.palette },
      },
    },
  });
}

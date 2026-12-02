import "./appearance-controls.css";
import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Moon, Sun, Palette } from "lucide-react";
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

type Mode = AppearancePreferences["mode"];
const MESSAGES = defineMessages({
  en: {
    accountAppearance: "Account appearance",
    kitchenAppearance: "Kitchen appearance",
    themeAndAppearance: "Theme & appearance",
    useAccountAppearance: "Use account appearance",
    mode: "Mode",
    theme: "Theme",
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
    mode: "モード",
    theme: "テーマ",
    modes: {
      system: "デバイスの設定に合わせる",
      light: "ライト",
      dark: "ダーク",
    },
  },
});
type ModeChoice = Readonly<{ value: Mode; label: string }>;
const MODES: readonly Mode[] = ["system", "light", "dark"];
/** The themes keep their names in each language. */
type PaletteChoice = Readonly<{ value: PortalPalette; label: string }>;
const PALETTES: readonly PaletteChoice[] = [
  { value: "paper", label: "Paper" },
  { value: "slate-coral", label: "Slate" },
  { value: "espresso", label: "Espresso" },
];
/**
 * The appearance button and its menu. `side` says where the menu opens: under
 * the button in a top bar, over it at the foot of the sidebar, and beside it
 * on the collapsed rail.
 */
export function AccountAppearanceControl(
  props: Readonly<{ side?: "bottom" | "top" | "right" }>,
): React.ReactNode {
  const appearance = usePortalTheme("appearance", false);
  const messages = useMessages(MESSAGES);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="portal-theme-toggle"
          aria-label={messages.accountAppearance}
        >
          {appearance.theme === "dark" ? (
            <Sun size={18} aria-hidden="true" />
          ) : (
            <Moon size={18} aria-hidden="true" />
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="preference-appearance-menu"
          side={props.side ?? "bottom"}
          sideOffset={8}
          align="end"
          collisionPadding={12}
          aria-label={messages.accountAppearance}
        >
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.mode}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={appearance.mode}>
            {modeChoices(messages.modes).map(
              renderMode.bind(null, appearance.setMode),
            )}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.theme}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={appearance.palette}>
            {PALETTES.map(renderPalette.bind(null, appearance.setPalette))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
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
function renderPalette(
  select: (palette: PortalPalette) => void,
  choice: PaletteChoice,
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
      <span
        className="preference-palette-swatch"
        data-palette={choice.value}
        aria-hidden="true"
      />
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

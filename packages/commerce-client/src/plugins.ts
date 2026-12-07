// Plugins (Plan 77 step 3). A merchant's plugins are Commerce's built-in
// features, each with its state for that merchant. An agent lists them,
// previews a change, and pauses or resumes a plugin; a paused plugin's routes
// answer 404 and its checkout steps are skipped, and its data stays.
import type {
  CheckoutStage,
  PluginDefinition,
  PluginState,
} from "@kiji-kinetics/commerce-contracts";

import { type CommerceEngineTimestamp } from "./commerce-resources.ts";
import { type CommerceMutationErrorV1 } from "./mutations.ts";
import {
  parseConfigureCommercePluginV1 as parseConfigureCommercePluginV1Record,
  parsePreviewCommercePluginChangeV1 as parsePreviewCommercePluginChangeV1Record,
  parseCommercePluginCommandV1 as parseCommercePluginCommandV1Record,
  parseCommercePluginListV1 as parseCommercePluginListV1Record,
  parseCommercePluginPreviewV1 as parseCommercePluginPreviewV1Record,
} from "@kiji-kinetics/commerce-contracts/records/api-plugins";
import { decodeRecord } from "./entity-plane/record-decoding.ts";

type Money = Readonly<{ amountMinor: number; currency: string }>;

/** A plugin as a merchant has it: its definition, state and revision. */
export type CommercePluginV1 = PluginDefinition &
  Readonly<{
    state: PluginState;
    revision: number;
    /** The settings, with the plugin's defaults for those that staff did not set. */
    settings: CommercePluginSettingsV1;
  }>;

export type CommercePluginListV1 = Readonly<{
  schemaVersion: "commerce.plugins.v1";
  plugins: readonly CommercePluginV1[];
}>;

export type CommercePluginChangeV1 = "pause" | "resume";

/** What a plugin change would do, so that an agent can show it first. */
export type CommercePluginEffectV1 =
  | Readonly<{
      kind: "routes";
      /** After a pause the routes answer 404; after a resume they answer. */
      available: boolean;
      routes: readonly string[];
    }>
  | Readonly<{
      kind: "pipeline_steps";
      available: boolean;
      steps: readonly CheckoutStage[];
    }>
  | Readonly<{
      /** Gift card and store credit value that stays owed while paused. */
      kind: "open_balances";
      accounts: number;
      balances: readonly Money[];
    }>
  | Readonly<{ kind: "held_checkouts"; checkouts: number }>
  | Readonly<{ kind: "active_discounts"; discounts: number }>;

export type CommercePluginPreviewV1 = Readonly<{
  schemaVersion: "commerce.plugin-preview.v1";
  pluginId: string;
  change: CommercePluginChangeV1;
  /** Why the change would be refused, or null when it would apply. */
  refusal: CommerceMutationErrorV1 | null;
  effects: readonly CommercePluginEffectV1[];
}>;

export type PreviewCommercePluginChangeV1 = Readonly<{
  schemaVersion: "commerce.preview-plugin-change.v1";
  change: CommercePluginChangeV1;
}>;

type PluginCommandBase = Readonly<{
  merchantId: string;
  idempotencyKey: string;
  requestedAt: CommerceEngineTimestamp;
  pluginId: string;
  expectedRevision: number;
}>;

export type PauseCommercePluginV1 = PluginCommandBase &
  Readonly<{ schemaVersion: "commerce.pause-plugin.v1" }>;

export type ResumeCommercePluginV1 = PluginCommandBase &
  Readonly<{ schemaVersion: "commerce.resume-plugin.v1" }>;

export type CommercePluginCommandV1 =
  PauseCommercePluginV1 | ResumeCommercePluginV1;

/**
 * Sets a built-in plugin's settings: all of them, so that a setting that the
 * command leaves out goes back to the plugin's default.
 */
export type ConfigureCommercePluginV1 = PluginCommandBase &
  Readonly<{
    schemaVersion: "commerce.configure-plugin.v1";
    settings: CommercePluginSettingsV1;
  }>;

/** A plugin's setting: a number, text, a yes or no, or a text list. */
export type CommercePluginSettingValueV1 =
  number | string | boolean | readonly string[];

export type CommercePluginSettingsV1 = Readonly<
  Record<string, CommercePluginSettingValueV1>
>;

export function parsePluginCommand(value: unknown): CommercePluginCommandV1 {
  return decodeRecord(parseCommercePluginCommandV1Record, value);
}

export function parseConfigurePluginCommand(
  value: unknown,
): ConfigureCommercePluginV1 {
  return decodeRecord(parseConfigureCommercePluginV1Record, value);
}

export function parsePreviewPluginChangeCommand(
  value: unknown,
): PreviewCommercePluginChangeV1 {
  return decodeRecord(parsePreviewCommercePluginChangeV1Record, value);
}

export function parsePluginList(value: unknown): CommercePluginListV1 {
  return decodeRecord(parseCommercePluginListV1Record, value);
}

export function parsePluginPreview(value: unknown): CommercePluginPreviewV1 {
  return decodeRecord(parseCommercePluginPreviewV1Record, value);
}

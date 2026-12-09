// Plan 78: generated once from the ts-rs bindings of the Rust contracts.
// TypeScript is now the source; edit these schemas by hand.
import { Type, type Static } from "typebox";
import { SafeInteger, StrictObject } from "@kiji-kinetics/contract-schema";

/**
 * A stage of the checkout pipeline (step 2) that a built-in plugin adds a
 * step to.
 */
const checkoutStageSchema = Type.Union([
  Type.Literal("lines"),
  Type.Literal("market"),
  Type.Literal("discounts"),
  Type.Literal("tax"),
  Type.Literal("shipping"),
  Type.Literal("total"),
  Type.Literal("stored_value"),
  Type.Literal("amount_due"),
]);
export type CheckoutStage = Static<typeof checkoutStageSchema>;

const pluginSettingSchema = StrictObject({
  key: Type.String() /**
   * An entity plane value kind, such as `integer` or `text`.
   */,
  valueKind: Type.String(),
  description: Type.String(),
});

const pluginContributionsSchema = StrictObject({
  /**
   * The route kinds that the plugin owns.
   */
  routes: Type.Array(Type.String()) /**
   * The checkout stages that the plugin adds a step to.
   */,
  pipelineSteps: Type.Array(checkoutStageSchema),
  settings: Type.Array(pluginSettingSchema),
});

const pluginRequirementsSchema = StrictObject({
  /**
   * The plugins that must be active while this one is active.
   */
  dependsOn: Type.Array(Type.String()),
});

/** A built-in plugin: an optional feature of Commerce. */
const pluginDefinitionSchema = StrictObject({
  /**
   * Lower case letters, digits and underscores.
   */
  pluginId: Type.String(),
  version: SafeInteger,
  title: Type.String(),
  purpose: Type.String() /**
   * The section of the Commerce spec that describes the plugin.
   */,
  specSection: Type.Optional(SafeInteger),
  requirements: pluginRequirementsSchema,
  contributions: pluginContributionsSchema,
});
export type PluginDefinition = Static<typeof pluginDefinitionSchema>;

/**
 * A merchant's state of one plugin. A paused plugin keeps its data; its
 * routes answer 404 and its pipeline steps are skipped.
 */
const pluginStateSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("paused"),
]);
export type PluginState = Static<typeof pluginStateSchema>;

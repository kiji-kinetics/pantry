import { Type, type Static } from "typebox";
import { SafeInteger, StrictObject } from "@kiji-kinetics/contract-schema";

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
  key: Type.String(),
  valueKind: Type.String(),
  description: Type.String(),
});

const pluginContributionsSchema = StrictObject({
  routes: Type.Array(Type.String()),
  pipelineSteps: Type.Array(checkoutStageSchema),
  settings: Type.Array(pluginSettingSchema),
});

const pluginRequirementsSchema = StrictObject({
  dependsOn: Type.Array(Type.String()),
});

const pluginDefinitionSchema = StrictObject({
  pluginId: Type.String(),
  version: SafeInteger,
  title: Type.String(),
  purpose: Type.String(),
  specSection: Type.Optional(SafeInteger),
  requirements: pluginRequirementsSchema,
  contributions: pluginContributionsSchema,
});
export type PluginDefinition = Static<typeof pluginDefinitionSchema>;

const pluginStateSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("paused"),
]);
export type PluginState = Static<typeof pluginStateSchema>;

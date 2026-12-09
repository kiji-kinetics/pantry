// Plan 78 step 2: each client type equals its schema type.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Assert<T extends true> = T;
import type * as apiPlugins from "@kiji-kinetics/commerce-contracts/records/api-plugins";
import type {
  CommercePluginSettingValueV1,
  CommercePluginSettingsV1,
  ConfigureCommercePluginV1,
  PauseCommercePluginV1,
  CommercePluginChangeV1,
  PreviewCommercePluginChangeV1,
  ResumeCommercePluginV1,
  CommercePluginCommandV1,
  CommercePluginEffectV1,
  CommercePluginV1,
  CommercePluginListV1,
  CommercePluginPreviewV1,
} from "./plugins.ts";
export type CommercePluginSettingValueV1Parity = Assert<
  Equal<
    CommercePluginSettingValueV1,
    apiPlugins.CommercePluginSettingValueV1
  >
>;
export type CommercePluginSettingsV1Parity = Assert<
  Equal<CommercePluginSettingsV1, apiPlugins.CommercePluginSettingsV1>
>;
export type ConfigureCommercePluginV1Parity = Assert<
  Equal<ConfigureCommercePluginV1, apiPlugins.ConfigureCommercePluginV1>
>;
export type PauseCommercePluginV1Parity = Assert<
  Equal<PauseCommercePluginV1, apiPlugins.PauseCommercePluginV1>
>;
export type CommercePluginChangeV1Parity = Assert<
  Equal<CommercePluginChangeV1, apiPlugins.CommercePluginChangeV1>
>;
export type PreviewCommercePluginChangeV1Parity = Assert<
  Equal<
    PreviewCommercePluginChangeV1,
    apiPlugins.PreviewCommercePluginChangeV1
  >
>;
export type ResumeCommercePluginV1Parity = Assert<
  Equal<ResumeCommercePluginV1, apiPlugins.ResumeCommercePluginV1>
>;
export type CommercePluginCommandV1Parity = Assert<
  Equal<CommercePluginCommandV1, apiPlugins.CommercePluginCommandV1>
>;
export type CommercePluginEffectV1Parity = Assert<
  Equal<CommercePluginEffectV1, apiPlugins.CommercePluginEffectV1>
>;
export type CommercePluginV1Parity = Assert<
  Equal<CommercePluginV1, apiPlugins.CommercePluginV1>
>;
export type CommercePluginListV1Parity = Assert<
  Equal<CommercePluginListV1, apiPlugins.CommercePluginListV1>
>;
export type CommercePluginPreviewV1Parity = Assert<
  Equal<CommercePluginPreviewV1, apiPlugins.CommercePluginPreviewV1>
>;

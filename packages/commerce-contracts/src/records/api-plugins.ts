// Plan 78 step 2: the plugin records that packages/commerce-client
// reads in src/plugins.ts. Each schema follows its hand-written reader: exact
// keys and settings whose keys are normalized text.
import { Type, type Static, type TProperties } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  ReadonlyRecord,
  SafeInteger,
} from "@kiji-kinetics/contract-schema";
import type { PluginDefinition } from "./plugins.ts";
import {
  boundedTextSchema,
  normalizedTextSchema,
  utcTimestampSchema,
} from "./fields.ts";
import { Nullable, wireMoneySchema } from "./client-wire-fields.ts";
import { commerceMutationErrorV1Schema } from "./api-mutations.ts";
import {
  ImmutableArray,
  ReadonlyOpenObject,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

const stageSchema = Type.Union([
  Type.Literal("lines"),
  Type.Literal("market"),
  Type.Literal("discounts"),
  Type.Literal("tax"),
  Type.Literal("shipping"),
  Type.Literal("total"),
  Type.Literal("stored_value"),
  Type.Literal("amount_due"),
]);

const commercePluginSettingValueV1Schema = Type.Union([
  SafeInteger,
  Type.String(),
  Type.Boolean(),
  ImmutableArray(Type.String()),
]);
export type CommercePluginSettingValueV1 = Static<
  typeof commercePluginSettingValueV1Schema
>;

/** `parsePluginSettings`: each key is normalized text. */
const commercePluginSettingsV1Schema = Type.Refine(
  ReadonlyRecord(Type.String(), commercePluginSettingValueV1Schema),
  hasNormalizedKeys,
  settingKeyError,
);
export type CommercePluginSettingsV1 = Static<
  typeof commercePluginSettingsV1Schema
>;

function isNormalizedKey(key: string): boolean {
  return key.length > 0 && key === key.trim();
}

function hasNormalizedKeys(settings: Readonly<Record<string, unknown>>) {
  return Object.keys(settings).every(isNormalizedKey);
}

function settingKeyError(): string {
  return "a settings key must be normalized text";
}

/** The fields of a built-in plugin's definition. */
const definitionProperties = {
  pluginId: text,
  version: PositiveInteger,
  title: boundedTextSchema(200),
  purpose: boundedTextSchema(500),
  specSection: Type.Optional(PositiveInteger),
  requirements: ReadonlyStrictObject({
    dependsOn: ImmutableArray(text),
  }),
  contributions: ReadonlyStrictObject({
    routes: ImmutableArray(text),
    pipelineSteps: ImmutableArray(stageSchema),
    settings: ImmutableArray(
      ReadonlyStrictObject({
        key: text,
        valueKind: text,
        description: Type.String(),
      }),
    ),
  }),
} satisfies TProperties;

/** `parsePlugin`: the definition's fields and the merchant's, no others. */
const commercePluginV1Schema = Type.Intersect(
  [
    Type.Unsafe<PluginDefinition>(ReadonlyOpenObject(definitionProperties)),
    ReadonlyOpenObject({
      state: Type.Union([Type.Literal("active"), Type.Literal("paused")]),
      revision: PositiveInteger,
      settings: commercePluginSettingsV1Schema,
    }),
  ],
  { unevaluatedProperties: false },
);
export type CommercePluginV1 = Static<typeof commercePluginV1Schema>;

const commercePluginListV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.plugins.v1"),
  plugins: ImmutableArray(commercePluginV1Schema),
});
export type CommercePluginListV1 = Static<
  typeof commercePluginListV1Schema
>;

const commercePluginChangeV1Schema = Type.Union([
  Type.Literal("pause"),
  Type.Literal("resume"),
]);
export type CommercePluginChangeV1 = Static<
  typeof commercePluginChangeV1Schema
>;

const commercePluginEffectV1Schema = Type.Union([
  ReadonlyStrictObject({
    kind: Type.Literal("routes"),
    available: Type.Boolean(),
    routes: ImmutableArray(text),
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("pipeline_steps"),
    available: Type.Boolean(),
    steps: ImmutableArray(stageSchema),
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("open_balances"),
    accounts: NonNegativeInteger,
    balances: ImmutableArray(wireMoneySchema),
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("held_checkouts"),
    checkouts: NonNegativeInteger,
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("active_discounts"),
    discounts: NonNegativeInteger,
  }),
]);
export type CommercePluginEffectV1 = Static<
  typeof commercePluginEffectV1Schema
>;

const commercePluginPreviewV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.plugin-preview.v1"),
  pluginId: text,
  change: commercePluginChangeV1Schema,
  refusal: Nullable(commerceMutationErrorV1Schema),
  effects: ImmutableArray(commercePluginEffectV1Schema),
});
export type CommercePluginPreviewV1 = Static<
  typeof commercePluginPreviewV1Schema
>;

const previewCommercePluginChangeV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.preview-plugin-change.v1"),
  change: commercePluginChangeV1Schema,
});
export type PreviewCommercePluginChangeV1 = Static<
  typeof previewCommercePluginChangeV1Schema
>;

const commandBase = {
  merchantId: text,
  idempotencyKey: text,
  requestedAt: utcTimestampSchema,
};

const pluginCommandBaseSchema = ReadonlyOpenObject({
  ...commandBase,
  pluginId: text,
  expectedRevision: PositiveInteger,
});

function pluginCommand<Version extends string>(schemaVersion: Version) {
  return Type.Intersect(
    [
      pluginCommandBaseSchema,
      ReadonlyOpenObject({ schemaVersion: Type.Literal(schemaVersion) }),
    ],
    { unevaluatedProperties: false },
  );
}

const pauseCommercePluginV1Schema = pluginCommand(
  "commerce.pause-plugin.v1",
);
export type PauseCommercePluginV1 = Static<
  typeof pauseCommercePluginV1Schema
>;

const resumeCommercePluginV1Schema = pluginCommand(
  "commerce.resume-plugin.v1",
);
export type ResumeCommercePluginV1 = Static<
  typeof resumeCommercePluginV1Schema
>;

/** `parseConfigurePluginCommand`: a built-in plugin's settings, all of them. */
const configureCommercePluginV1Schema = Type.Intersect(
  [
    pluginCommandBaseSchema,
    ReadonlyOpenObject({
      schemaVersion: Type.Literal("commerce.configure-plugin.v1"),
      settings: commercePluginSettingsV1Schema,
    }),
  ],
  { unevaluatedProperties: false },
);
export type ConfigureCommercePluginV1 = Static<
  typeof configureCommercePluginV1Schema
>;

const commercePluginCommandV1Schema = Type.Union([
  pauseCommercePluginV1Schema,
  resumeCommercePluginV1Schema,
]);
export type CommercePluginCommandV1 = Static<
  typeof commercePluginCommandV1Schema
>;

// Parsers of the client API types (Plan 78 step 2).
export const parsePreviewCommercePluginChangeV1 = wireRecordParser(
  previewCommercePluginChangeV1Schema,
);
export const parseConfigureCommercePluginV1 = wireRecordParser(
  configureCommercePluginV1Schema,
);
export const parseCommercePluginCommandV1 = wireRecordParser(
  commercePluginCommandV1Schema,
);
export const parseCommercePluginListV1 = wireRecordParser(
  commercePluginListV1Schema,
);
export const parseCommercePluginPreviewV1 = wireRecordParser(
  commercePluginPreviewV1Schema,
);

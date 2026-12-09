// The commands and reads of a merchant's built-in plugins (Plan 77 step 3):
// the list, a preview of a pause or a resume, the change itself, and the
// settings that staff set. A pause is refused while an active plugin depends
// on the plugin; a resume is refused while a plugin that it depends on is
// paused.
import {
  parseConfigurePluginCommand,
  parsePluginCommand,
  parsePreviewPluginChangeCommand,
  type ConfigureCommercePluginV1,
  type CommerceMutationErrorV1,
  type CommerceMutationResultV1,
  type CommercePluginChangeV1,
  type CommercePluginCommandV1,
  type CommercePluginEffectV1,
  type CommercePluginListV1,
  type CommercePluginPreviewV1,
  type CommercePluginSettingsV1,
} from "@kiji-kinetics/commerce-client";
import {
  BUILT_IN_PLUGINS,
  commerceTransition,
  type PluginState,
} from "@kiji-kinetics/commerce-contracts";

import type { MerchantRow } from "../commerce-authority/ledger.ts";
import {
  beginMerchantCommand,
  type MerchantCommandPorts,
} from "../commerce-authority/merchant-command.ts";
import type { CommerceDatabase } from "../database.ts";
import { readPluginState, writePluginState } from "./plugin-state.ts";
import {
  builtInPlugin,
  builtInPluginSettings,
  builtInSettingsProblem,
  pluginOfRoute,
  type BuiltInPlugin,
} from "./registry.ts";

type PluginCommand = CommercePluginCommandV1 | ConfigureCommercePluginV1;

export type PluginCommitRequest = Readonly<{
  command: PluginCommand;
  merchant: MerchantRow;
  pluginId: string;
  revision: number;
  write: () => void;
}>;

type PluginAuthorityOptions = MerchantCommandPorts<PluginCommand> &
  Readonly<{
    database: CommerceDatabase;
    commit: (request: PluginCommitRequest) => CommerceMutationResultV1;
    /** What pausing a plugin leaves behind, from the plugin's own records. */
    dataEffects: (
      merchantId: string,
      pluginId: string,
    ) => readonly CommercePluginEffectV1[];
  }>;

type KnownPlugin = Readonly<{
  definition: BuiltInPlugin;
  state: PluginState;
  revision: number;
  /** What staff set; the plugin gives a default for each other setting. */
  settings: CommercePluginSettingsV1;
}>;

type PlannedChange = Readonly<{ revision: number; to: PluginState }>;

export class PluginAuthority {
  readonly #options: PluginAuthorityOptions;

  constructor(options: PluginAuthorityOptions) {
    this.#options = options;
  }

  listPlugins(merchantId: string): CommercePluginListV1 {
    return {
      schemaVersion: "commerce.plugins.v1",
      plugins: this.#all(merchantId).map((plugin) => ({
        ...plugin.definition,
        state: plugin.state,
        revision: plugin.revision,
        settings: builtInPluginSettings(
          plugin.definition.pluginId,
          plugin.settings,
        ),
      })),
    };
  }

  /** The plugin that owns a route, when it is not active for the merchant. */
  inactivePluginOfRoute(
    merchantId: string,
    routeKind: string,
  ): BuiltInPlugin | undefined {
    const plugin = pluginOfRoute(routeKind);
    return plugin === undefined ||
      readPluginState(this.#options.database, merchantId, plugin.pluginId)
        .state === "active"
      ? undefined
      : plugin;
  }

  /** Undefined when the merchant has no such plugin. */
  previewPluginChange(
    merchantId: string,
    pluginId: string,
    rawCommand: unknown,
  ): CommercePluginPreviewV1 | undefined {
    const plugin = this.#known(merchantId, pluginId);
    if (plugin === undefined) return undefined;
    const { change } = parsePreviewPluginChangeCommand(rawCommand);
    const planned = this.#plan(merchantId, pluginId, change);
    const available = change === "resume";
    const { routes, pipelineSteps } = plugin.definition.contributions;
    return {
      schemaVersion: "commerce.plugin-preview.v1",
      pluginId,
      change,
      refusal: "code" in planned ? planned : null,
      effects: [
        ...(routes.length === 0
          ? []
          : [{ kind: "routes" as const, available, routes }]),
        ...(pipelineSteps.length === 0
          ? []
          : [
              {
                kind: "pipeline_steps" as const,
                available,
                steps: pipelineSteps,
              },
            ]),
        ...this.#options.dataEffects(merchantId, pluginId),
      ],
    };
  }

  changePlugin(rawCommand: unknown): CommerceMutationResultV1 {
    const start = beginMerchantCommand(
      this.#options,
      rawCommand,
      parsePluginCommand,
    );
    if (start.kind !== "ready") return start.result;
    const { command, merchant } = start;
    const plugin = this.#known(command.merchantId, command.pluginId);
    if (plugin !== undefined && plugin.revision !== command.expectedRevision)
      return this.#options.rejected({
        code: "stale_resource_revision",
        kind: "plugin",
        id: command.pluginId,
        expected: command.expectedRevision,
        actual: plugin.revision,
      });
    const planned = this.#plan(
      command.merchantId,
      command.pluginId,
      command.schemaVersion === "commerce.pause-plugin.v1" ? "pause" : "resume",
    );
    if ("code" in planned) return this.#options.rejected(planned);
    return this.#options.commit({
      command,
      merchant,
      pluginId: command.pluginId,
      revision: planned.revision,
      write: () =>
        writePluginState(
          this.#options.database,
          command.merchantId,
          command.pluginId,
          { state: planned.to, revision: planned.revision },
          command.requestedAt,
        ),
    });
  }

  /**
   * Sets all of a built-in plugin's settings; one that the command leaves
   * out goes back to the plugin's default. The plugin keeps its state.
   */
  configurePlugin(rawCommand: unknown): CommerceMutationResultV1 {
    const start = beginMerchantCommand(
      this.#options,
      rawCommand,
      parseConfigurePluginCommand,
    );
    if (start.kind !== "ready") return start.result;
    const { command, merchant } = start;
    const plugin = this.#known(command.merchantId, command.pluginId);
    if (plugin === undefined)
      return this.#options.rejected({
        code: "resource_not_found",
        kind: "plugin",
        id: command.pluginId,
      });
    if (plugin.revision !== command.expectedRevision)
      return this.#options.rejected({
        code: "stale_resource_revision",
        kind: "plugin",
        id: command.pluginId,
        expected: command.expectedRevision,
        actual: plugin.revision,
      });
    const problem = builtInSettingsProblem(plugin.definition, command.settings);
    if (problem !== undefined)
      return this.#options.rejected({
        code: "resource_relationship_invalid",
        field: `plugin.${problem}`,
      });
    const revision = plugin.revision + 1;
    return this.#options.commit({
      command,
      merchant,
      pluginId: command.pluginId,
      revision,
      write: () =>
        writePluginState(
          this.#options.database,
          command.merchantId,
          command.pluginId,
          { state: plugin.state, revision, settings: command.settings },
          command.requestedAt,
        ),
    });
  }

  #all(merchantId: string): readonly KnownPlugin[] {
    const { database } = this.#options;
    return BUILT_IN_PLUGINS.map((definition) => ({
      definition,
      ...readPluginState(database, merchantId, definition.pluginId),
    }));
  }

  #known(merchantId: string, pluginId: string): KnownPlugin | undefined {
    const definition = builtInPlugin(pluginId);
    return definition === undefined
      ? undefined
      : {
          definition,
          ...readPluginState(this.#options.database, merchantId, pluginId),
        };
  }

  #plan(
    merchantId: string,
    pluginId: string,
    change: CommercePluginChangeV1,
  ): PlannedChange | CommerceMutationErrorV1 {
    const plugin = this.#known(merchantId, pluginId);
    if (plugin === undefined)
      return { code: "resource_not_found", kind: "plugin", id: pluginId };
    const move = commerceTransition("plugin", { state: plugin.state }, change);
    if (!move.allowed) return move.refusal;
    const invalid = (field: string): CommerceMutationErrorV1 => ({
      code: "resource_relationship_invalid",
      field: `plugin.${field}`,
    });
    // A pause leaves no active plugin without what it needs, and a resume
    // needs every plugin that this one depends on.
    const all = this.#all(merchantId);
    if (
      change === "pause" &&
      all.some(
        (other) =>
          other.state === "active" &&
          other.definition.requirements.dependsOn.includes(pluginId),
      )
    )
      return invalid("dependents");
    if (
      change === "resume" &&
      plugin.definition.requirements.dependsOn.some(
        (dependency) =>
          all.find((other) => other.definition.pluginId === dependency)
            ?.state !== "active",
      )
    )
      return invalid("dependencies");
    return { revision: plugin.revision + 1, to: move.to };
  }
}

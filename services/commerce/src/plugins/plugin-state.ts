import type { CommercePluginSettingsV1 } from "@kiji-kinetics/commerce-client";
import type { BuiltInPluginId, PluginState } from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "../database.ts";

type PluginStateRecord = Readonly<{
  state: PluginState;
  revision: number;
  settings: CommercePluginSettingsV1;
}>;

export type BuiltInPluginSettings = Readonly<{
  defaults: CommercePluginSettingsV1;
  problem: (settings: CommercePluginSettingsV1) => string | undefined;
}>;

export function readPluginState(
  database: CommerceDatabase,
  merchantId: string,
  pluginId: string,
): PluginStateRecord {
  const row = database
    .prepare(
      `SELECT state, revision, settings_json AS settingsJson FROM plugin_state
       WHERE merchant_id = ? AND plugin_id = ?`,
    )
    .get<
      Readonly<{ state: PluginState; revision: number; settingsJson: string }>
    >(merchantId, pluginId);
  return row === undefined
    ? { state: "active", revision: 1, settings: {} }
    : {
        state: row.state,
        revision: row.revision,
        settings: JSON.parse(row.settingsJson) as CommercePluginSettingsV1,
      };
}

export function pluginActive(
  database: CommerceDatabase,
  merchantId: string,
  pluginId: BuiltInPluginId,
): boolean {
  return readPluginState(database, merchantId, pluginId).state === "active";
}

export function writePluginState(
  database: CommerceDatabase,
  merchantId: string,
  pluginId: string,
  next: Readonly<{
    state: PluginState;
    revision: number;
    settings?: CommercePluginSettingsV1;
  }>,
  updatedAt: string,
): void {
  const settingsJson =
    next.settings === undefined ? null : JSON.stringify(next.settings);
  const written = database
    .prepare(
      `INSERT INTO plugin_state (
         merchant_id, plugin_id, revision, state, settings_json, updated_at
       )
       SELECT ?, ?, ?, ?, COALESCE(?, '{}'), ?
       WHERE COALESCE(
         (SELECT revision FROM plugin_state WHERE merchant_id = ? AND plugin_id = ?),
         1
       ) = ?
       ON CONFLICT (merchant_id, plugin_id) DO UPDATE SET
         revision = excluded.revision,
         state = excluded.state,
         settings_json = COALESCE(?, settings_json),
         updated_at = excluded.updated_at`,
    )
    .run(
      merchantId,
      pluginId,
      next.revision,
      next.state,
      settingsJson,
      updatedAt,
      merchantId,
      pluginId,
      next.revision - 1,
      settingsJson,
    );
  if (written.changes !== 1)
    throw new Error(`Plugin ${pluginId} changed during the write`);
}

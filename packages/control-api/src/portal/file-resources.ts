import type { GoogleDrivePickerConfig } from "./access-models.ts";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";

export function parseGoogleDrivePickerConfig(
  raw: unknown,
): GoogleDrivePickerConfig {
  const response = record(raw, "Google Drive Picker response");
  const config = record(response.config, "Google Drive Picker configuration");
  if (
    !hasExactKeys(response, ["ok", "config"]) ||
    response.ok !== true ||
    !hasExactKeys(config, [
      "clientId",
      "apiKey",
      "appId",
      "expectedPermissionId",
      "scope",
    ]) ||
    !bounded(config.clientId, 512) ||
    !bounded(config.apiKey, 512) ||
    !bounded(config.appId, 256) ||
    !bounded(config.expectedPermissionId, 512) ||
    config.scope !== "https://www.googleapis.com/auth/drive.file"
  ) {
    throw new Error("Google Drive Picker configuration is invalid.");
  }
  return {
    clientId: config.clientId,
    apiKey: config.apiKey,
    appId: config.appId,
    expectedPermissionId: config.expectedPermissionId,
    scope: config.scope,
  };
}

export function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} is invalid.`);
  return value;
}

export function bounded(value: unknown, maximum: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maximum
  );
}

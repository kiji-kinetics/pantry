import { isRecord } from "@kiji-kinetics/std";
import {
  parseLayout,
  type Layout,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { listGatewayDevices, type DeviceRecord } from "../store";

export type PanelEndpoint = { origin: string; ca: string };
type LocalBinding = { sourceKey: string; measure: string; unit: string };
export type PanelGrant = {
  id: string;
  revision: number;
  hash: string;
  bindings: (LocalBinding | null)[];
};
export function parsePanelEndpoint(raw: unknown): PanelEndpoint | null {
  if (
    !isRecord(raw) ||
    typeof raw.origin !== "string" ||
    typeof raw.ca !== "string"
  )
    return null;
  const { origin, ca } = raw;
  if (
    !/^https:\/\/(10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}:8443$/u.test(
      origin,
    ) ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin
  )
    return null;
  if (
    ca.length > 4096 ||
    !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/u.test(
      ca,
    )
  )
    return null;
  return { origin, ca };
}

export function ensurePanelLan(sql: SqlStorage) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS panel_gateway(gateway TEXT PRIMARY KEY,origin TEXT NOT NULL,ca TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS panel_access(panel TEXT PRIMARY KEY,gateway TEXT NOT NULL,revision INTEGER NOT NULL,hash TEXT NOT NULL)",
  );
}

function eligible(device: DeviceRecord) {
  return (
    device.enrollment === "active" &&
    !device.paused &&
    (device.sourceKey.startsWith("esphome:") ||
      device.sourceKey.startsWith("lorawan:"))
  );
}

export function localEndpoint(
  sql: SqlStorage,
  id: string,
  revision: number,
  hash: string,
  widgets: Layout,
  records: readonly DeviceRecord[],
): PanelEndpoint | null {
  for (const { content } of widgets) {
    if (!("binding" in content) || content.binding.kind !== "measure") continue;
    const { deviceId } = content.binding;
    const source = records.find((record) => record.deviceId === deviceId);
    if (!source || !eligible(source)) continue;
    const endpoint = sql
      .exec<PanelEndpoint>(
        "SELECT origin,ca FROM panel_gateway WHERE gateway=?",
        source.gatewayId,
      )
      .toArray()[0];
    if (!endpoint) continue;
    sql.exec(
      `INSERT INTO panel_access(panel,gateway,revision,hash) VALUES(?,?,?,?)
 ON CONFLICT(panel) DO UPDATE SET gateway=excluded.gateway, revision=excluded.revision, hash=excluded.hash
 WHERE gateway<>excluded.gateway OR revision<>excluded.revision OR hash<>excluded.hash`,
      id,
      source.gatewayId,
      revision,
      hash,
    );
    return endpoint;
  }
  sql.exec("DELETE FROM panel_access WHERE panel=?", id);
  return null;
}

export async function gatewayGrants(
  sql: SqlStorage,
  scope: OrganisationExecutionScope,
  gateway: string,
  endpoint: PanelEndpoint,
): Promise<PanelGrant[]> {
  const records = await listGatewayDevices(
    scope.database,
    scope.organisationId,
    gateway,
  );
  const sensors = new Map(
    records
      .filter(eligible)
      .map((record) => [record.deviceId, record.sourceKey]),
  );
  sql.exec(
    `INSERT INTO panel_gateway(gateway,origin,ca) VALUES(?,?,?)
 ON CONFLICT(gateway) DO UPDATE SET origin=excluded.origin,ca=excluded.ca
 WHERE origin<>excluded.origin OR ca<>excluded.ca`,
    gateway,
    endpoint.origin,
    endpoint.ca,
  );
  const grants: PanelGrant[] = [];
  const rows = sql.exec<{
    id: string;
    revision: number;
    hash: string;
    widgets: string;
  }>(
    `SELECT s.id,s.revision,a.hash,s.widgets FROM touchscreen s
 JOIN panel_access a ON a.panel=s.id AND a.revision=s.revision WHERE a.gateway=?`,
    gateway,
  );
  for (const row of rows) {
    const widgets = parseLayout(JSON.parse(row.widgets));
    if (!widgets) continue;
    const bindings = widgets.map(({ content }) => {
      if (!("binding" in content) || content.binding.kind !== "measure")
        return null;
      const { deviceId, name, unit } = content.binding;
      const sourceKey = sensors.get(deviceId);
      return sourceKey ? { sourceKey, measure: name, unit } : null;
    });
    if (bindings.some(Boolean))
      grants.push({
        id: row.id,
        revision: row.revision,
        hash: row.hash,
        bindings,
      });
  }
  return grants;
}

import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { configuredOrganisationDatabases } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  forgetRevokedVoiceMacAddress,
  listRevokedVoiceMacNames,
  type RevokedVoiceMacName,
} from "./store";

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const RECORD_TTL_SECONDS = 60;

type VoiceDns = Readonly<{ token: string; zoneId: string; zoneName: string }>;

function voiceDns(env: Env): VoiceDns | null {
  const token = env.VOICE_DNS_API_TOKEN?.trim();
  const zoneId = env.VOICE_DNS_ZONE_ID?.trim();
  const zoneName = env.VOICE_DNS_ZONE_NAME?.trim();
  return token && zoneId && zoneName ? { token, zoneId, zoneName } : null;
}

export function voiceMacHostname(env: Env, nameId: string): string | null {
  const dns = voiceDns(env);
  return dns === null ? null : `${nameId}.voice.${dns.zoneName}`;
}

export function isPrivateVoiceAddress(address: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(address);
  if (match === null) return false;
  const octets = match.slice(1).map(Number);
  if (match.slice(1).some((part) => String(Number(part)) !== part))
    return false;
  if (octets.some((octet) => octet > 255)) return false;
  const [first, second] = octets as [number, number, number, number];
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

type DnsStep = "list" | "write" | "delete";

async function warnRefused(
  step: DnsStep,
  type: "A" | "TXT",
  response: Response,
): Promise<void> {
  let errors: string;
  try {
    const body = (await response.json()) as Readonly<{
      errors?: readonly Readonly<{ code?: unknown; message?: unknown }>[];
    }>;
    errors = (body.errors ?? [])
      .map((error) => `${String(error.code)}: ${String(error.message)}`)
      .join("; ");
  } catch {
    errors = "no JSON answer";
  }
  traceWarn("voice.dns.refused", {
    requestId: newRequestId(),
    step,
    record_type: type,
    status: response.status,
    dns_errors: errors.slice(0, 300),
  });
}

function warnFailed(step: DnsStep, type: "A" | "TXT", error: unknown): void {
  traceWarn("voice.dns.failed", {
    requestId: newRequestId(),
    step,
    record_type: type,
    error_message: (error instanceof Error
      ? error.message
      : String(error)
    ).slice(0, 300),
  });
}

async function zoneFetch(
  dns: VoiceDns,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`${CLOUDFLARE_API}/zones/${dns.zoneId}/dns_records${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${dns.token}`,
      "content-type": "application/json",
    },
  });
}

async function recordIds(
  dns: VoiceDns,
  type: "A" | "TXT",
  name: string,
): Promise<readonly string[] | null> {
  const query = new URLSearchParams({ type, name });
  const response = await zoneFetch(dns, `?${query.toString()}`);
  if (!response.ok) {
    await warnRefused("list", type, response);
    return null;
  }
  const body = (await response.json()) as Readonly<{
    result?: readonly Readonly<{ id?: unknown }>[];
  }>;
  return (body.result ?? []).flatMap((record) =>
    typeof record.id === "string" ? [record.id] : [],
  );
}

async function putRecord(
  env: Env,
  type: "A" | "TXT",
  name: string,
  content: string,
): Promise<boolean> {
  const dns = voiceDns(env);
  if (dns === null) return false;
  try {
    const existing = await recordIds(dns, type, name);
    if (existing === null) return false;
    const body = JSON.stringify({
      type,
      name,
      content,
      ttl: RECORD_TTL_SECONDS,
      ...(type === "A" ? { proxied: false } : {}),
    });
    const id = existing[0];
    const response = await zoneFetch(dns, id === undefined ? "" : `/${id}`, {
      method: id === undefined ? "POST" : "PUT",
      body,
    });
    if (!response.ok) await warnRefused("write", type, response);
    return response.ok;
  } catch (error) {
    warnFailed("write", type, error);
    return false;
  }
}

async function removeRecords(
  env: Env,
  type: "A" | "TXT",
  name: string,
): Promise<boolean> {
  const dns = voiceDns(env);
  if (dns === null) return false;
  try {
    const existing = await recordIds(dns, type, name);
    if (existing === null) return false;
    const responses = await Promise.all(
      existing.map((id) => zoneFetch(dns, `/${id}`, { method: "DELETE" })),
    );
    const refused = responses.find((response) => !response.ok);
    if (refused !== undefined) await warnRefused("delete", type, refused);
    return refused === undefined;
  } catch (error) {
    warnFailed("delete", type, error);
    return false;
  }
}

export const putVoiceMacAddress = (
  env: Env,
  hostname: string,
  address: string,
) => putRecord(env, "A", hostname, address);

export const putVoiceMacChallenge = (
  env: Env,
  hostname: string,
  value: string,
) => putRecord(env, "TXT", `_acme-challenge.${hostname}`, `"${value}"`);

export const removeVoiceMacChallenge = (env: Env, hostname: string) =>
  removeRecords(env, "TXT", `_acme-challenge.${hostname}`);

async function removeVoiceMacRecords(
  env: Env,
  hostname: string,
): Promise<boolean> {
  const [address, challenge] = await Promise.all([
    removeRecords(env, "A", hostname),
    removeVoiceMacChallenge(env, hostname),
  ]);
  return address && challenge;
}

export async function removeVoiceMacNames(
  env: Env,
  nameIds: readonly string[],
): Promise<boolean> {
  const removed = await Promise.all(
    nameIds.map(async (nameId) => {
      const hostname = voiceMacHostname(env, nameId);
      return hostname === null || removeVoiceMacRecords(env, hostname);
    }),
  );
  return removed.every(Boolean);
}

export async function removeRevokedVoiceMacName(
  env: Env,
  db: OrganisationDatabase,
  mac: RevokedVoiceMacName,
): Promise<boolean> {
  const hostname = voiceMacHostname(env, mac.nameId);
  if (hostname === null || !(await removeVoiceMacRecords(env, hostname)))
    return false;
  await forgetRevokedVoiceMacAddress(db, mac);
  return true;
}

export async function retryRevokedVoiceMacNames(env: Env): Promise<void> {
  if (voiceDns(env) === null) return;
  for (const db of configuredOrganisationDatabases(env))
    for (const mac of await listRevokedVoiceMacNames(db))
      await removeRevokedVoiceMacName(env, db, mac);
}

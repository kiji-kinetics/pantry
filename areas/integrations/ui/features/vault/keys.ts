import { isRecord } from "@kiji-kinetics/std";

import type { CredentialAccountRecord } from "@kiji-kinetics/control-api/portal/credential-inventory";
import { providerLabel } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import type { IntegrationRouteId } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/route-id";
import type { IntegrationsMessages } from "../integrations/integrations-messages";
import { VAULT_MESSAGES, type VaultMessages } from "./vault-messages";

/** The English words of a key: the values that the list carries. */
const KEY_WORDS = VAULT_MESSAGES.en.keys;

/**
 * The API keys tab: a read-only list of the credentials that Integrations
 * already stored. It shows metadata only; Integrations stays the place where a
 * key is added, rotated or revoked.
 */
export type VaultKeyStatus = "stored" | "attention" | "revoked" | "missing";

/**
 * A key as the list carries it. `name`, `service` and `kindLabel` are English;
 * `vaultKeyText` gives them in the person's language.
 */
export type VaultKeyView = Readonly<{
  keyId: string;
  name: string;
  service: string;
  kindLabel: string;
  status: VaultKeyStatus;
  changedAt: number | null;
  integrationId: IntegrationRouteId | null;
  accountId: string | null;
}>;

const ROUTED_PROVIDERS: Readonly<Record<string, IntegrationRouteId>> = {
  airtable: "airtable",
  dropbox: "dropbox",
  gmail: "gmail",
  google_drive: "google_drive",
  notion: "notion",
  shopify: "shopify",
  slack: "slack",
  square: "square",
  stripe: "stripe",
  whatsapp: "whatsapp",
};

/** Accounts that people removed are history, not keys in use. */
function isListedAccount(record: CredentialAccountRecord): boolean {
  return record.lifecycle !== "revoked";
}

export function keysOfInventory(
  accounts: readonly CredentialAccountRecord[],
): readonly VaultKeyView[] {
  return accounts.filter(isListedAccount).map(keyOfAccount);
}

function keyOfAccount(record: CredentialAccountRecord): VaultKeyView {
  const active = record.generations.find(
    (generation) => generation.lifecycle === "active",
  );
  const vault = active?.vault ?? { status: "missing" as const };
  const status: VaultKeyStatus =
    vault.status === "missing"
      ? "missing"
      : vault.status === "revoked"
        ? "revoked"
        : record.lifecycle === "active"
          ? "stored"
          : "attention";
  return {
    keyId: `account:${record.integrationAccountId}`,
    name: record.displayName,
    service:
      record.provider === "custom_api"
        ? KEY_WORDS.services.custom_api
        : providerLabel(record.provider),
    kindLabel: authModeLabel(record.connection.authMode),
    status,
    changedAt:
      vault.status === "missing" ? null : (vault.rotatedAt ?? vault.storedAt),
    integrationId: ROUTED_PROVIDERS[record.provider] ?? null,
    accountId: record.integrationAccountId,
  };
}

function authModeLabel(authMode: string): string {
  switch (authMode) {
    case "api_key":
    case "shared_pantry_app":
    case "webhook_secret":
      return KEY_WORDS.kinds[authMode];
    default:
      return KEY_WORDS.kinds.provider_sign_in;
  }
}

/** The organisation's own model key, when the inference route uses one. */
export function keysOfInferenceSelection(
  raw: unknown,
): readonly VaultKeyView[] {
  const kind =
    isRecord(raw) && isRecord(raw.selection) ? raw.selection.kind : null;
  const name =
    kind === "organisation_openai_api_key" ||
    kind === "organisation_anthropic_api_key" ||
    kind === "organisation_google_api_key"
      ? KEY_WORDS.modelKeys[kind]
      : null;
  return name === null
    ? []
    : [
        {
          keyId: `inference:${String(kind)}`,
          name,
          service: KEY_WORDS.services.ai_account,
          kindLabel: KEY_WORDS.kinds.api_key,
          status: "stored",
          changedAt: null,
          integrationId: "codex",
          accountId: null,
        },
      ];
}

export function keyStatusLabel(
  status: VaultKeyStatus,
  messages: VaultMessages,
  shared: IntegrationsMessages,
): string {
  return status === "attention"
    ? shared.needsAttention
    : messages.keys.statuses[status];
}

/** True when the key is a plain API key, which the list names by its service alone. */
export function isPlainApiKey(key: VaultKeyView): boolean {
  return key.kindLabel === KEY_WORDS.kinds.api_key;
}

/**
 * The name, service and kind of a key in the person's language. A provider's
 * name and an account's own name are data and stay as they are.
 */
export function vaultKeyText(
  key: VaultKeyView,
  messages: VaultMessages,
): Readonly<{ name: string; service: string; kind: string }> {
  return {
    name: wordIn(key.name, KEY_WORDS.modelKeys, messages.keys.modelKeys),
    service: wordIn(key.service, KEY_WORDS.services, messages.keys.services),
    kind: wordIn(key.kindLabel, KEY_WORDS.kinds, messages.keys.kinds),
  };
}

/** The word in `target` for an English word of `english`, else the value itself. */
function wordIn(
  value: string,
  english: Readonly<Record<string, string>>,
  target: Readonly<Record<string, string>>,
): string {
  const key = Object.keys(english).find((word) => english[word] === value);
  return key === undefined ? value : (target[key] ?? value);
}

import {
  parseVaultEventList,
  parseVaultItemList,
  parseVaultItemResult,
  parseVaultStoreResult,
  type VaultEvent,
  type VaultItemCommand,
  type VaultItemCreate,
  type VaultItemList,
  type VaultItemResult,
  type VaultStoreCommand,
  type VaultStoreResult,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  ControlApiError,
  controlMutation,
  controlRead,
  controlSecretMutation,
} from "@kiji-kinetics/control/portal/control-client";
import {
  inferencePath,
  vaultEventsPath,
  vaultItemsPath,
  vaultStorePath,
} from "@kiji-kinetics/control/portal/control-paths";
import { parseCredentialInventoryResponse } from "@kiji-kinetics/control-api/portal/credential-inventory";
import {
  keysOfInferenceSelection,
  keysOfInventory,
  type VaultKeyView,
} from "./keys";
import { VAULT_MESSAGES, vaultMessages } from "./vault-messages";

/** The Vault page talks to the Platform only through this, so previews can stand in. */
export type VaultTransport = Readonly<{
  list(organisationId: string): Promise<VaultItemList>;
  create(
    organisationId: string,
    create: VaultItemCreate,
  ): Promise<VaultItemResult>;
  command(
    organisationId: string,
    itemId: string,
    command: VaultItemCommand,
  ): Promise<VaultItemResult>;
  /** Owners and admins only: the inventory read refuses everyone else. */
  listKeys(organisationId: string): Promise<readonly VaultKeyView[]>;
  store(
    organisationId: string,
    command: VaultStoreCommand,
  ): Promise<VaultStoreResult>;
  events(
    organisationId: string,
    itemId: string | null,
  ): Promise<readonly VaultEvent[]>;
}>;

export const VAULT_TRANSPORT: VaultTransport = {
  async list(organisationId) {
    const list = parseVaultItemList(
      await controlRead(vaultItemsPath(organisationId)),
    );
    if (list === null) throw unexpected();
    return list;
  },
  // A sign-in carries a password, so it never enters the stored retry intent.
  async create(organisationId, create) {
    return parsedResult(
      await controlSecretMutation(
        vaultItemsPath(organisationId),
        "POST",
        create,
      ),
    );
  },
  async command(organisationId, itemId, command) {
    const path = `${vaultItemsPath(organisationId)}/${itemId}/commands`;
    return parsedResult(
      command.kind === "replace_sign_in"
        ? await controlSecretMutation(path, "POST", command)
        : await controlMutation(path, "POST", command),
    );
  },
  async listKeys(organisationId) {
    const [inventory, inference] = await Promise.all([
      controlRead(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/credentials`,
      ),
      // A missing model selection hides one row; it does not hide the list.
      controlRead(inferencePath(organisationId)).catch(() => null),
    ]);
    return [
      ...keysOfInferenceSelection(inference),
      ...keysOfInventory(parseCredentialInventoryResponse(inventory).accounts),
    ];
  },
  // The 1Password token travels only in its own request.
  async store(organisationId, command) {
    const path = vaultStorePath(organisationId);
    const raw =
      command.kind === "connect_onepassword"
        ? await controlSecretMutation(path, "POST", command)
        : await controlMutation(path, "POST", command);
    const result = parseVaultStoreResult(raw);
    if (result === null) throw unexpected();
    return result;
  },
  async events(organisationId, itemId) {
    const path = vaultEventsPath(organisationId);
    const events = parseVaultEventList(
      await controlRead(
        itemId === null ? path : `${path}?itemId=${encodeURIComponent(itemId)}`,
      ),
    );
    if (events === null) throw unexpected();
    return events;
  },
};

function parsedResult(raw: unknown): VaultItemResult {
  const result = parseVaultItemResult(raw);
  if (result === null) throw unexpected();
  return result;
}

/** A Vault answer that the page cannot read; the page words it itself. */
class UnexpectedVaultResponse extends Error {
  constructor() {
    super(VAULT_MESSAGES.en.errors.unexpectedResponse);
  }
}

function unexpected(): Error {
  return new UnexpectedVaultResponse();
}

/** What a person reads when a Vault change fails. */
export function vaultErrorMessage(error: unknown): string {
  const messages = vaultMessages();
  if (error instanceof UnexpectedVaultResponse)
    return messages.errors.unexpectedResponse;
  const code =
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
      ? error.details.error
      : null;
  switch (code) {
    case "vault_item_revision_conflict":
      return messages.errors.revisionConflict;
    case "vault_item_not_found":
      return messages.itemRemoved;
    case "vault_item_limit_reached":
      return messages.errors.limitReached;
    case "vault_item_invalid":
      return messages.errors.invalid;
    case "vault_item_store_failed":
    case "vault_unavailable":
      return messages.errors.saveFailed;
    case "vault_store_auth_failed":
      return messages.errors.tokenRefused;
    case "vault_store_vault_unknown":
      return messages.errors.vaultUnknown;
    case "vault_store_rate_limited":
      return messages.errors.rateLimited;
    case "vault_store_unavailable":
      return messages.errors.storeSilent;
    case "vault_store_not_connected":
      return messages.onePasswordNotConnected;
    default:
      return error instanceof Error
        ? error.message
        : messages.errors.saveFailed;
  }
}

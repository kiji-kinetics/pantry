import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import {
  parseVaultHandle,
  type VaultHandle,
} from "@kiji-kinetics/authority/credential-vault/domain";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import {
  prepareAccountContactVerificationsDelete,
  whatsappErasureStatements,
} from "@kiji-kinetics/area-inbox-contract/server/account-erasure";
import { prepareProviderAccountCleanup } from "@kiji-kinetics/area-integrations-contract/server/provider-account-cleanup";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  resolveIntegrationAccount,
  resolveProviderConnection,
  type IntegrationAccountMutation,
} from "@kiji-kinetics/connections/data/integration-account";
import {
  prepareControlMutationReceipt,
  prepareOnboardingAuditEvent,
  prepareOnboardingEvent,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import { providerServices } from "@kiji-kinetics/area-integrations-contract/server/provider-services";
import { parseActiveIntegrationProvider } from "@kiji-kinetics/connections/data/integration-provider-directory";
import { fileAccountErasureStatements } from "@kiji-kinetics/agent/context/files/index";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  prepareRemovedAccountPseudonymization,
  prepareRemovedAccountWebhooksDelete,
} from "@kiji-kinetics/connections/data/integration-account-writes";
import { prepareRemovedAccountResourcesErasure } from "@kiji-kinetics/connections/data/provider-resource";
import { prepareRemovedAccountInstallationDelete } from "@kiji-kinetics/tenancy/data/surface-installation-writes";
import { prepareRemovedConnectionRevocation } from "@kiji-kinetics/connections/data/provider-connection-writes";
import { prepareRemovedConnectionGenerationsRevocation } from "@kiji-kinetics/connections/data/provider-credential-generation";
import {
  hasSlackOrganisationConnection,
  revokeDisabledSlackOrganisationConnection,
} from "@kiji-kinetics/authority/slack/installation-store";
import { prepareConfigurationVersionStep } from "@kiji-kinetics/tenancy/data/organisation-onboarding-row";
import type {
  AccountRemovalBlocker,
  OrganisationServices,
  RemoveIntegrationAccountError,
  RemoveIntegrationAccountResult,
} from "@kiji-kinetics/area-organisation-contract/server/organisation-services";

type OrganisationStateRow = {
  readonly configurationVersion: unknown;
  readonly projectionRevision: unknown;
};

type VaultReferenceRow = {
  readonly vaultHandle: unknown;
  readonly providerNativeId: unknown;
};

type ProviderCleanupMetadata = {
  readonly credentialHandles: readonly VaultHandle[];
  readonly providerWebhookIds: readonly string[];
};

type ProviderCleanupInput = Parameters<
  OrganisationServices["readAccountRemovalBlocker"]
>[0];

type ProviderCleanup = Readonly<{
  sharedSlackInstallation: boolean;
  cleanupMetadata: ProviderCleanupMetadata;
  providerContext: Awaited<
    ReturnType<
      ReturnType<typeof providerServices.use>["readProviderCleanupContext"]
    >
  >;
}>;

export async function removeIntegrationAccount(input: {
  readonly db: OrganisationDatabase;
  readonly directory: GlobalDatabase;
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly removedByUserId: UserId;
  readonly mutation: IntegrationAccountMutation;
  readonly now: number;
}): Promise<
  Result<RemoveIntegrationAccountResult, RemoveIntegrationAccountError>
> {
  const session = input.db.withSession("first-primary");
  const account = await resolveIntegrationAccount({
    db: session,
    organisationId: input.organisationId,
    integrationAccountId: input.integrationAccountId,
  });
  if (!account.ok) {
    return { ok: false, error: { code: "integration_account_not_found" } };
  }
  if (account.value.lifecycle.kind !== "disabled") {
    return { ok: false, error: { code: "integration_account_not_disabled" } };
  }
  if (
    account.value.isDefaultForProvider &&
    account.value.accountKind !== "mailbox"
  ) {
    return {
      ok: false,
      error: { code: "integration_account_is_default_for_provider" },
    };
  }
  const state = await readOrganisationState(session, input.organisationId);
  if (state === null) {
    return { ok: false, error: { code: "integration_account_not_found" } };
  }
  if (
    state.configurationVersion !==
    input.mutation.boundary.expectedConfigurationVersion
  ) {
    return { ok: false, error: { code: "configuration_version_conflict" } };
  }
  const cleanup = await readProviderCleanup({
    db: session,
    directory: input.directory,
    account: account.value,
  });
  if (!cleanup.ok) return cleanup;
  const { sharedSlackInstallation, cleanupMetadata, providerContext } =
    cleanup.value;
  const configurationVersion = state.configurationVersion + 1;
  const projectionRevision = state.projectionRevision + 1;
  const providerAccountHash = await sha256Hex(account.value.providerAccountId);
  const responseBody = {
    receipt_id: input.mutation.identity.receiptId,
    organisation_id: input.organisationId,
    integration_account_id: input.integrationAccountId,
  };
  const cleanupId = `provider_cleanup_${crypto.randomUUID()}`;
  const statements: D1PreparedStatement[] = [];
  statements.push(
    prepareAccountContactVerificationsDelete(
      session,
      input.organisationId,
      input.integrationAccountId,
    ),
    ...prepareRemovedAccountResourcesErasure(
      session,
      input.integrationAccountId,
    ),
    prepareRemovedAccountWebhooksDelete(session, input.integrationAccountId),
    prepareRemovedAccountInstallationDelete(
      session,
      input.integrationAccountId,
    ),
    session
      .prepare(
        `DELETE FROM organisation_communication_destination
       WHERE organisation_id = ? AND integration_account_id = ?`,
      )
      .bind(input.organisationId, input.integrationAccountId),
    session
      .prepare(
        `DELETE FROM organisation_slack_channel
       WHERE organisation_id = ? AND integration_account_id = ?`,
      )
      .bind(input.organisationId, input.integrationAccountId),
    ...fileAccountErasureStatements(
      session,
      input.organisationId,
      input.integrationAccountId,
    ),
    ...whatsappErasureStatements(session, {
      kind: "account",
      integrationAccountId: input.integrationAccountId,
    }),
    prepareRemovedAccountPseudonymization(session, {
      providerAccountHash,
      now: input.now,
      organisationId: input.organisationId,
      integrationAccountId: input.integrationAccountId,
    }),
    session
      .prepare(
        `INSERT INTO provider_account_tombstone (
         integration_account_id, organisation_id, provider, environment,
         provider_account_hash, removed_by_user_id,
         removal_receipt_id, removed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.integrationAccountId,
        input.organisationId,
        account.value.provider,
        account.value.environment,
        providerAccountHash,
        input.removedByUserId,
        input.mutation.identity.receiptId,
        input.now,
      ),
  );
  if (sharedSlackInstallation) {
    statements.push(
      prepareRemovedConnectionGenerationsRevocation(session, {
        now: input.now,
        organisationId: input.organisationId,
        providerConnectionId: account.value.providerConnectionId,
      }),
      prepareRemovedConnectionRevocation(session, {
        now: input.now,
        organisationId: input.organisationId,
        providerConnectionId: account.value.providerConnectionId,
      }),
    );
  } else {
    statements.push(
      prepareProviderAccountCleanup(session, {
        cleanupId,
        organisationId: input.organisationId,
        integrationAccountId: input.integrationAccountId,
        provider: account.value.provider,
        environment: account.value.environment,
        now: input.now,
        providerAccountId: account.value.providerAccountId,
        providerConnectionId: account.value.providerConnectionId,
        credentialHandles: JSON.stringify(cleanupMetadata.credentialHandles),
        providerWebhookIds: JSON.stringify(cleanupMetadata.providerWebhookIds),
        providerContext,
      }),
    );
  }
  statements.push(
    ...prepareConfigurationVersionStep(session, {
      organisationId: input.organisationId,
      configurationVersion: state.configurationVersion,
      now: input.now,
    }),
    prepareControlMutationReceipt(session, {
      scope: input.mutation.scope,
      boundary: input.mutation.boundary,
      identity: input.mutation.identity,
      responseStatus: 200,
      responseBody,
    }),
    prepareOnboardingAuditEvent(session, input.mutation.identity, {
      organisationId: input.organisationId,
      environment: account.value.environment,
      actorUserId: input.removedByUserId,
      operation: "provider.account.remove",
      targetKind: "integration_account",
      targetId: input.integrationAccountId,
      oldLifecycle: "disabled",
      newLifecycle: "revoked",
      configurationVersion,
      projectionRevision,
      reasonCode: "merchant_removed",
    }),
    prepareOnboardingEvent(session, input.mutation.identity, {
      eventId: `event_${crypto.randomUUID()}`,
      eventType: "readiness_invalidated",
      organisationId: input.organisationId,
      environment: account.value.environment,
      projectionRevision,
      attributes: {
        reason_code: "provider_account_removed",
        integration_account_id: input.integrationAccountId,
      },
    }),
  );
  try {
    await session.batch(statements);
  } catch (error) {
    const latest = await readOrganisationState(session, input.organisationId);
    if (latest?.configurationVersion === state.configurationVersion)
      throw error;
    return { ok: false, error: { code: "configuration_version_conflict" } };
  }
  if (sharedSlackInstallation)
    await revokeDisabledSlackOrganisationConnection(input.directory, {
      organisationId: input.organisationId,
      integrationAccountId: input.integrationAccountId,
      now: input.now,
    });
  return {
    ok: true,
    value: {
      receiptId: input.mutation.identity.receiptId,
      configurationVersion,
      projectionRevision,
    },
  };
}

export async function readAccountRemovalBlocker(
  input: ProviderCleanupInput,
): Promise<AccountRemovalBlocker | null> {
  const cleanup = await readProviderCleanup(input);
  return cleanup.ok ? null : cleanup.error.code;
}

async function readProviderCleanup({
  db,
  directory,
  account,
}: ProviderCleanupInput): Promise<
  Result<ProviderCleanup, Readonly<{ code: AccountRemovalBlocker }>>
> {
  const { organisationId, integrationAccountId, providerConnectionId } =
    account;
  if (
    await openAttemptReferencesAccount(db, organisationId, integrationAccountId)
  )
    return { ok: false, error: { code: "provider_attempt_in_progress" } };
  const connection = await resolveProviderConnection({
    db,
    organisationId,
    providerConnectionId,
  });
  const provider = parseActiveIntegrationProvider(account.provider);
  if (!connection.ok || provider === null)
    return { ok: false, error: { code: "provider_connection_corrupt" } };
  if (
    account.provider === "slack" &&
    (await hasSlackOrganisationConnection(
      directory,
      organisationId,
      integrationAccountId,
    ))
  )
    return {
      ok: true,
      value: {
        sharedSlackInstallation: true,
        cleanupMetadata: { credentialHandles: [], providerWebhookIds: [] },
        providerContext: null,
      },
    };
  const isLastAccount =
    (await countOtherRetainedAccounts(
      db,
      providerConnectionId,
      integrationAccountId,
    )) === 0;
  const cleanupMetadata = await listProviderCleanupMetadata(
    db,
    organisationId,
    integrationAccountId,
    isLastAccount ? providerConnectionId : null,
  );
  const providerContext = await providerServices
    .use()
    .readProviderCleanupContext({
      db,
      integrationAccountId,
      provider,
      removeApplicationSubscription: isLastAccount,
    });
  return providerContext === null
    ? { ok: false, error: { code: "provider_connection_corrupt" } }
    : {
        ok: true,
        value: {
          sharedSlackInstallation: false,
          cleanupMetadata,
          providerContext,
        },
      };
}

async function readOrganisationState(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
): Promise<{
  readonly configurationVersion: number;
  readonly projectionRevision: number;
} | null> {
  const row = await db
    .prepare(
      `SELECT configuration_version AS configurationVersion,
            projection_revision AS projectionRevision
     FROM organisation_onboarding WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .first<OrganisationStateRow>();
  return row !== null &&
    typeof row.configurationVersion === "number" &&
    typeof row.projectionRevision === "number"
    ? {
        configurationVersion: row.configurationVersion,
        projectionRevision: row.projectionRevision,
      }
    : null;
}

async function openAttemptReferencesAccount(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  integrationAccountId: IntegrationAccountId,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS referenced
     FROM provider_connection_attempt
     WHERE organisation_id = ? AND existing_integration_account_id = ?
       AND lifecycle IN ('created', 'authorizing', 'callback_received', 'provisioning')
     LIMIT 1`,
    )
    .bind(organisationId, integrationAccountId)
    .first<{ readonly referenced: unknown }>();
  return row?.referenced === 1;
}

async function countOtherRetainedAccounts(
  db: OrganisationQuerySource,
  providerConnectionId: string,
  integrationAccountId: IntegrationAccountId,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
     FROM integration_account
     WHERE provider_connection_id = ? AND integration_account_id != ?
       AND lifecycle != 'revoked'`,
    )
    .bind(providerConnectionId, integrationAccountId)
    .first<{ readonly count: unknown }>();
  return typeof row?.count === "number" ? row.count : 0;
}

async function listProviderCleanupMetadata(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  integrationAccountId: IntegrationAccountId,
  providerConnectionId: string | null,
): Promise<ProviderCleanupMetadata> {
  const connectionFilter =
    providerConnectionId === null
      ? "AND 0"
      : "AND generation.provider_connection_id = ?";
  const statement = db.prepare(
    `SELECT webhook.provider_native_id AS providerNativeId,
            webhook.signing_secret_ref AS vaultHandle
     FROM provider_webhook AS webhook
     WHERE webhook.organisation_id = ? AND webhook.integration_account_id = ?
     UNION ALL
     SELECT NULL AS providerNativeId, generation.credential_ref AS vaultHandle
     FROM provider_credential_generation AS generation
     WHERE generation.organisation_id = ? ${connectionFilter}`,
  );
  const bound =
    providerConnectionId === null
      ? statement.bind(organisationId, integrationAccountId, organisationId)
      : statement.bind(
          organisationId,
          integrationAccountId,
          organisationId,
          providerConnectionId,
        );
  const rows = await bound.all<VaultReferenceRow>();
  const credentialHandles: VaultHandle[] = [];
  const providerWebhookIds: string[] = [];
  for (const row of rows.results ?? []) {
    if (typeof row.vaultHandle !== "string") {
      throw new Error("provider account vault reference is invalid");
    }
    const handle = parseVaultHandle(row.vaultHandle);
    if (!handle.ok) {
      throw new Error("provider account vault reference is invalid");
    }
    credentialHandles.push(handle.value);
    if (
      typeof row.providerNativeId === "string" &&
      row.providerNativeId.length > 0
    ) {
      providerWebhookIds.push(row.providerNativeId);
    }
  }
  return { credentialHandles, providerWebhookIds };
}

import {
  parseJevFeatureCommand,
  parseJevPaidUseCommand,
  type JevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import { assertNever } from "@kiji-kinetics/std";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { readCaseContextDiscoveryPolicy } from "@kiji-kinetics/agent/case-context-discovery/evaluation-store";
import {
  caseContextDiscoveryRoute,
  type CaseContextDiscoveryPolicy,
} from "@kiji-kinetics/agent/case-context-discovery/policy";
import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  currentTypeSafeAuthority,
  resolveTypeSafeCredential,
  sameTypeSafeAuthority,
} from "@kiji-kinetics/agent/typesafe/authority";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { PolicyJevPort } from "@kiji-kinetics/agent/actors/organisation/organisation-policy";
import { JEV_RELATED_CASES_LIMITS, jevAllowanceView } from "./limits";
import {
  disableJevMailClassification,
  enableJevMailClassification,
  jevMailCoverage,
  repinJevMailClassification,
} from "./mail-switch";
import {
  jevSpendingLimitReached,
  readJevPaidSpendMinor,
  readJevPaidUse,
  readJevPaymentAccount,
  readJevPlan,
  writeJevPaidUse,
  writeJevPaymentAccount,
  type JevPaymentAccount,
} from "./paid-use";
import { jevStripeConfig } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import {
  readJevScreenRelevance,
  writeJevScreenRelevance,
} from "./screen-relevance";
import { organisationPlacementConflict } from "@kiji-kinetics/tenancy/actors/organisation/organisation-record";

type JevCommandInput = Readonly<{
  organisationId: OrganisationId;
  actorId: string;
  body: unknown;
}>;

export interface OrganisationJevRpc {
  readJevFeatures(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<unknown>;
  manageJevPaidUse(input: JevCommandInput): Promise<unknown>;
  manageJevFeature(input: JevCommandInput): Promise<unknown>;
  syncJevPaymentAccount(
    input: Readonly<{
      organisationId: OrganisationId;
      account: JevPaymentAccount;
    }>,
  ): Promise<Result<Readonly<{ changed: boolean }>, { code: string }>>;
}

export type OrganisationJevHost = Readonly<{
  env: Env;
  storage: DurableObjectStorage;
  validateOrganisation(
    organisationId: OrganisationId,
  ): Result<unknown, { code: string }>;
  publishCaseContextDiscoveryConfiguration(
    input: JevCommandInput,
    scope: OrganisationExecutionScope,
  ): Promise<Result<unknown, { code: string }>>;
}>;

export async function readJevFeaturesForOrganisation(
  host: OrganisationJevHost,
  scope: OrganisationExecutionScope,
): Promise<Result<JevFeaturesView, { code: string }>> {
  const organisation = host.validateOrganisation(scope.organisationId);
  if (!organisation.ok) return organisation;
  const sql = host.storage.sql;
  const authority = currentTypeSafeAuthority(sql, scope.organisationId);
  const credential = await resolveTypeSafeCredential({
    sql,
    db: scope.database,
    keys: host.env,
    organisationId: scope.organisationId,
  });
  const mailboxes = await jevMailCoverage({
    db: scope.database,
    organisationId: scope.organisationId,
    authority,
    now: Date.now(),
  });
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return organisationPlacementConflict();
  const discovery = readCaseContextDiscoveryPolicy(
    sql,
    scope.organisationId,
  ).policy;
  const paidUse = readJevPaidUse(sql, scope.organisationId);
  const spentMinor = readJevPaidSpendMinor(
    sql,
    scope.organisationId,
    Date.now(),
  );
  return {
    ok: true,
    value: {
      funding: authority.kind,
      keyAvailable:
        credential !== null &&
        sameTypeSafeAuthority(credential.authority, authority),
      mailClassification: {
        enabled: mailboxes.some((mailbox) => mailbox.covered),
        mailboxes: mailboxes.map((mailbox) => ({
          integrationAccountId: mailbox.integrationAccountId,
          displayName: mailbox.displayName,
          covered: mailbox.covered,
        })),
      },
      relatedCases: {
        enabled: discovery.mode !== "disabled",
        mode: discovery.mode === "disabled" ? null : discovery.mode,
        sourceCount:
          discovery.mode === "disabled" ? 0 : discovery.sources.length,
      },
      screenRelevance: {
        enabled: readJevScreenRelevance(sql, scope.organisationId),
      },
      allowance:
        authority.kind === "pantry_platform"
          ? jevAllowanceView(sql, scope.organisationId, Date.now())
          : null,
      paidUse: {
        ...paidUse,
        spentMinor,
        limitReached:
          paidUse.enabled &&
          jevSpendingLimitReached(spentMinor, paidUse.spendingLimitMinor),
        highestSpendingLimitMinor: readJevPlan(sql).highestSpendingLimitMinor,
        priced: jevStripeConfig(host.env) !== null,
        paymentReady: paymentIsReady(sql, scope.organisationId),
      },
    },
  };
}

function paymentIsReady(
  sql: SqlStorage,
  organisationId: OrganisationId,
): boolean {
  return readJevPaymentAccount(sql, organisationId).paymentState === "active";
}

export async function manageJevPaidUseForOrganisation(
  host: OrganisationJevHost,
  input: Readonly<{
    organisationId: OrganisationId;
    actorId: string;
    body: unknown;
  }>,
  scope: OrganisationExecutionScope,
): Promise<Result<JevFeaturesView, { code: string }>> {
  const command = parseJevPaidUseCommand(input.body);
  if (command === null)
    return { ok: false, error: { code: "jev_paid_use_invalid" } };
  const sql = host.storage.sql;
  if (command.spendingLimitMinor > readJevPlan(sql).highestSpendingLimitMinor)
    return { ok: false, error: { code: "jev_paid_use_invalid" } };
  if (command.enabled && !readJevPaidUse(sql, scope.organisationId).enabled) {
    if (jevStripeConfig(host.env) === null)
      return { ok: false, error: { code: "jev_paid_use_closed" } };
    if (!paymentIsReady(sql, scope.organisationId))
      return { ok: false, error: { code: "jev_payment_setup_required" } };
  }
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return organisationPlacementConflict();
  host.storage.transactionSync(
    writeJevPaidUse.bind(null, host.storage.sql, {
      organisationId: scope.organisationId,
      enabled: command.enabled,
      spendingLimitMinor: command.spendingLimitMinor,
      actorId: input.actorId,
      now: Date.now(),
    }),
  );
  return readJevFeaturesForOrganisation(host, scope);
}

export async function syncJevPaymentAccountForOrganisation(
  host: OrganisationJevHost,
  input: Readonly<{
    organisationId: OrganisationId;
    account: JevPaymentAccount;
  }>,
  scope: OrganisationExecutionScope,
): Promise<Result<Readonly<{ changed: boolean }>, { code: string }>> {
  const organisation = host.validateOrganisation(scope.organisationId);
  if (!organisation.ok) return organisation;
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return organisationPlacementConflict();
  return {
    ok: true,
    value: {
      changed: host.storage.transactionSync(
        writeJevPaymentAccount.bind(null, host.storage.sql, {
          organisationId: scope.organisationId,
          account: input.account,
          now: Date.now(),
        }),
      ),
    },
  };
}

export async function manageJevFeatureForOrganisation(
  host: OrganisationJevHost,
  input: Readonly<{
    organisationId: OrganisationId;
    actorId: string;
    body: unknown;
  }>,
  scope: OrganisationExecutionScope,
): Promise<Result<JevFeaturesView, { code: string }>> {
  const command = parseJevFeatureCommand(input.body);
  if (command === null)
    return { ok: false, error: { code: "jev_feature_invalid" } };
  const sql = host.storage.sql;
  const authority = currentTypeSafeAuthority(sql, scope.organisationId);
  if (command.enabled) {
    const credential = await resolveTypeSafeCredential({
      sql,
      db: scope.database,
      keys: host.env,
      organisationId: scope.organisationId,
    });
    if (
      credential === null ||
      !sameTypeSafeAuthority(credential.authority, authority)
    )
      return { ok: false, error: { code: "jev_key_unavailable" } };
  }
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return organisationPlacementConflict();
  const now = Date.now();
  switch (command.feature) {
    case "mail_classification":
      if (!command.enabled) {
        await disableJevMailClassification({
          db: scope.database,
          organisationId: scope.organisationId,
          now,
        });
        break;
      }
      if (
        (await enableJevMailClassification({
          db: scope.database,
          organisationId: scope.organisationId,
          authority,
          actorId: input.actorId,
          now,
        })) === 0
      )
        return {
          ok: false,
          error: { code: "jev_feature_source_unavailable" },
        };
      break;
    case "related_cases": {
      const head = readCaseContextDiscoveryPolicy(sql, scope.organisationId);
      let policy: CaseContextDiscoveryPolicy = { mode: "disabled" };
      if (command.enabled) {
        const sources = (
          await listIntegrationAccounts({
            db: scope.database,
            organisationId: scope.organisationId,
          })
        ).filter(
          (account) =>
            account.provider === "gmail" && account.lifecycle.kind === "active",
        );
        if (sources.length === 0)
          return {
            ok: false,
            error: { code: "jev_feature_source_unavailable" },
          };
        policy = {
          mode:
            command.mode ??
            (head.policy.mode === "shadow" ? "shadow" : "metadata_only"),
          route: caseContextDiscoveryRoute(authority),
          sources: sources.slice(0, 20).map((account) => ({
            source: "gmail" as const,
            integrationAccountId: account.integrationAccountId,
          })),
          limits: JEV_RELATED_CASES_LIMITS,
        };
      }
      const published = await host.publishCaseContextDiscoveryConfiguration(
        {
          organisationId: input.organisationId,
          actorId: input.actorId,
          body: {
            commandId: `jev-settings-${crypto.randomUUID()}`,
            expectedRevision: head.revision,
            policy,
          },
        },
        scope,
      );
      if (!published.ok) return published;
      break;
    }
    case "screen_relevance":
      host.storage.transactionSync(
        writeJevScreenRelevance.bind(null, sql, {
          organisationId: scope.organisationId,
          enabled: command.enabled,
          actorId: input.actorId,
          now,
        }),
      );
      break;
    default:
      assertNever(command);
  }
  return readJevFeaturesForOrganisation(host, scope);
}

export const JEV_FOR_POLICY: PolicyJevPort = {
  repinMailClassification: repinJevMailClassification,
};

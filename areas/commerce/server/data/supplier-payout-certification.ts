import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { isNonEmptyString, isNonNegativeInteger } from "@kiji-kinetics/std";

export const SUPPLIER_PAYOUT_ADAPTER_VERSIONS = {
  gmo_aozora_private: "gmo_aozora_private@unreleased",
  wise_enterprise_payouts: "wise_enterprise_payouts@unreleased",
} as const;

export type SupplierPayoutRail = keyof typeof SUPPLIER_PAYOUT_ADAPTER_VERSIONS;

const PAYOUT_EVIDENCE_SOURCES = [
  "deterministic_fixture",
  "provider_sandbox",
  "controlled_live",
] as const;

type PayoutEvidenceSource = (typeof PAYOUT_EVIDENCE_SOURCES)[number];

export const PAYOUT_CERTIFICATION_CHECKS = [
  "transfer_success",
  "transfer_rejection",
  "interruption_recovery",
  "duplicate_submission",
  "inquiry_reconciliation",
  "return_handling",
  "reversal_handling",
  "fee_ceiling_enforcement",
] as const;

type PayoutCertificationCheck = (typeof PAYOUT_CERTIFICATION_CHECKS)[number];

export type SupplierPayoutCertification = Readonly<{
  testRunId: string;
  rail: SupplierPayoutRail;
  integrationAccountId: string;
  sourceReference: string;
  fundingMode: "balance";
  environment: "development" | "production";
  adapterVersion: string;
  evidenceSource: PayoutEvidenceSource;
  checks: readonly PayoutCertificationCheck[];
  certifiedCurrency: string;
  certifiedMaximumMinor: number;
  evidenceDigest: string;
  certifiedAt: number;
}>;

type PayoutCertificationError = Readonly<{
  code:
    | "payout_certification_invalid"
    | "payout_certification_incomplete"
    | "payout_certification_environment_mismatch"
    | "payout_certification_conflict";
  field?: string;
}>;

function payoutEvidenceSupportsEnvironment(
  source: PayoutEvidenceSource,
  environment: "development" | "production",
): boolean {
  return environment === "production"
    ? source === "controlled_live"
    : source !== "controlled_live";
}

export async function recordSupplierPayoutCertification(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    certification: SupplierPayoutCertification;
    now: number;
  }>,
): Promise<
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; error: PayoutCertificationError }>
> {
  const { certification } = input;
  const missing = PAYOUT_CERTIFICATION_CHECKS.filter(
    (check) => !certification.checks.includes(check),
  );
  if (missing.length > 0) {
    return {
      ok: false,
      error: { code: "payout_certification_incomplete", field: missing[0] },
    };
  }
  if (
    !payoutEvidenceSupportsEnvironment(
      certification.evidenceSource,
      certification.environment,
    )
  ) {
    return {
      ok: false,
      error: { code: "payout_certification_environment_mismatch" },
    };
  }
  if (
    certification.adapterVersion !==
    SUPPLIER_PAYOUT_ADAPTER_VERSIONS[certification.rail]
  ) {
    return {
      ok: false,
      error: { code: "payout_certification_invalid", field: "adapterVersion" },
    };
  }
  try {
    await input.db
      .prepare(
        `INSERT INTO supplier_payout_certification (
         organisation_id, test_run_id, rail, integration_account_id, source_reference,
         funding_mode, environment, adapter_version, evidence_source,
         matrix_version, checks_json, certified_currency, certified_maximum_minor,
         evidence_digest, certified_at, recorded_at, certified_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 'organisation_admin')`,
      )
      .bind(
        input.organisationId,
        certification.testRunId,
        certification.rail,
        certification.integrationAccountId,
        certification.sourceReference,
        certification.fundingMode,
        certification.environment,
        certification.adapterVersion,
        certification.evidenceSource,
        JSON.stringify(certification.checks),
        certification.certifiedCurrency,
        certification.certifiedMaximumMinor,
        certification.evidenceDigest,
        certification.certifiedAt,
        input.now,
      )
      .run();
    return { ok: true };
  } catch {
    return { ok: false, error: { code: "payout_certification_conflict" } };
  }
}

export async function payoutIsCertified(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    rail: SupplierPayoutRail;
    integrationAccountId: string;
    sourceReference: string;
    fundingMode: "balance";
    environment: "development" | "production";
    currency: string;
    amountMinor: number;
  }>,
): Promise<boolean> {
  const row = await input.db
    .prepare(
      `SELECT 1 AS certified
     FROM supplier_payout_certification
     WHERE organisation_id = ? AND rail = ? AND integration_account_id = ? AND source_reference = ?
       AND funding_mode = ? AND environment = ? AND adapter_version = ?
       AND matrix_version = 1 AND certified_currency = ?
       AND certified_maximum_minor >= ?
     LIMIT 1`,
    )
    .bind(
      input.organisationId,
      input.rail,
      input.integrationAccountId,
      input.sourceReference,
      input.fundingMode,
      input.environment,
      SUPPLIER_PAYOUT_ADAPTER_VERSIONS[input.rail],
      input.currency,
      input.amountMinor,
    )
    .first<{ readonly certified: unknown }>();
  return row?.certified === 1;
}

export async function listSupplierPayoutCertifications(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly SupplierPayoutCertification[]> {
  const result = await db
    .prepare(
      `SELECT test_run_id AS testRunId, rail,
            integration_account_id AS integrationAccountId,
            source_reference AS sourceReference, funding_mode AS fundingMode,
            environment, adapter_version AS adapterVersion,
            evidence_source AS evidenceSource, checks_json AS checksJson,
            certified_currency AS certifiedCurrency,
            certified_maximum_minor AS certifiedMaximumMinor,
            evidence_digest AS evidenceDigest, certified_at AS certifiedAt
     FROM supplier_payout_certification
     WHERE organisation_id = ?
     ORDER BY certified_at DESC, test_run_id ASC`,
    )
    .bind(organisationId)
    .all<Record<string, unknown>>();
  return (result.results ?? []).flatMap((row) => {
    const certification = parseCertificationRow(row);
    return certification ? [certification] : [];
  });
}

function parseCertificationRow(
  row: Record<string, unknown>,
): SupplierPayoutCertification | null {
  const checks = parseCertificationChecks(row.checksJson);
  const source = PAYOUT_EVIDENCE_SOURCES.find(
    (known) => known === row.evidenceSource,
  );
  const {
    testRunId,
    rail,
    integrationAccountId,
    sourceReference,
    fundingMode,
    environment,
    adapterVersion,
    certifiedCurrency,
    certifiedMaximumMinor,
    evidenceDigest,
    certifiedAt,
  } = row;
  if (
    !isNonEmptyString(testRunId) ||
    !isSupplierPayoutRail(rail) ||
    !isNonEmptyString(integrationAccountId) ||
    !isNonEmptyString(sourceReference) ||
    fundingMode !== "balance" ||
    (environment !== "development" && environment !== "production") ||
    !isNonEmptyString(adapterVersion) ||
    source === undefined ||
    checks === null ||
    !isNonEmptyString(certifiedCurrency) ||
    !isNonNegativeInteger(certifiedMaximumMinor) ||
    !isNonEmptyString(evidenceDigest) ||
    !isNonNegativeInteger(certifiedAt)
  )
    return null;
  return {
    testRunId,
    rail,
    integrationAccountId,
    sourceReference,
    fundingMode,
    environment,
    adapterVersion,
    evidenceSource: source,
    checks,
    certifiedCurrency,
    certifiedMaximumMinor,
    evidenceDigest,
    certifiedAt,
  };
}

function isSupplierPayoutRail(raw: unknown): raw is SupplierPayoutRail {
  return (
    typeof raw === "string" &&
    Object.hasOwn(SUPPLIER_PAYOUT_ADAPTER_VERSIONS, raw)
  );
}

function parseCertificationChecks(
  raw: unknown,
): readonly PayoutCertificationCheck[] | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const checks: PayoutCertificationCheck[] = [];
  for (const value of parsed) {
    const check = PAYOUT_CERTIFICATION_CHECKS.find((known) => known === value);
    if (check === undefined) return null;
    checks.push(check);
  }
  return checks;
}

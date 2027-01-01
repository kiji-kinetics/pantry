import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import { isRecord } from "@kiji-kinetics/std";
import {
  configurationVersionPredicate,
  prepareInferenceSelectionRevision,
} from "@kiji-kinetics/tenancy/data/organisation-onboarding-row";
import {
  prepareOtherModelCredentialsRevocation,
  type ModelKeyProvider,
} from "@kiji-kinetics/authority/credential-vault/index";
import {
  isSlackReasoningEffort,
  type SlackReasoningEffort,
} from "@kiji-kinetics/control-api";

export type OrganisationInferenceSelection =
  | { readonly kind: "claude_oauth" }
  | { readonly kind: "codex_subscription" }
  | { readonly kind: "organisation_openai_api_key" }
  | { readonly kind: "organisation_anthropic_api_key" }
  | { readonly kind: "organisation_google_api_key" }
  | { readonly kind: "pantry_platform" };

export type ApiKeySelectionKind = Extract<
  OrganisationInferenceSelection["kind"],
  `organisation_${ModelKeyProvider}_api_key`
>;

export const API_KEY_SELECTION_PROVIDER: Readonly<
  Record<ApiKeySelectionKind, ModelKeyProvider>
> = {
  organisation_openai_api_key: "openai",
  organisation_anthropic_api_key: "anthropic",
  organisation_google_api_key: "google",
};

const CLOSED_LIFECYCLES: ReadonlySet<string> = new Set([
  "activating",
  "suspended",
  "archived",
  "purging",
  "purged",
]);

export function modelSelectionIsClosed(lifecycle: unknown): boolean {
  return typeof lifecycle !== "string" || CLOSED_LIFECYCLES.has(lifecycle);
}

export function isApiKeySelectionKind(
  kind: OrganisationInferenceSelection["kind"],
): kind is ApiKeySelectionKind {
  return Object.hasOwn(API_KEY_SELECTION_PROVIDER, kind);
}

function inferenceSelectionKeyProvider({
  kind,
}: OrganisationInferenceSelection): ModelKeyProvider | null {
  return isApiKeySelectionKind(kind) ? API_KEY_SELECTION_PROVIDER[kind] : null;
}

type OrganisationInferenceSelectionSnapshot = {
  readonly organisationId: OrganisationId;
  readonly selection: OrganisationInferenceSelection;
  readonly slackReasoningEffort: SlackReasoningEffort | null;
  readonly configurationVersion: number;
};

type OrganisationInferenceSelectionError =
  | { readonly code: "organisation_not_found" }
  | { readonly code: "configuration_version_conflict" }
  | {
      readonly code: "organisation_lifecycle_conflict";
      readonly lifecycle: string;
    };

type SelectionRow = {
  readonly selectionKind: unknown;
  readonly slackReasoningEffort: unknown;
  readonly configurationVersion: unknown;
};

type OrganisationStateRow = {
  readonly lifecycle: unknown;
  readonly configurationVersion: unknown;
  readonly projectionRevision: unknown;
};

export function parseOrganisationInferenceSelection(
  raw: unknown,
): Result<
  OrganisationInferenceSelection,
  { readonly code: "inference_selection_invalid" }
> {
  if (
    !isRecord(raw) ||
    Object.keys(raw).length !== 1 ||
    typeof raw.kind !== "string"
  ) {
    return { ok: false, error: { code: "inference_selection_invalid" } };
  }
  switch (raw.kind) {
    case "claude_oauth":
    case "codex_subscription":
    case "organisation_openai_api_key":
    case "organisation_anthropic_api_key":
    case "organisation_google_api_key":
    case "pantry_platform":
      return { ok: true, value: { kind: raw.kind } };
    default:
      return { ok: false, error: { code: "inference_selection_invalid" } };
  }
}

export async function readOrganisationInferenceSelection(input: {
  readonly db: OrganisationQuerySource;
  readonly organisationId: OrganisationId;
}): Promise<OrganisationInferenceSelectionSnapshot | null> {
  const row = await input.db
    .prepare(
      `SELECT inference.selection_kind AS selectionKind,
            slack.effort AS slackReasoningEffort,
            onboarding.configuration_version AS configurationVersion
     FROM organisation_onboarding AS onboarding
     LEFT JOIN organisation_inference_selection AS inference
       ON inference.organisation_id = onboarding.organisation_id
     LEFT JOIN organisation_slack_reasoning_effort AS slack
       ON slack.organisation_id = onboarding.organisation_id
     WHERE onboarding.organisation_id = ?`,
    )
    .bind(input.organisationId)
    .first<SelectionRow>();
  if (row === null) return null;
  const selection =
    row.selectionKind === null
      ? defaultOrganisationInferenceSelection()
      : requirePersistedOrganisationInferenceSelection(row.selectionKind);
  return {
    organisationId: input.organisationId,
    selection,
    slackReasoningEffort: requirePersistedSlackReasoningEffort(
      row.slackReasoningEffort,
    ),
    configurationVersion: requirePositiveInteger(
      row.configurationVersion,
      "organisation inference configuration version",
    ),
  };
}

export function prepareOrganisationSlackReasoningEffortWrite(
  db: OrganisationQuerySource,
  input: {
    readonly organisationId: OrganisationId;
    readonly effort: SlackReasoningEffort | null;
    readonly selectedByUserId: UserId;
    readonly now: number;
  },
): D1PreparedStatement {
  if (input.effort === null)
    return db
      .prepare(
        `DELETE FROM organisation_slack_reasoning_effort WHERE organisation_id = ?`,
      )
      .bind(input.organisationId);
  return db
    .prepare(
      `INSERT INTO organisation_slack_reasoning_effort (
         organisation_id, effort, selected_by_user_id, selected_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT (organisation_id) DO UPDATE SET
         effort = excluded.effort,
         selected_by_user_id = excluded.selected_by_user_id,
         selected_at = excluded.selected_at`,
    )
    .bind(
      input.organisationId,
      input.effort,
      input.selectedByUserId,
      input.now,
    );
}

export async function selectOrganisationInferenceSelection(input: {
  readonly db: OrganisationDatabase;
  readonly organisationId: OrganisationId;
  readonly selection: OrganisationInferenceSelection;
  readonly expectedConfigurationVersion: number;
  readonly selectedByUserId: UserId;
  readonly now: number;
}): Promise<
  Result<
    Omit<OrganisationInferenceSelectionSnapshot, "slackReasoningEffort">,
    OrganisationInferenceSelectionError
  >
> {
  const current = await input.db
    .prepare(
      `SELECT lifecycle,
            configuration_version AS configurationVersion,
            projection_revision AS projectionRevision
     FROM organisation_onboarding
     WHERE organisation_id = ?`,
    )
    .bind(input.organisationId)
    .first<OrganisationStateRow>();
  if (current === null)
    return { ok: false, error: { code: "organisation_not_found" } };
  const configurationVersion = requirePositiveInteger(
    current.configurationVersion,
    "organisation inference configuration version",
  );
  if (configurationVersion !== input.expectedConfigurationVersion) {
    return { ok: false, error: { code: "configuration_version_conflict" } };
  }
  if (typeof current.lifecycle !== "string") {
    throw new Error("organisation inference lifecycle is invalid");
  }
  if (modelSelectionIsClosed(current.lifecycle)) {
    return {
      ok: false,
      error: {
        code: "organisation_lifecycle_conflict",
        lifecycle: current.lifecycle,
      },
    };
  }
  const projectionRevision = requirePositiveInteger(
    current.projectionRevision,
    "organisation inference projection revision",
  );
  const nextConfigurationVersion = configurationVersion + 1;
  const nextProjectionRevision = projectionRevision + 1;
  const session = input.db.withSession("first-primary");
  const invalidateReadiness = current.lifecycle !== "active";
  const unchanged = configurationVersionPredicate(
    input.organisationId,
    configurationVersion,
  );
  const removedKeys = await prepareOtherModelCredentialsRevocation({
    db: session,
    organisationId: input.organisationId,
    keep: inferenceSelectionKeyProvider(input.selection),
    now: input.now,
    guard: unchanged,
  });
  const statements = [
    session
      .prepare(
        `INSERT INTO organisation_inference_selection (
         organisation_id, selection_kind, selected_by_user_id, selected_at
       ) SELECT ?, ?, ?, ? WHERE ${unchanged.sql}
       ON CONFLICT (organisation_id) DO UPDATE SET
         selection_kind = excluded.selection_kind,
         selected_by_user_id = excluded.selected_by_user_id,
         selected_at = excluded.selected_at`,
      )
      .bind(
        input.organisationId,
        input.selection.kind,
        input.selectedByUserId,
        input.now,
        ...unchanged.bindings,
      ),
    ...removedKeys,
    prepareInferenceSelectionRevision(session, {
      nextConfigurationVersion,
      nextProjectionRevision,
      invalidateReadiness,
      now: input.now,
      organisationId: input.organisationId,
      configurationVersion,
    }),
  ];
  const results = await session.batch(statements);
  if (results.at(-1)?.meta.changes !== 1) {
    return { ok: false, error: { code: "configuration_version_conflict" } };
  }
  return {
    ok: true,
    value: {
      organisationId: input.organisationId,
      selection: input.selection,
      configurationVersion: nextConfigurationVersion,
    },
  };
}

function defaultOrganisationInferenceSelection(): OrganisationInferenceSelection {
  return { kind: "codex_subscription" };
}

function requirePersistedOrganisationInferenceSelection(
  raw: unknown,
): OrganisationInferenceSelection {
  const parsed = parseOrganisationInferenceSelection({ kind: raw });
  if (!parsed.ok)
    throw new Error("organisation inference selection is invalid");
  return parsed.value;
}

function requirePersistedSlackReasoningEffort(
  raw: unknown,
): SlackReasoningEffort | null {
  if (raw === null) return null;
  if (!isSlackReasoningEffort(raw))
    throw new Error("organisation Slack reasoning effort is invalid");
  return raw;
}

function requirePositiveInteger(raw: unknown, field: string): number {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 1) {
    throw new Error(`${field} is invalid`);
  }
  return raw;
}

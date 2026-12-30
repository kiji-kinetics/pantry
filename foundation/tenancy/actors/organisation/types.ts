import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationPlanId } from "../../plans";

export type OrganisationPing = {
  ok: true;
  kind: "organisation";
};

export type OrganisationStatus = "active" | "suspended" | "deleted" | "purged";

export type OrganisationMetaInput = {
  organisationId: OrganisationId;
  name: string;
  plan: OrganisationPlanId;
  status: OrganisationStatus;
  createdAt: number;
};

export type OrganisationMeta = OrganisationMetaInput;

export type OrganisationMetaRequest = {
  requestingOrganisationId: OrganisationId;
};

export type OrganisationStateError =
  | { code: "organisation_not_initialized" }
  | { code: "organisation_mismatch" }
  | { code: "invalid_policy_snapshot" }
  | {
      code: "policy_version_stale";
      activeVersion: number;
      receivedVersion: number;
    }
  | { code: "policy_version_conflict"; version: number };

export type OrganisationPlacementConflict = {
  readonly code: "organisation_placement_conflict";
};

export type OrganisationCommandFailure =
  OrganisationStateError | OrganisationPlacementConflict;

export type OrganisationCutoverCueSettlementInput = {
  readonly organisationId: OrganisationId;
  readonly settledAt: number;
};

export type OrganisationCutoverCueSettlementError = {
  readonly code: "organisation_cutover_cue_mismatch";
};

export type OrganisationMetaRow = Record<string, SqlStorageValue> & {
  organisation_id: string;
  name: string;
  plan: OrganisationPlanId;
  status: OrganisationStatus;
  created_at: number;
};

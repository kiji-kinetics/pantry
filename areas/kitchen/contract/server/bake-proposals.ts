import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type BakeProposalState =
  "waiting" | "open" | "approved" | "rejected" | "ended";

export type BakeDecidedVia = "portal" | "slack";
export type BakeDeciderRole = "owner" | "admin" | "operator";

export type BakeProposal = Readonly<{
  proposalId: string;
  inventoryItemId: string;
  productName: string;
  state: BakeProposalState;
  origin: "stock" | "agent";
  caseId: string;
  workflowId: string;
  workflowRevision: number;
  workflowDigest: string;
  quantityPieces: number;
  mouldGroups: number;
  piecesPerGroup: number;
  kitchenLocation: string;
  oven: Readonly<{ deviceId: string; name: string }> | null;
  stockLocationId: string | null;
  stockAvailable: number;
  stockLevel: number;
  proposedBy: string;
  proposedAt: number;
  openedAt: number | null;
  announcedAt: number | null;
  decision: Readonly<{
    by: string;
    role: BakeDeciderRole;
    via: BakeDecidedVia;
    at: number;
    reason: string | null;
  }> | null;
  endedAt: number | null;
  endReason: string | null;
}>;

export type BakeProposalRecords = Readonly<{
  readBakeProposal(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    proposalId: string,
  ): Promise<BakeProposal | null>;
  readBakeProposalCardTs(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    proposalId: string,
  ): Promise<string | null>;
  markBakeProposalAnnounced(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    proposalId: string,
    at: number,
    cardTs: string | null,
  ): Promise<void>;
}>;

export const bakeProposalRecords = definePort<BakeProposalRecords>(
  "bake_proposal_records",
);

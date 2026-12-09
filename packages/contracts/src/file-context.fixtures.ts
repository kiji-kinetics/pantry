import type {
  FileGrantSyncState,
  FileResourceGrantTarget,
  FileResourceScope,
} from "./index.ts";
import type { CanonicalContextSourceRef } from "./types/CanonicalContextSourceRef";
import type { ContextSourceRevision } from "./types/ContextSourceRevision";

export const driveFileScope = {
  kind: "gdrive_file",
  providerFileId: "drive-file-1",
  name: "Recipe",
} satisfies FileResourceScope;

export const fileGrantTarget = {
  kind: "file_resource",
  capabilityId: "file.read",
  capabilityVersion: 1,
  integrationAccountId: "ia_1",
  scope: driveFileScope,
} satisfies FileResourceGrantTarget;

export const fileSegmentSource = {
  kind: "file_segment",
  integrationAccountId: "ia_1",
  provider: "google_drive",
  providerFileId: "drive-file-1",
  segmentIndex: 0,
} satisfies CanonicalContextSourceRef;

export const fileSourceRevision = {
  kind: "file",
  sequence: 1,
  providerRevision: {
    kind: "gdrive",
    version: "15",
    modifiedTime: "2026-01-01T00:00:00.000Z",
    headRevisionId: null,
  },
} satisfies ContextSourceRevision;

export const pendingFileGrantSync = {
  kind: "pending",
  nextRunAt: 1,
} satisfies FileGrantSyncState;

export const invalidMixedSource = {
  kind: "case_entry",
  caseId: "case_1",
  entryId: "entry_1",
  // @ts-expect-error File identity cannot enter a Case-entry source.
  providerFileId: "id:file",
} satisfies CanonicalContextSourceRef;

export const invalidReconcilingState = {
  kind: "reconciling",
  leaseId: "lease_1",
  startedAt: 1,
  // @ts-expect-error A reconciling state requires a lease expiry.
} satisfies FileGrantSyncState;

export const invalidFileRevision = {
  kind: "file",
  sequence: 1,
  // @ts-expect-error A file revision requires its provider revision.
} satisfies ContextSourceRevision;

import type { CommerceObservationEntity } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import type { SessionExecutionAdmission } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/index";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type {
  CommerceEntityPlaneError,
  CommerceGraphQuery,
  SystemCommerceEntityKind,
} from "@kiji-kinetics/commerce-contracts";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationMember } from "@kiji-kinetics/tenancy/data/control-plane";
import type {
  CommerceGraphQueryReader,
  ReadNamedCommerceQuery,
} from "./graph-reads";
import type { CommerceContextAssemblyError } from "./read-errors";

export type PreparedCommerceRead = Readonly<{
  execution: SessionExecutionAdmission;
  merchantId: string;
  integrationAccountId: string;
  resourceScope: string;
  grants: readonly AccessGrant[];
  label: FlowLabel;
  reader: CommerceGraphQueryReader;
  now: string;
}>;

export type StaffPageWork = Readonly<{
  member: OrganisationMember;
  prepared: PreparedCommerceRead;
  context: Readonly<{ client: CommerceAdminClient; merchantId: string }>;
}>;

type CommerceReadGrantScope = Readonly<{
  organisationId: string;
  merchantId: string;
  grants: readonly AccessGrant[];
  now: string;
}>;

type CommerceReadGrantSelection = Result<
  AccessGrant,
  CommerceContextAssemblyError
>;

type PrepareCommerceRead = (
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
  selectGrant: (input: CommerceReadGrantScope) => CommerceReadGrantSelection,
  label: string,
) => Promise<PreparedCommerceRead>;

type AdmitCommerceReadObservation = (
  storage: DurableObjectStorage,
  lease: HarnessTurnLease,
  prepared: PreparedCommerceRead,
  value: unknown,
  sourceRevision: number,
  label: string,
  observedEntities?: readonly CommerceObservationEntity[],
) => Promise<void>;

type PrepareStaffPageWork = (
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
  read: "order" | "product" | "recipe_revision" | "supplier_directory",
  label: string,
  role?: "viewer" | "operator" | "admin",
) => Promise<StaffPageWork>;

type SelectMerchantReportSourceGrant = (
  lease: HarnessTurnLease,
  typeId: SystemCommerceEntityKind,
  allowedSensitivity: "internal" | "restricted",
  input: CommerceReadGrantScope,
) => CommerceReadGrantSelection;

type SelectInternalQuerySourceGrant = (
  lease: HarnessTurnLease,
  query: Result<CommerceGraphQuery, CommerceEntityPlaneError>,
  input: CommerceReadGrantScope,
) => CommerceReadGrantSelection;

type CommerceGraphQueryParse = Result<
  CommerceGraphQuery,
  CommerceEntityPlaneError
>;

export type CommerceToolReads = Readonly<{
  prepareCommerceRead: PrepareCommerceRead;
  prepareSharedCommerceObservation: (
    prepared: PreparedCommerceRead,
  ) => Promise<PreparedCommerceRead>;
  admitCommerceReadObservation: AdmitCommerceReadObservation;
  requestableReportRead: (typeId: unknown, error: unknown) => never;
  prepareStaffPageWork: PrepareStaffPageWork;
  selectMerchantReportSourceGrant: SelectMerchantReportSourceGrant;
  selectInternalQuerySourceGrant: SelectInternalQuerySourceGrant;
  supplierDirectoryQuery: (limit: number) => CommerceGraphQueryParse;
  readNamedCommerceQuery: ReadNamedCommerceQuery;
  parseCommerceGraphQuery: (value: unknown) => CommerceGraphQueryParse;
}>;

export const COPY_EXCLUDED_SHARED_TABLES = ["organisation_placement"] as const;

export const PROVISIONED_SHARED_TABLE = "organisation";

export const RECEIPT_TABLE = "control_mutation_receipt";
export const RECEIPT_OWNER_COLUMN = "organisation_scope";

export function sharedRowOwnerColumn(table: string): string {
  return table === RECEIPT_TABLE ? RECEIPT_OWNER_COLUMN : "organisation_id";
}

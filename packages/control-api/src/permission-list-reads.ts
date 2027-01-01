export const PERMISSION_LIST_READS = [
  "production_requests",
  "replenishment_queue",
  "supplier_directory",
] as const;
export type PermissionListRead = (typeof PERMISSION_LIST_READS)[number];

import type { ContractCommercePart } from "../commerce-parts.ts";

export type CommerceReadGrantScope = ContractCommercePart<
  "readGrantScope",
  | { kind: "entity_type"; entityTypeId: unknown }
  | { kind: "commerce_list"; listId: unknown }
  | { kind: "saved_selector"; selector: unknown }
>;

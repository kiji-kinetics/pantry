export {
  encodeCapabilityKey,
  encodeProviderCapabilityKey,
  parseCapabilityKey,
} from "./capability-key";
export {
  compileEffectiveGrantSet,
  selectActiveGrants,
  type EffectiveGrantSet,
  type ImmutableCapabilityDefinition,
} from "./compiler";
export type { AccessGrant } from "./types";
export { encodeContextVisibility } from "./visibility";
export {
  authorityPartitionKey,
  authorizeCapabilityUse,
  parseStoredAuthorityPartition,
} from "./turn-authority";

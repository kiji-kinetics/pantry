export {
  encodeCapabilityKey,
  encodeProviderCapabilityKey,
  parseCapabilityKey,
} from "./capability-key";
export {
  selectActiveGrants,
  type EffectiveGrantSet,
  type ImmutableCapabilityDefinition,
} from "./compiler";
export type { AccessGrant } from "./types";
export { encodeContextVisibility } from "./visibility";
export {
  authorizeCapabilityUse,
  parseStoredAuthorityPartition,
} from "./turn-authority";

import type { CommerceSensitivity } from "@kiji-kinetics/commerce-contracts";
import { exhaustiveList } from "@kiji-kinetics/std";

export const COMMERCE_SENSITIVITIES = exhaustiveList<CommerceSensitivity>()([
  "public",
  "internal",
  "confidential",
  "restricted",
]);

export function isCommerceSensitivity(
  value: unknown,
): value is CommerceSensitivity {
  return COMMERCE_SENSITIVITIES.some((sensitivity) => sensitivity === value);
}

export function sensitivityAtMost(
  value: CommerceSensitivity,
  ceiling: CommerceSensitivity,
): boolean {
  return (
    COMMERCE_SENSITIVITIES.indexOf(value) <=
    COMMERCE_SENSITIVITIES.indexOf(ceiling)
  );
}

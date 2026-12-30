import { Type, type Static } from "typebox";

export const commerceSystemKindSchema = Type.Union([
  Type.Literal("builtin_commerce"),
]);
export type CommerceSystemKind = Static<typeof commerceSystemKindSchema>;

const COMMERCE_SYSTEM_SOURCES = {
  builtin_commerce: "commerce",
} as const satisfies Record<CommerceSystemKind, string>;

export type CommerceSystemSource =
  (typeof COMMERCE_SYSTEM_SOURCES)[CommerceSystemKind];

const COMMERCE_SYSTEM_KINDS = Object.keys(
  COMMERCE_SYSTEM_SOURCES,
) as readonly CommerceSystemKind[];

export function isCommerceSystemKind(
  value: unknown,
): value is CommerceSystemKind {
  return COMMERCE_SYSTEM_KINDS.some((kind) => kind === value);
}

export type AccessControlAvailability =
  "available" | "needs_attention" | "unavailable";

export type AccessControlBoundedPage<T> = Readonly<{
  items: readonly T[];
  nextCursor: string | null;
}>;

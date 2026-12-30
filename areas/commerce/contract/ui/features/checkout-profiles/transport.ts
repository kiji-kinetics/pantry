export type CheckoutProfileMutationTransport = (
  path: string,
  method: "POST" | "PUT",
  body: unknown,
  intent: string,
) => Promise<unknown>;

/** The changes of a checkout profile: each one is an operation (FND-12). */
export type CheckoutProfileOperation =
  | "checkout_profile.create"
  | "checkout_profile.edit"
  | "checkout_profile.publish"
  | "checkout_profile.activate"
  | "checkout_profile.retire";

/**
 * Sends one operation and gives its outcome. The Portal sends it with
 * `requestOperation`; a preview answers it from its own store.
 */
export type CheckoutProfileMutationTransport = (
  organisationId: string,
  operation: CheckoutProfileOperation,
  input: unknown,
  idempotencyKey: string,
) => Promise<Readonly<Record<string, unknown>>>;

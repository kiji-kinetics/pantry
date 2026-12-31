export type CheckoutProfileOperation =
  | "checkout_profile.create"
  | "checkout_profile.edit"
  | "checkout_profile.publish"
  | "checkout_profile.activate"
  | "checkout_profile.retire";

export type CheckoutProfileMutationTransport = (
  organisationId: string,
  operation: CheckoutProfileOperation,
  input: unknown,
  idempotencyKey: string,
) => Promise<Readonly<Record<string, unknown>>>;

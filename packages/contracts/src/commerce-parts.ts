export interface ContractCommerceParts {}

export type ContractCommercePart<
  Name extends string,
  Opaque = unknown,
> = ContractCommerceParts extends { readonly [Key in Name]: infer Part }
  ? Part
  : Opaque;

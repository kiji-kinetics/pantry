export type Variant<
  U extends { readonly kind: unknown },
  K extends U["kind"],
> = Extract<U, { readonly kind: K }>;

export type VariantBy<U, F extends keyof U, V extends U[F]> = Extract<
  U,
  { readonly [P in F]: V }
>;

export type UnionKeys<U> = U extends object ? keyof U : never;

export type StrictUnion<U> = StrictUnionMember<U, U>;

type StrictUnionMember<TMember, TUnion> = TMember extends TUnion
  ? TMember extends object
    ? TMember &
        Partial<Record<Exclude<UnionKeys<TUnion>, keyof TMember>, never>>
    : TMember
  : never;

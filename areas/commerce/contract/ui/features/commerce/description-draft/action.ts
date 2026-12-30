import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

type ProductDescriptionAction = Readonly<{
  kind: "update_product_description";
  productId: string;
  productRevision: number;
  description: string;
}>;

export type ProductDescriptionActionTransport = Readonly<{
  proposeAction: (
    organisationId: string,
    action: ProductDescriptionAction,
    intent: string,
  ) => Promise<CommerceActionRecord>;
}>;

// The commerce graph reader of an Organisation: it reads the built-in
// commerce engine.
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { CommerceEngineGraphSource } from "@kiji-kinetics/area-commerce-contract/server/graph-reads";
import { CommerceGraphReader } from "./graph-reader";

export function createCommerceGraphReader(
  input: Readonly<{
    organisationId: OrganisationId;
    merchantId: string;
    commerce: CommerceEngineGraphSource;
  }>,
): CommerceGraphReader {
  return new CommerceGraphReader({
    organisationId: String(input.organisationId),
    merchantId: input.merchantId,
    commerce: input.commerce,
  });
}

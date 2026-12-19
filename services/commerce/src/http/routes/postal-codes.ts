import {
  japanPostalCode,
  postalCodeAsset,
  readPostalCode,
  type PostalCodeFile,
  type PostalCodeReader,
} from "@kiji-kinetics/checkout/postal-codes";
import type { CommercePostalCodeV1 } from "@kiji-kinetics/commerce-client";

import { jsonResponse } from "../responses.ts";

/** The postal code files in the assets of the Worker. */
export function assetPostalCodes(
  assets: Readonly<{ fetch(request: Request): Promise<Response> }> | undefined,
): PostalCodeReader | undefined {
  if (assets === undefined) return undefined;
  return async (prefix) => {
    const response = await assets.fetch(
      new Request(`https://assets.internal${postalCodeAsset(prefix)}`),
    );
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`The postal codes answered ${response.status}`);
    return (await response.json()) as PostalCodeFile;
  };
}

/** The places of a postal code of Japan: public data, so no session. */
export async function postalCodeRoute(
  postalCodes: PostalCodeReader | undefined,
  route: Readonly<{ postalCode: string }>,
): Promise<Response> {
  const postalCode = japanPostalCode(route.postalCode);
  if (postalCode === undefined)
    return jsonResponse(400, { message: "postalCode must have seven digits" });
  if (postalCodes === undefined)
    return jsonResponse(503, { message: "Postal codes are unavailable" });
  const body: CommercePostalCodeV1 = {
    schemaVersion: "commerce.postal-code.v1",
    countryCode: "JP",
    postalCode,
    places: (await readPostalCode(postalCodes, postalCode)).map((place) => ({
      ...place,
      towns: [...place.towns],
    })),
  };
  const response = jsonResponse(200, body);
  response.headers.set("cache-control", "public, max-age=86400");
  return response;
}

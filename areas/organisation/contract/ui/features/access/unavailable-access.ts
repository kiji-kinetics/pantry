import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { ACCESS_TRANSPORT_MESSAGES } from "./api";

/** A page with no Access backend (a preview, or the public workflow demo):
 * a permission prompt opens in explain mode. */
export const UNAVAILABLE_ACCESS: Pick<AccessRouteTransport, "read" | "mutate"> =
  {
    read: unavailable,
    mutate: unavailable,
  };

function unavailable(): Promise<{
  readonly ok: false;
  readonly error: { readonly kind: "network"; readonly message: string };
}> {
  return Promise.resolve({
    ok: false,
    error: {
      kind: "network",
      message: ACCESS_TRANSPORT_MESSAGES.en.preview,
    },
  });
}

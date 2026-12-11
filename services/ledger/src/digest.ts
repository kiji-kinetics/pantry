// The digest of a request (Plan 110): the SHA-256 over the canonical JSON of
// the parsed body, so the order of its keys does not matter. The SHA-256 of a
// file and of the export use the same shared helpers.
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";

/** The digest of a request body: equal for a repeat of the same request. */
export function requestDigest(body: unknown): Promise<string> {
  return sha256Hex(canonicalJson(body));
}

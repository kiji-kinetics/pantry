import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";

export function requestDigest(body: unknown): Promise<string> {
  return sha256Hex(canonicalJson(body));
}

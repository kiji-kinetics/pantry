// The postal codes of Japan from the repository, as the Worker reads them from
// its assets.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type {
  PostalCodeFile,
  PostalCodeReader,
} from "@kiji-kinetics/checkout/postal-codes";

let prefixes: Readonly<Record<string, PostalCodeFile>> | undefined;

export const postalCodesFromDisk: PostalCodeReader = async (prefix) => {
  prefixes ??= (
    JSON.parse(
      gunzipSync(
        readFileSync(
          new URL(
            "../../../packages/checkout/data/japan-postal-codes.json.gz",
            import.meta.url,
          ),
        ),
      ).toString("utf8"),
    ) as Readonly<{ prefixes: Readonly<Record<string, PostalCodeFile>> }>
  ).prefixes;
  return prefixes[prefix] ?? null;
};

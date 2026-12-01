import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { CHECKOUT_ORIGIN } from "../checkout-desk.ts";

/** Where the journeys build the Kiji storefront (git-ignored). */
export const STOREFRONT_DIST = fileURLToPath(
  new URL("../../output/storefront/", import.meta.url),
);

/** The journeys run the files that a release and a publish ship. */
export default function build(): void {
  const run = (...command: string[]) =>
    execFileSync("pnpm", ["--filter", ...command], {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        VITE_CHECKOUT_ORIGIN: CHECKOUT_ORIGIN,
      },
    });
  run("@kiji-kinetics/checkout", "build");
  run(
    "@kiji-kinetics/storefront",
    "exec",
    "vite",
    "build",
    "--outDir",
    STOREFRONT_DIST,
    "--emptyOutDir",
  );
}

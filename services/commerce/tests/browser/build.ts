import { execFileSync } from "node:child_process";

/** The journeys run the files that a release and a publish ship. */
export default function build(): void {
  execFileSync("pnpm", ["--filter", "@purin-labs/checkout", "build"], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

import { commerceFixtureWorkerArtifact } from "./commerce-fixture-worker";

export default function setup(): void {
  process.env.COMMERCE_FIXTURE_WORKER_ARTIFACT =
    commerceFixtureWorkerArtifact();
}

import { fileURLToPath } from "node:url";

import { simulationSuite } from "@kiji-kinetics/std/simulation/suite";

import regressions from "./simulation/regressions.json" with { type: "json" };
import { openOrdersSimulation } from "./simulation/run.ts";

simulationSuite({
  open: openOrdersSimulation,
  script: [fileURLToPath(new URL("../scripts/simulate.ts", import.meta.url))],
  regressions,
  rules: "every order, payment and stock rule",
  seeds: 30,
  reaches: [
    "order cancelled",
    "order fulfilled",
    "payment partially_refunded",
    "payment refunded",
    "refund succeeded",
    "unplaced capture_unplaced",
  ],
});

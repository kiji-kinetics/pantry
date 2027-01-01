import { simulationSuite } from "@kiji-kinetics/std/simulation/suite";

import regressions from "./simulation/payouts/regressions.json";
import { openSimulation } from "./simulation/payouts/run";
import { simulationScript } from "./simulation/support";

simulationSuite({
  open: openSimulation,
  script: simulationScript("payouts"),
  regressions,
  rules: "every rule of the supplier payouts",
  seeds: 80,
  reaches: [
    "payable paid",
    "payout cancelled",
    "payout failed",
    "payout returned",
    "payout reversed",
    "payout settled",
    "report conflict",
  ],
});

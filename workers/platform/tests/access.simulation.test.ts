import { simulationSuite } from "@kiji-kinetics/std/simulation/suite";

import regressions from "./simulation/access/regressions.json";
import { openSimulation } from "./simulation/access/run";
import { simulationScript } from "./simulation/support";

simulationSuite({
  open: openSimulation,
  script: simulationScript("access"),
  regressions,
  rules: "every rule of the access rights",
  seeds: 60,
  reaches: [
    "access changed",
    "defaults applied",
    "console mode",
    "console revocation",
    "publication overtaken",
    "member removed",
    "member joined again",
    "right used",
    "use refused",
    "forgery refused",
    "source labelled",
    "policy from default_deny",
  ],
});

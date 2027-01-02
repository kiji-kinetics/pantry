import { simulationSuite } from "@kiji-kinetics/std/simulation/suite";

import regressions from "./simulation/budgets/regressions.json";
import { openSimulation } from "./simulation/budgets/run";
import { simulationScript } from "./simulation/support";

simulationSuite({
  open: openSimulation,
  script: simulationScript("budgets"),
  regressions,
  rules: "every rule of the AI budgets",
  seeds: 60,
  reaches: [
    "code_execution_call completed",
    "code_execution_nested_allocation settled",
    "code_execution_reservation expired",
    "code_execution_reservation reconciled",
    "code_mode_platform_reservation reconciled",
    "code_mode_platform_workspace_allocation settled",
    "refused budget_deadline_not_elapsed",
    "refused budget_exhausted",
    "refused budget_operation_conflict",
    "refused budget_persisted_state_invalid",
    "refused budget_reservation_indeterminate",
    "refused budget_reservation_lease_conflict",
    "refused budget_tool_calls_spent",
    "refused code_mode_capability_concurrency_exceeded",
    "refused code_mode_organisation_concurrency_exceeded",
    "refused code_mode_organisation_daily_budget_exceeded",
    "refused code_mode_organisation_monthly_budget_exceeded",
    "refused code_mode_platform_burn_rate_exceeded",
    "refused code_mode_platform_daily_budget_exceeded",
    "refused code_mode_platform_disabled",
    "refused code_mode_platform_monthly_budget_exceeded",
    "refused code_mode_workspace_allocation_limit_exceeded",
    "refused organisation_not_active",
    "refused paid_use_unfunded",
    "refused rate_limited",
    "refused typesafe_receipt_corrupt",
    "session_budget_event RunBudgetReconciled",
    "session_budget_event SessionBudgetExhausted",
    "typesafe_evaluation evaluated",
    "typesafe_evaluation stale",
  ],
});

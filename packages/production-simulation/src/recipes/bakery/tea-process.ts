import type { ResourceHistoryView } from "../../resource-history-view.ts";
import type {
  CompiledScenario,
  CarrierStep,
  MaterialInput,
  MaterialOutput,
  TaskDefinition,
} from "../../scenario.ts";
import {
  acquire,
  attendedExecutor,
  buildTask,
  carrierHolder,
  claim,
  count,
  declaredExecutor,
  exitOutput,
  input,
  lotOutput,
  mass,
  move,
  pool,
  release,
  seconds,
  taskKey,
} from "./scenario-builder.ts";

export {
  acquire,
  claim,
  count,
  input,
  mass,
  move,
  pool,
  release,
  seconds,
  taskKey,
};

export function lot(
  key: string,
  role: string,
  amount: number,
  disposition: "released" | "held",
): MaterialOutput {
  return lotOutput(key, key, amount, carrierHolder(role), disposition);
}

export function loss(product: string, amount: number): MaterialOutput {
  return exitOutput(product, amount);
}

export function task(
  key: string,
  previous: readonly string[],
  duration: number,
  work: "attended" | "declared",
  resources: readonly string[],
  inputs: readonly MaterialInput[],
  outputs: readonly MaterialOutput[],
  carriers: readonly CarrierStep[],
): TaskDefinition {
  return buildTask({
    key,
    previous,
    executor:
      work === "declared"
        ? declaredExecutor(seconds(duration))
        : attendedExecutor(seconds(duration), "tea-worker", "tea-station"),
    resources,
    inputs,
    outputs,
    carriers,
  });
}

type TeaStrainTiming =
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{
      kind: "on-time";
      dueAt: number;
      startedAt: number;
      lateSeconds: 0;
    }>
  | Readonly<{
      kind: "late";
      dueAt: number;
      startedAt: number;
      lateSeconds: number;
    }>;

/** Review evidence only. The engine's held-lot inspection controls all release. */
export function teaStrainTiming(
  scenario: CompiledScenario,
  history: ResourceHistoryView,
  inspection: string,
): TeaStrainTiming {
  const suffix = "/inspect-strained-tea";
  if (
    (scenario.id !== "ginger-black-tea" &&
      scenario.id !== "ginger-milk-tea" &&
      scenario.id !== "mixed-tea" &&
      scenario.id !== "bakery-shift") ||
    history.kind !== "available" ||
    !inspection.endsWith(suffix)
  )
    return { kind: "unavailable" };
  const instance = inspection.slice(0, -suffix.length);
  const arrivalId = instance.slice(0, instance.lastIndexOf("#"));
  let workflowId: string | null = null;
  for (const arrival of scenario.arrivals)
    if (arrival.id === arrivalId) workflowId = arrival.workflow;
  const milk = workflowId === "ginger-milk-tea-batch";
  if (!milk && workflowId !== "ginger-tea-batch")
    return { kind: "unavailable" };
  const extractionKey = milk ? "simmer-tea" : "steep";
  const addKey = milk ? "add-tea" : "add-tea-and-cover";
  const strainKey = milk ? "strain-into-pan-b" : "strain-and-sweeten";
  let duration: number | null = null;
  for (const workflow of scenario.workflows)
    if (workflow.id === workflowId)
      for (const step of workflow.tasks)
        if (step.key === extractionKey && step.executor.kind === "declared")
          duration = step.executor.duration;
  let addedAt: number | null = null;
  let startedAt: number | null = null;
  for (const resource of history.resources) {
    // Any worker may add or strain: a tea worker, the shift's barista or baker.
    if (
      !resource.resource.startsWith("tea-worker") &&
      resource.resource !== "barista" &&
      resource.resource !== "baker"
    )
      continue;
    for (const span of resource.intervals) {
      if (span.kind !== "handling") continue;
      if (span.task === `${instance}/${addKey}` && !span.ongoing)
        addedAt = span.end;
      if (span.task === `${instance}/${strainKey}`) startedAt = span.start;
    }
  }
  if (duration === null || addedAt === null || startedAt === null)
    return { kind: "unavailable" };
  const dueAt = addedAt + duration;
  if (startedAt <= dueAt)
    return { kind: "on-time", dueAt, startedAt, lateSeconds: 0 };
  return {
    kind: "late",
    dueAt,
    startedAt,
    lateSeconds: (startedAt - dueAt) / 1_000_000,
  };
}

import { compareCodePoints } from "@kiji-kinetics/std";

type CompletedTaskTimes = Readonly<{
  taskId: string;
  startedAtUs: number;
  completedAtUs: number;
}>;

export function compareCompletedTasks(
  a: CompletedTaskTimes,
  b: CompletedTaskTimes,
): number {
  return (
    a.startedAtUs - b.startedAtUs ||
    a.completedAtUs - b.completedAtUs ||
    compareCodePoints(a.taskId, b.taskId)
  );
}

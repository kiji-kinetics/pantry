import type { PendingOperation } from "@kiji-kinetics/control-api";
import { parsePendingOperation } from "@kiji-kinetics/control-api/portal/operation-decisions";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isRecord } from "@kiji-kinetics/std";

export { answerOperationCard } from "@kiji-kinetics/control/portal/operation-client";

/** The operations that wait for this person, from the one read (FND-06). */
export async function readWaitingOperations(
  organisationId: string,
  signal: AbortSignal,
): Promise<readonly PendingOperation[]> {
  const raw = await controlRead(
    controlPath(organisationId, "decisions"),
    signal,
  );
  if (!isRecord(raw) || !Array.isArray(raw.decisions))
    throw new Error("The server returned an invalid list of decisions.");
  return raw.decisions
    .filter((entry: unknown) => isRecord(entry) && entry.kind === "operation")
    .map(parsePendingOperation);
}

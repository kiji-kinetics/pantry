import type { PendingOperation } from "@kiji-kinetics/control-api";
import { parsePendingOperation } from "@kiji-kinetics/control-api/portal/operation-decisions";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

export {
  answerOperationCard,
  undoOperationCard,
} from "@kiji-kinetics/control/portal/operation-client";

export type WaitingCards = Readonly<{
  operations: readonly PendingOperation[];
  elsewhere: number;
}>;

export async function readWaitingOperations(
  organisationId: string,
  signal: AbortSignal,
): Promise<WaitingCards> {
  const raw = await controlRead(
    controlPath(organisationId, "decisions"),
    signal,
  );
  if (!isRecord(raw) || !Array.isArray(raw.decisions))
    throw new Error("The server returned an invalid list of decisions.");
  return {
    operations: raw.decisions
      .filter((entry: unknown) => isRecord(entry) && entry.kind === "operation")
      .map(parsePendingOperation),
    elsewhere: isNonNegativeInteger(raw.elsewhere) ? raw.elsewhere : 0,
  };
}

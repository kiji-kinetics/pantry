import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  runRead,
  type Read,
  type ReadAnswer,
} from "@kiji-kinetics/operations/read";
import type { ReadRegistry } from "@kiji-kinetics/operations/read-registry";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { assertNever } from "@kiji-kinetics/std";
import { enterMemberRecord, requireLiveMember } from "./member-record-read";

/**
 * The gate of the reads for a turn of an agent (FND-12): it resolves the
 * person who asked, gives the information flow of the turn to the gate, and
 * says a refusal in words for the agent. A run with no person reads nothing:
 * each read is what the pages of one person show.
 */
export async function readForEmbeddedHarness(
  registry: ReadRegistry<Env>,
  context: SessionToolContext,
  readId: string,
  input: unknown,
): Promise<unknown> {
  const read = registry.find(readId);
  if (read === null) throw new Error(`No read ${readId}`);
  const member = await requireLiveMember(
    context,
    undefined,
    () =>
      new ToolRequestError(
        "The person who asked is not a member of this Organisation now. Nothing was read. Tell the person.",
      ),
  );
  const answer = await runRead(read, input, {
    context: {
      env: context.env,
      scope: context.execution.scope,
      member,
      accountAuthority: acceptedExecutionAuthority(
        context.lease.session.sessionId,
        context.lease.turn.turnId,
      ),
      now: Date.now(),
    },
    flow: {
      admit: ({ readers, lowestRole, subject }, how) =>
        enterMemberRecord(
          context,
          readers === "asker"
            ? { kind: "asker_private" }
            : { kind: "page_record", lowestRole },
          subject.id === null ? subject.type : `${subject.type}:${subject.id}`,
          how,
        ),
    },
  });
  return readValue(read, answer);
}

function readValue(read: Read<Env>, answer: ReadAnswer): unknown {
  switch (answer.kind) {
    case "found":
      return answer.view;
    case "invalid":
      throw new ToolRequestError(
        `${answer.detail}. Nothing was read. Correct the input and call the tool again.`,
      );
    case "forbidden":
      throw new ToolRequestError(
        answer.because === "role"
          ? `The page of this read needs the ${read.role} role or higher, and the person who asked does not have it now. Nothing was read. Tell the person. Do not ask for a permission or retry.`
          : "The readers of this chat may not see this content. Nothing was read. Tell the person to ask in a private chat.",
      );
    case "closed":
      throw new ToolRequestError(
        `The person who asked does not hold the permission ${answer.capability}, so the page does not show this either. Nothing was read. Tell the person that an administrator gives it on the Access page.`,
      );
    case "missing":
      throw new ToolRequestError(
        "No such record is there for the person who asked. Nothing was read. Do not guess. Read the list first if you need an id.",
      );
    case "unavailable":
      throw new ToolRequestError(
        "The store of this read did not answer. Nothing was read. Try one more time, and then tell the person that Kiji Pantry could not read it.",
      );
    default:
      return assertNever(answer);
  }
}

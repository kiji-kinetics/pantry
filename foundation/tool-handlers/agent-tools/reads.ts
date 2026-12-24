import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PageReadRequest } from "@kiji-kinetics/agent-tools/reads/page-read";
import { pageAnswers } from "@kiji-kinetics/agent-tools/reads/page-answers";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  runRead,
  type Read,
  type ReadAnswer,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import type { ReadRegistry } from "@kiji-kinetics/operations/read-registry";
import type { PageContents } from "@kiji-kinetics/operations/page-content";
import { readRefusal } from "@kiji-kinetics/operations/read-refusal";
import { PORTAL_PAGE_LABELS } from "@kiji-kinetics/control-api";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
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
  const answer = await (await memberGate(context))(read, input);
  return readValue(read, answer);
}

/**
 * What a page shows, for an agent: the reads of the page at one place, each
 * through the gate. A read that the person may not see says so in words, and
 * the other reads still answer.
 */
export async function readPageForEmbeddedHarness(
  {
    pages,
    permissionOf,
  }: Readonly<{
    pages: PageContents<Env>;
    /** The capability that a tool needs, or null. */
    permissionOf: (tool: string) => string | null;
  }>,
  context: SessionToolContext,
  { page, ...place }: PageReadRequest,
): Promise<unknown> {
  const content = pages[page];
  const gate = await memberGate(context);
  const { answers, more } = await pageAnswers(
    content,
    page,
    place,
    async (read, input) => {
      try {
        return { view: readValue(read, await gate(read, input)) };
      } catch (error) {
        if (!(error instanceof ToolRequestError)) throw error;
        return { notRead: error.message };
      }
    },
  );
  return {
    page,
    title: PORTAL_PAGE_LABELS[page],
    ...place,
    answers,
    tools: [
      ...more,
      ...content.tools.map(({ tool, shows }) => ({
        tool,
        shows,
        permission: permissionOf(tool),
      })),
    ],
  };
}

/** The gate for the person who asked in this turn. */
async function memberGate(
  context: SessionToolContext,
): Promise<(read: Read<Env>, input: unknown) => Promise<ReadAnswer>> {
  const member = await requireLiveMember(
    context,
    undefined,
    () =>
      new ToolRequestError(
        "The person who asked is not a member of this Organisation now. Nothing was read. Tell the person.",
      ),
  );
  return (read, input) =>
    runRead(read, input, {
      context: memberReadContext(context, member),
      flow: {
        admit: ({ readers, subject }, how) =>
          enterMemberRecord(
            context,
            readers === "asker"
              ? { kind: "asker_private" }
              : { kind: "page_record", lowestRole: readers },
            subject.id === null
              ? subject.type
              : `${subject.type}:${subject.id}`,
            how,
          ),
      },
    });
}

/** The member who asked, as a read of an area needs that member. */
export function memberReadContext(
  { env, execution, lease }: SessionToolContext,
  member: ReadContext<Env>["member"],
): ReadContext<Env> {
  return {
    env,
    scope: execution.scope,
    member,
    accountAuthority: acceptedExecutionAuthority(
      lease.session.sessionId,
      lease.turn.turnId,
    ),
    now: Date.now(),
  };
}

function readValue(read: Read<Env>, answer: ReadAnswer): unknown {
  if (answer.kind === "found") return answer.view;
  throw new ToolRequestError(
    readRefusal(
      read,
      answer,
      "The readers of this chat may not see this content. Nothing was read. Tell the person to ask in a private chat.",
    ),
  );
}

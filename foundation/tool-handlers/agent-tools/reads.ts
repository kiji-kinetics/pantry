import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PageReadRequest } from "@kiji-kinetics/agent-tools/reads/page-read";
import { readToolName } from "@kiji-kinetics/agent-tools/reads/reads";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  runRead,
  type Read,
  type ReadAnswer,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import type { ReadRegistry } from "@kiji-kinetics/operations/read-registry";
import {
  readsAt,
  type PageContents,
} from "@kiji-kinetics/operations/page-content";
import { PORTAL_PAGE_LABELS } from "@kiji-kinetics/control-api";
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
  const answers: unknown[] = [];
  const answered = new Set<string>();
  // One read can stand for two tabs, so each name comes once.
  const more = new Map<string, { tool: string; shows: string }>();
  // One after the other: each record moves the label of the turn.
  for (const { read, input } of readsAt(content, page, place, Date.now())) {
    const tool = readToolName(read.id);
    if (input === null) {
      more.set(tool, { tool, shows: read.title.en });
      continue;
    }
    answered.add(tool);
    try {
      answers.push({
        tool,
        shows: read.title.en,
        view: readValue(read, await gate(read, input)),
      });
    } catch (error) {
      if (!(error instanceof ToolRequestError)) throw error;
      answers.push({ tool, shows: read.title.en, notRead: error.message });
    }
  }
  return {
    page,
    title: PORTAL_PAGE_LABELS[page],
    ...place,
    answers,
    tools: [
      ...[...more.values()].filter(({ tool }) => !answered.has(tool)),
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
        admit: ({ readers, lowestRole, subject }, how) =>
          enterMemberRecord(
            context,
            readers === "asker"
              ? { kind: "asker_private" }
              : { kind: "page_record", lowestRole },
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
  switch (answer.kind) {
    case "found":
      return answer.view;
    case "invalid":
      throw new ToolRequestError(
        `${answer.detail.replace(/\.$/u, "")}. Nothing was read. Correct the input and call the tool again.`,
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

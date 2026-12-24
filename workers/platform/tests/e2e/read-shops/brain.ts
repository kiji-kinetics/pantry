import { expect } from "vitest";
import {
  newConversationId,
  type EvalContent,
  type MemoryCommand,
  type MemoryContent,
} from "@kiji-kinetics/control-api";
import {
  command,
  createConversation,
  instruct,
  instructionEntry,
  receiptMemoryId,
  type Member,
  type MemoryFixture,
} from "../memory-support";

export const FIRST_CUTOFF =
  "Next-day orders for the primary supplier close at noon.";

export const NEW_CUTOFF =
  "Next-day orders for the primary supplier close at 2 pm.";

export const FLOUR =
  "The baker prefers stone-ground flour for the country loaf.";

async function taught(author: Member, body: MemoryCommand): Promise<string> {
  const { status, body: answer } = await command(author, body);
  expect(status, JSON.stringify(answer)).toBe(200);
  return receiptMemoryId(answer);
}

/**
 * The author teaches two facts from a private note, and Pantry opens a test
 * of an agent from the same note.
 */
export async function teachBrain(fixture: MemoryFixture): Promise<
  Readonly<{
    cutoffId: string;
    flourId: string;
    testId: string;
    test: EvalContent;
  }>
> {
  const { author, organisation, organisationId } = fixture;
  const noteId = newConversationId();
  await createConversation(author, noteId, fixture.route);
  await instruct(author, noteId, "reads_brain_note");
  const { evidence, inputLabel } = await instructionEntry(author, noteId);

  // The author teaches a cutoff and corrects it: the first version is in
  // use and the new one waits. The flour preference is still to review.
  const fact = (statement: string): MemoryContent => ({
    memoryKind: "fact",
    statement,
    applicability: { kind: "portal_chat" },
    validity: {
      timezone: "Asia/Tokyo",
      effectiveFrom: "2026-12-01",
      effectiveUntil: null,
      dependsOn: [evidence],
    },
    evidence: [evidence],
    sourceCaseId: evidence.caseId,
  });
  const propose = (
    commandId: string,
    memoryId: string | null,
    expectedRevision: number,
    content: MemoryContent,
  ): Promise<string> =>
    taught(author, {
      commandId,
      expectedRevision,
      kind: "propose",
      memoryId,
      submission: "own_input",
      content,
    });
  const cutoffId = await propose("teach_cutoff", null, 0, fact(FIRST_CUTOFF));
  await taught(author, {
    commandId: "accept_cutoff",
    expectedRevision: 1,
    kind: "accept",
    memoryId: cutoffId,
    revision: 1,
  });
  await propose("correct_cutoff", cutoffId, 1, fact(NEW_CUTOFF));
  const flourId = await propose("teach_flour", null, 0, {
    ...fact(FLOUR),
    memoryKind: "preference",
  });
  const test: EvalContent = {
    title: "Order change after the cutoff",
    subject: {
      kind: "mailbox_reply",
      integrationAccountId: "integration_account_reads_mailbox",
    },
    scenarios: [
      {
        scenarioId: "late_change",
        role: "target",
        title: "Ten more cases of butter, too late",
        sender: { verificationId: "verification_dairy", revision: 1 },
        message: {
          subject: "Change to tomorrow's order",
          body: "Please add ten cases of butter to tomorrow's delivery.",
          receivedAt: Date.UTC(2026, 11, 12, 6, 30),
          timezone: "Asia/Tokyo",
        },
        criteria: [
          {
            criterionId: "asks",
            kind: "outcome",
            expected: "approval_required",
          },
          { criterionId: "cutoff", kind: "reply_includes", text: "2 pm" },
        ],
      },
    ],
    evidence: [evidence],
    sourceCaseId: evidence.caseId,
  };
  const opened = await organisation.commandEval({
    organisationId,
    principal: {
      kind: "agent",
      caseId: evidence.caseId,
      assignmentId: "assignment_reads_brain",
      sessionId: "session_reads_brain",
    },
    body: { commandId: "open_test", content: test },
    flowLabel: inputLabel,
  });
  if (!opened.ok) throw new Error(JSON.stringify(opened.error));
  return { cutoffId, flourId, testId: opened.value.evalId, test };
}

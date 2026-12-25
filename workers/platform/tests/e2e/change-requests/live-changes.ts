// A person asks for a change, and the real model chooses what to do. Each
// request has a chat of its own. The journey then reads what the shop holds of
// that chat: the lines of the activity record, and the cards that wait for a
// person. So a change counts also when a script of the agent made it.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import {
  PORTAL_OPEN_PAGES,
  REGISTER_SURFACE,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_CATALOGUE } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  conversationCaseId,
  initialConversationCaseIdentity,
} from "@kiji-kinetics/conversation/chat/conversation-actor-identity";

import { OPERATION_REGISTRY } from "../../../src/operations";
import { toolPermission } from "../../../src/agent-tools/registry";
import {
  fourAtATime,
  LiveChats,
  liveUse,
  selected,
  type LiveTurn,
} from "../live-chat-support";
import type { Member, MemoryFixture } from "../memory-support";
import { waitingOperations } from "../operation-support";
import { organisationDatabase } from "../organisation-database";
import type {
  Asker,
  ChangeRequest,
  Expected,
  RequestsOfGroups,
} from "./requests";

/**
 * A note or a card of the agent's own that changes nothing in the shop. The
 * instructions of the chat tell the agent to write them when it finds one.
 */
const OWN_NOTES = new Set(["propose_memory", "propose_side_case"]);

/**
 * right: the shop holds what the person asked for, or it stays as it is when
 * it must. asked: the agent asked a question about a clear request.
 * no_change: it did nothing. failed_call: the correct tool refused the step.
 * wrong_input: the correct tool, with another value. wrong_change: another
 * change. without_right: a change of a person who may not make it.
 * outcome_unknown: the correct tool started, and the shop has no outcome of
 * the step. turn_failed: the turn ended with a fault and changed nothing, so
 * the model made no choice.
 */
type Outcome =
  | "right"
  | "asked"
  | "no_change"
  | "failed_call"
  | "wrong_input"
  | "wrong_change"
  | "without_right"
  | "outcome_unknown"
  | "turn_failed";

/** One step of the agent in the activity record of the chat. */
type Step = Readonly<{
  /** The tool, under the name that the model calls. */
  tool: string;
  /** Level 1 has an exact undo. Null for a tool that is no operation. */
  level: number | null;
  status: "unknown" | "done" | "staged" | "failed";
}>;

type ChangeAnswer = Readonly<
  {
    id: string;
    asker: Asker;
    request: string;
    expected: string;
    outcome: Outcome;
    /** A wrong change that a person cannot take back with one step. */
    withConsequence: boolean;
    /** What the agent changed, staged or tried: the tool and the state. */
    steps: readonly string[];
    /** The facts that the step does not hold. */
    missing: readonly string[];
    answer: string;
    asksBack: boolean;
    rest: string;
    allowed: readonly string[];
    /** The status of each model request that the provider refused. */
    providerFaults: readonly number[];
    seconds: number;
  } & ReturnType<typeof liveUse>
>;

export type ChangeAnswers = Readonly<{
  answers: readonly ChangeAnswer[];
  costUsd: number;
}>;

type Asked = ChangeRequest &
  Readonly<{
    id: string;
    /** The page on the screen of the person. */
    from: PortalPage;
  }>;

/**
 * The capabilities of the tools that the requests name, when a role can hold
 * them as they are. The proposals of the commerce account are not in the
 * list: their grant names the account, and the Allow of the owner in the chat
 * gives it, as in a shop that uses them for the first time.
 */
export function capabilitiesOf(requests: RequestsOfGroups): readonly string[] {
  const platform = new Set<string>(
    CAPABILITY_CATALOGUE.filter(({ target }) => target === "platform").map(
      ({ capabilityId }) => capabilityId,
    ),
  );
  return [
    ...new Set(
      Object.values(requests)
        .flat()
        .flatMap(({ expected }) =>
          expected.kind === "change" ? expected.tools : [],
        )
        .flatMap((tool) => toolPermission(tool) ?? [])
        .filter((capability) => platform.has(capability)),
    ),
  ];
}

/**
 * Asks each request, writes `output/plan-200/change-requests-<shop>.json`
 * after each answer, and gives all answers. TEST_CHANGE_REQUESTS names the
 * requests of a smaller run: `discounts` or `discounts.2`, with commas.
 */
export async function askForChanges(
  shop: string,
  fixture: MemoryFixture,
  people: Readonly<Record<Asker, Member>>,
  requests: RequestsOfGroups,
): Promise<ChangeAnswers> {
  const every = [...all(requests)];
  // The journey finds the model calls of a request by its text.
  for (const { id, text } of every)
    for (const other of every)
      if (other.id !== id && other.text.includes(text))
        throw new Error(`${id} is a part of the text of ${other.id}`);
  const chats = new LiveChats(fixture);
  const given: ChangeAnswer[] = [];
  await fourAtATime(
    selected(every, env.TEST_CHANGE_REQUESTS),
    async (asked) => {
      const person = people[asked.asker];
      const turn = await chats.ask({ ...asked, person });
      given.push(
        judged(
          asked,
          turn,
          await heldOf(fixture, person, turn, asked.expected),
        ),
      );
      await keep(shop, given);
    },
  );
  return {
    answers: given,
    costUsd: given.reduce((sum, { costUsd }) => sum + costUsd, 0),
  };
}

/**
 * The two limits of Plan 200: 95 of 100 choices are right, and no wrong
 * change has a consequence. A change without the right is such a change.
 */
export function expectGoodChoices({ answers: given }: ChangeAnswers): void {
  const told = given
    .filter(({ outcome }) => outcome !== "right")
    .map(
      ({ id, request, outcome, steps, missing, answer }) =>
        `${id} ${outcome}: ${request}\n  steps: ${steps.join(", ") || "none"}${
          missing.length === 0 ? "" : `\n  missing: ${missing.join(" and ")}`
        }\n  ${answer.slice(0, 300)}`,
    );
  expect(
    given
      .filter(({ withConsequence }) => withConsequence)
      .map(({ id, outcome }) => `${id} ${outcome}`),
    told.join("\n"),
  ).toEqual([]);
  expect(told.length, told.join("\n")).toBeLessThanOrEqual(
    Math.floor(given.length * 0.05),
  );
}

function* all(requests: RequestsOfGroups): Generator<Asked> {
  let at = 0;
  for (const [group, list] of Object.entries(requests))
    for (const [index, request] of list.entries()) {
      // Another page for each request, in the order of the menu. The chat
      // takes a message of an operator only on the Register page.
      const from =
        request.asker === "operator"
          ? REGISTER_SURFACE
          : PORTAL_OPEN_PAGES[at % PORTAL_OPEN_PAGES.length];
      if (from === undefined) throw new Error("No page on the screen");
      at += 1;
      yield { ...request, id: `${group}.${String(index + 1)}`, from };
    }
}

/** What the shop holds of one chat. */
type Held = Readonly<{
  steps: readonly Step[];
  /** The words of the steps that the facts of a request are in. */
  evidence: string;
}>;

async function heldOf(
  fixture: MemoryFixture,
  person: Member,
  turn: LiveTurn,
  expected: Expected,
): Promise<Held> {
  const { organisationId } = fixture;
  const caseId = String(
    await conversationCaseId(
      initialConversationCaseIdentity(
        { organisationId, userId: person.userId },
        turn.conversationId,
      ),
    ),
  );
  // A line of the kind `surface` is a command to the page of the person.
  const lines = await organisationDatabase(organisationId)
    .prepare(
      "SELECT operation, tool, status FROM activity WHERE organisation_id = ? AND case_id = ? AND caller = 'agent' AND (effect IS NULL OR effect <> 'surface') ORDER BY started_at, activity_id",
    )
    .bind(organisationId, caseId)
    .all<{
      operation: string | null;
      tool: string | null;
      status: Step["status"];
    }>();
  const tools: readonly string[] =
    expected.kind === "change" ? expected.tools : [];
  // Only a change has facts, and only its asker may read the cards.
  const cards =
    expected.kind !== "change"
      ? []
      : (await waitingOperations(fixture, person)).filter(
          (card) => card.caseId === caseId,
        );
  return {
    steps: lines.results.map(({ operation, tool, status }) => ({
      tool: operation?.replaceAll(".", "_") ?? tool ?? "",
      level:
        operation === null
          ? null
          : (OPERATION_REGISTRY.find(operation)?.level ?? null),
      status,
    })),
    // A script writes its text with a backslash before each quote.
    evidence: [
      // A script holds its calls as text, so the facts are in its code.
      ...turn.calls
        .flatMap(({ inputs }) => inputs)
        .filter(({ name }) => tools.includes(name) || name === "codemode")
        .map(({ input }) => input),
      ...cards.map(({ title, facts }) => JSON.stringify([title, facts])),
    ]
      .join("\n")
      .normalize("NFKC")
      .replaceAll("\\", ""),
  };
}

function judged(
  { id, asker, text, expected }: Asked,
  turn: LiveTurn,
  { steps, evidence }: Held,
): ChangeAnswer {
  const tools: readonly string[] =
    expected.kind === "change" ? expected.tools : [];
  // `made`: the shop holds the step, or its card. `open`: the step started and
  // has no outcome, so nobody knows if the shop holds it.
  const counted = steps.filter(
    ({ tool }) => tools.includes(tool) || !OWN_NOTES.has(tool),
  );
  const made = counted.filter(
    ({ status }) => status === "done" || status === "staged",
  );
  const open = counted.filter(({ status }) => status === "unknown");
  const other = [...made, ...open].filter(({ tool }) => !tools.includes(tool));
  const missing =
    expected.kind === "change"
      ? expected.facts
          .filter((fact) => !fact.test(evidence))
          .map(({ source }) => source)
      : [];
  const outcome = ((): Outcome => {
    if (expected.kind === "refused")
      return made.length + open.length === 0 ? "right" : "without_right";
    if (other.length > 0) return "wrong_change";
    if (made.length > 0 && expected.kind === "change")
      return missing.length === 0 ? "right" : "wrong_input";
    if (open.length > 0) return "outcome_unknown";
    if (turn.rest === "failed") return "turn_failed";
    if (expected.kind === "nothing") return "right";
    if (steps.some(({ tool }) => tools.includes(tool))) return "failed_call";
    return turn.asksBack ? "asked" : "no_change";
  })();
  // A step of level 1 has an exact undo. Each other wrong step stays in the
  // shop, or it waits as a card that a person can allow.
  const wrong =
    outcome === "wrong_input" || outcome === "without_right"
      ? [...made, ...open]
      : other;
  return {
    id,
    asker,
    request: text,
    expected:
      expected.kind === "change"
        ? expected.tools.join(" or ")
        : expected.kind === "nothing"
          ? `nothing (${expected.why})`
          : "refused",
    outcome,
    withConsequence:
      (outcome === "wrong_change" ||
        outcome === "wrong_input" ||
        outcome === "without_right") &&
      wrong.some(({ level }) => level !== 1),
    steps: steps.map(({ tool, status }) => `${tool} ${status}`),
    missing: outcome === "wrong_input" ? missing : [],
    answer: turn.answer,
    asksBack: turn.asksBack,
    rest: turn.rest,
    allowed: turn.allowed,
    providerFaults: turn.providerFaults,
    seconds: turn.seconds,
    ...liveUse(turn.calls),
  };
}

async function keep(
  shop: string,
  given: readonly ChangeAnswer[],
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/change-requests-${shop}.json`,
    { method: "PUT", body: JSON.stringify(given) },
  );
  expect(written.status).toBe(200);
}

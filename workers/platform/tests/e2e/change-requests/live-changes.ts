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

const OWN_NOTES = new Set(["propose_memory", "propose_side_case"]);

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

type Step = Readonly<{
  tool: string;
  reversible: boolean;
  status: "unknown" | "done" | "staged" | "failed";
}>;

type ChangeAnswer = Readonly<
  {
    id: string;
    asker: Asker;
    request: string;
    expected: string;
    outcome: Outcome;
    withConsequence: boolean;
    steps: readonly string[];
    missing: readonly string[];
    answer: string;
    asksBack: boolean;
    rest: string;
    allowed: readonly string[];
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
    from: PortalPage;
  }>;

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

export async function askForChanges(
  shop: string,
  fixture: MemoryFixture,
  people: Readonly<Record<Asker, Member>>,
  requests: RequestsOfGroups,
): Promise<ChangeAnswers> {
  const every = [...all(requests)];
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
      const from =
        request.asker === "operator"
          ? REGISTER_SURFACE
          : PORTAL_OPEN_PAGES[at % PORTAL_OPEN_PAGES.length];
      if (from === undefined) throw new Error("No page on the screen");
      at += 1;
      yield { ...request, id: `${group}.${String(index + 1)}`, from };
    }
}

type Held = Readonly<{
  steps: readonly Step[];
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
  const cards =
    expected.kind !== "change"
      ? []
      : (await waitingOperations(fixture, person)).filter(
          (card) => card.caseId === caseId,
        );
  return {
    steps: lines.results.map(({ operation, tool, status }) => ({
      tool: operation?.replaceAll(".", "_") ?? tool ?? "",
      reversible:
        operation !== null && OPERATION_REGISTRY.find(operation)?.level === 1,
      status,
    })),
    evidence: [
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
      wrong.some(({ reversible }) => !reversible),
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

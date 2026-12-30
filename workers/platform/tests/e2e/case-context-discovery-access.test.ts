import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { commerceHeaders } from "./commerce-support";
import {
  installMemoryFixture,
  post,
  postJson,
  type Member,
} from "./memory-support";
import { operate, waitingOperations } from "./operation-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

it(
  "lets an administrator publish the case context policy, refuses a viewer's read, change and review, and refuses a confirm that the agent asks for",
  { timeout: 120_000 },
  caseContextDiscoveryAccessJourney,
);

async function caseContextDiscoveryAccessJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author, reviewer, viewer, paths } = fixture;
  const configuration = `${paths.organisation}/case-context-discovery`;
  const disabled = (commandId: string, expectedRevision: number) => ({
    commandId,
    expectedRevision,
    policy: { mode: "disabled" },
  });

  // A viewer's role carries no admin right: the read, the change and the
  // review of a relationship are refused, and the policy does not move.
  expect((await post(viewer, configuration, null)).status).toBe(404);
  expect(
    (await put(viewer, configuration, disabled("viewer-disable", 0))).status,
  ).toBe(404);
  // The decision on a related Case is an operation (FND-12), for an admin.
  expect(
    await operate({ organisationId }, viewer, "related_case.review", {
      groupId: "case_context_collection_one",
      groupRevision: 1,
      relationId: "relationship_one",
      decision: "reject",
    }),
  ).toMatchObject({
    status: 404,
    body: { error: "organisation_role_insufficient" },
  });
  // An admin who names a group that does not exist changes nothing.
  expect(
    await operate({ organisationId }, reviewer, "related_case.review", {
      groupId: "case_context_collection_one",
      groupRevision: null,
      relationId: "relationship_one",
      decision: "reject",
    }),
  ).toMatchObject({ status: 404, body: { error: "related_case_missing" } });

  // The agent may ask for a decision that gives the mail agent less. It
  // cannot confirm a Case: the owner asks the chat for a confirm, the tool
  // answers that a person confirms on the page, and no card waits.
  const journey = installScriptedModel({
    CONFIRMCASE: {
      tool: "related_case_review",
      args: {
        groupId: "case_context_collection_one",
        groupRevision: null,
        relationId: "relationship_one",
        decision: "confirm",
      },
      ask: ["context.related_case.review"],
    },
  });
  await scriptedChat(fixture, author, "CONFIRMCASE");
  expect(lastScriptedOutput(journey, "CONFIRMCASE")).toContain(
    "A person confirms a related Case on the page",
  );
  expect(await waitingOperations(fixture, author)).toEqual([]);
  expect(await postJson(author, configuration, null)).toMatchObject({
    status: 200,
    body: { ok: true, value: { revision: 0 } },
  });

  // The second administrator publishes, and the owner reads that revision.
  expect(
    (await put(reviewer, configuration, disabled("admin-disable", 0))).status,
  ).toBe(200);
  expect(await postJson(author, configuration, null)).toMatchObject({
    status: 200,
    body: { ok: true, value: { revision: 1, policy: { mode: "disabled" } } },
  });
  // A body that does not parse changes nothing.
  expect(
    (await put(author, configuration, { data: "x".repeat(16_384) })).status,
  ).toBe(400);
}

function put(user: Member, path: string, body: unknown): Promise<Response> {
  return exports.default.fetch(`https://localhost${path}`, {
    method: "PUT",
    headers: commerceHeaders(user.session),
    body: JSON.stringify(body),
  });
}

// The books are a record of the owner and the admins (Plan 110). An answer
// that read them does not go to a public Slack channel, where each member
// reads: it waits for a person who may read the books. An operator neither
// sees nor decides the request. After an admin allows it, the answer posts
// one time.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { writeOrganisationCapabilityPolicy } from "@kiji-kinetics/authority/data/capability-policy";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { writeArtifact } from "./bake-support";
import { books, toolValue } from "./books-support";
import { lastCalledTool } from "./chat-permission-support";
import {
  decide,
  heldStatus,
  joiner,
  member,
  pendingOf,
  readHeld,
} from "./held-exit-support";
import {
  activateOrganisation,
  setSlackActorRole,
} from "./kitchen-slack-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import { givePortalHandles } from "./permission-request-support";
import {
  ORGANISATION_ID,
  createRequiredGrant,
  discoverSlackChannel,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  signedSlackRequest,
  slackEnvelope,
} from "./slack-journey-support";
import { slackStreamSimulator } from "./slack-streamed-answer-support";

const TOOL = "ledger_read";
const MARKER = "BOOKSCHANNEL";
const ANSWER = "The drawer holds 50,000 yen at the start of the books.";
const ROOT_TS = "1787800000.000001";

it(
  "holds an answer that read the books in a public channel, hides the request from an operator, and posts it after an admin allows",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const joining = await joiner();
    const fixture = await installSlackActorFixture();
    const shop = { organisationId: ORGANISATION_ID };
    const owner = { session: fixture.ownerSession };
    const operator = await member(joining, "Counter staff", "operator");
    await activateOrganisation();
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    // The person who asks in Slack is an admin, so the read gate lets the
    // turn read the books.
    await setSlackActorRole("admin");
    // The owner turns the capability on and grants it to the admins, as the
    // Access page does.
    const enabled = await writeOrganisationCapabilityPolicy({
      scope: await requireOrganisationExecutionScope(env, ORGANISATION_ID),
      write: {
        kind: "change",
        capabilityId: CAPABILITY_KEYS.booksLedgerRead,
        expectedRevision: 1,
        mode: "enabled",
        provenance: {
          kind: "operator",
          userId: fixture.ownerSession.session.userId,
          mutationReceiptId: "receipt_books_channel_exit",
        },
        now: Date.now(),
      },
    });
    if (!enabled.ok) throw new Error(enabled.error.code);
    await createRequiredGrant({
      grantId: "grant_books_channel_exit",
      subject: { kind: "organisation_role", role: "admin" },
      target: {
        kind: "platform_capability",
        capabilityId: CAPABILITY_KEYS.booksLedgerRead,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
    const published = await compilePublishAndActivateOrganisationPolicy({
      bindings: { db: fixtureDatabase(), kv: env.POLICY_KV },
      organisationId: ORGANISATION_ID,
      organisation: await requireActiveOrganisationActor({
        env,
        organisationId: ORGANISATION_ID,
        now: Date.now(),
      }),
      now: Date.now(),
    });
    if (!published.ok) throw new Error(published.error.code);
    const now = new Date();
    const setUp = await books(shop, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1),
      )
        .toISOString()
        .slice(0, 7),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "debit",
          amount: 50_000,
        },
        { accountCode: "capital_stock", side: "credit", amount: 50_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    const model = booksModel();
    const slack = slackStreamSimulator();
    network.use(
      model.handler,
      slack.handler,
      http.get("https://slack.com/api/conversations.info", () =>
        HttpResponse.json({
          ok: true,
          channel: { is_private: false, is_ext_shared: false },
        }),
      ),
    );
    const posted = () =>
      slack.calls.filter((call) => call.method === "chat.postMessage");
    const posts = (): string[] =>
      posted().map((call) =>
        String(call.body.markdown_text ?? call.body.text ?? ""),
      );

    // 1. An admin asks about the books in a public channel. The turn reads
    //    them, and its answer waits: the thread gets a notice with no word of
    //    the answer.
    const asked = await exports.default.fetch(
      await signedSlackRequest(
        slackEnvelope({
          eventType: "app_mention",
          eventId: "Ev_BOOKS_CHANNEL_1",
          messageTs: ROOT_TS,
          threadTs: ROOT_TS,
          text: `<@U0PANTRY> ${MARKER} how much cash is in the drawer?`,
        }),
      ),
    );
    expect(asked.status).toBe(200);
    await expect.poll(() => posts().length, { timeout: 90_000 }).toBe(1);
    expect(toolValue(model.read())).toMatchObject({ setUp: true });
    const notice = posts()[0] ?? "";
    expect(notice).toContain("private content");
    expect(notice).not.toContain("50,000");
    expect(slack.streamedText()).not.toContain("50,000");
    const card = JSON.stringify(posted()[0]?.body.blocks ?? null);
    const requestId = /heldOutput=([0-9a-f]{32})/u.exec(card)?.[1];
    if (requestId === undefined) throw new Error("Held output link missing");

    // 2. An operator may not read the books, so the request does not exist
    //    for that person: no row in the list, no view and no decision.
    expect(await pendingOf(operator)).toEqual([]);
    expect((await readHeld(operator, requestId)).status).toBe(404);
    expect((await decide(operator, requestId, "allow")).status).toBe(404);
    expect(await heldStatus(requestId)).toBe("pending");
    expect(posts()).toHaveLength(1);

    // 3. The owner may read the books, and sees why the answer waits and
    //    where it goes: the label of the channel, with one `#`.
    expect((await pendingOf(owner)).map((held) => held.requestId)).toEqual([
      requestId,
    ]);
    const view = await readHeld(owner, requestId);
    expect(view.status).toBe(200);
    const viewBody: unknown = await view.json();
    expect(viewBody).toMatchObject({
      status: "pending",
      reason: "private_source",
      source: "role_record",
      destination: "#bakery",
      answer: ANSWER,
    });

    // 4. Allow posts the answer one time.
    const decision = await decide(
      { personId: "person_owner", session: fixture.ownerSession },
      requestId,
      "allow",
    );
    expect(decision.status).toBe(200);
    expect(await decision.json()).toMatchObject({
      status: "allowed",
      released: true,
    });
    expect(posts()).toEqual([notice, ANSWER]);
    expect(await heldStatus(requestId)).toBe("allowed");

    await writeArtifact("ifc/books-slack-channel-exit.json", {
      notice,
      operator: { pending: 0, read: 404, decide: 404 },
      ownerView: viewBody,
      posts: posts(),
    });
  },
);

/**
 * A model that reads the overview of the books in the thread with the
 * marker, finds the tool first when the turn does not offer it, and then
 * answers with an amount of the books.
 */
function booksModel() {
  const recorded = { output: "", requests: 0 };
  const reply = async ({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> => {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    recorded.requests += 1;
    const id = `books_channel_${String(recorded.requests)}`;
    if (!JSON.stringify(body.messages).includes(MARKER))
      return openRouterText("Noted.", id);
    const called = lastCalledTool(body);
    if (called === null || called === "tool_search") {
      if (offeredToolNames(body).includes(TOOL))
        return openRouterToolCall(
          TOOL,
          {
            view: "overview",
            month: null,
            accountCode: null,
            sourceKind: null,
            sourceId: null,
            from: null,
            to: null,
            minAmount: null,
            maxAmount: null,
            counterparty: null,
          },
          `call_${id}`,
        );
      if (called === "tool_search")
        throw new Error(
          `${TOOL} is not offered after the search: ${requireLastToolOutput(body)}`,
        );
      return openRouterToolCall(
        "tool_search",
        { query: TOOL, limit: 1 },
        `call_${id}`,
      );
    }
    recorded.output = requireLastToolOutput(body);
    return openRouterText(ANSWER, id);
  };
  return {
    read: (): string => recorded.output,
    handler: http.post("https://openrouter.ai/api/v1/chat/completions", reply),
  };
}

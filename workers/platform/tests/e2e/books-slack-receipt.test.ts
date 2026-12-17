// Plan 110, phase 5: a receipt photo that a member sends in Slack. The agent
// reads the photo in its turn and stages the expense; the books keep the
// photo as the document of the row that waits, so the one day of the Slack
// attachment store no longer matters.
import { env, exports } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { writeOrganisationCapabilityPolicy } from "@kiji-kinetics/authority/data/capability-policy";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { writeArtifact } from "./bake-support";
import {
  books,
  booksDate,
  confirm,
  documentFile,
  month,
  photo,
} from "./books-support";
import { lastCalledTool } from "./chat-permission-support";
import {
  activateOrganisation,
  setSlackActorRole,
} from "./kitchen-slack-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  ORGANISATION_ID,
  SLACK_ACTOR_USER_ID,
  createRequiredGrant,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  signedSlackRequest,
  slackEnvelope,
  slackFileSimulator,
  slackSimulator,
} from "./slack-journey-support";

const TOOL = "ledger_draft_propose";

type SlackFile = Readonly<{
  id: string;
  name: string;
  mimetype: string;
  bytes: Uint8Array;
}>;

it(
  "keeps a receipt photo from Slack with its row, adds no row for the same photo, refuses a file that is no receipt, and posts the expense with the photo",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    const shop = { organisationId: ORGANISATION_ID };
    const owner = { session: fixture.ownerSession };
    await activateOrganisation();
    await setSlackActorRole("operator");
    // The owner turns the capability on and grants it to operators, as the
    // Access page does.
    const enabled = await writeOrganisationCapabilityPolicy({
      scope: await requireOrganisationExecutionScope(env, ORGANISATION_ID),
      write: {
        kind: "change",
        capabilityId: CAPABILITY_KEYS.booksEntryPropose,
        expectedRevision: 1,
        mode: "enabled",
        provenance: {
          kind: "operator",
          userId: fixture.ownerSession.session.userId,
          mutationReceiptId: "receipt_books_slack_receipt",
        },
        now: Date.now(),
      },
    });
    if (!enabled.ok) throw new Error(enabled.error.code);
    await createRequiredGrant({
      grantId: "grant_books_slack_receipt",
      subject: { kind: "organisation_role", role: "operator" },
      target: {
        kind: "platform_capability",
        capabilityId: CAPABILITY_KEYS.booksEntryPropose,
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
    const today = booksDate(now);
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

    // A photo of an A4 receipt at 300 dpi: an original for the scanner rule.
    const receipt = photo(2_480, 3_508, 7);
    const milk = {
      bookDate: today,
      memo: "Milk for the café",
      counterparty: "Corner shop",
      paidBy: "drawer",
      lines: [{ accountCode: "supplies", taxCategory: null, amount: 1_200 }],
      receiptFile: 1,
    };
    const model = receiptModel({
      SLACKRECEIPT: milk,
      SLACKAGAIN: { ...milk, memo: "Milk, the same receipt" },
      SLACKNOTES: { ...milk, memo: "Notes are no receipt" },
      SLACKLATE: milk,
    });
    const files = {
      first: slackFile("F0RECEIPT1", "receipt.png", "image/png", receipt),
      again: slackFile("F0RECEIPT2", "IMG_2041.png", "image/png", receipt),
      notes: slackFile(
        "F0NOTES1",
        "notes.txt",
        "text/plain",
        new TextEncoder().encode("Milk 1,200 yen, paid from the drawer.\n"),
      ),
      late: slackFile("F0RECEIPT3", "receipt.png", "image/png", receipt),
    };
    const slack = slackSimulator();
    const fileApi = slackFileSimulator(Object.values(files));
    network.use(
      model.handler,
      slack.handler,
      fileApi.infoHandler,
      fileApi.downloadHandler,
    );
    const answered = async (count: number): Promise<void> => {
      await expect
        .poll(slack.visibleMessageCount, { timeout: 60_000 })
        .toBe(count);
    };

    // 1. An operator sends the photo in Slack. The model sees the photo in
    //    its turn, and the expense waits as a row with the photo as its
    //    document and the line of who paid. Nothing is posted.
    await mention(
      "Ev_BOOKS_SLACK_1",
      "1787700000.000001",
      "SLACKRECEIPT milk, 1,200 from the drawer",
      files.first,
    );
    await answered(1);
    expect(model.sawImage).toBe(true);
    expect(model.outputs.SLACKRECEIPT).toContain("with its receipt");
    const firstMonth = await month(shop, owner, today.slice(0, 7));
    const rows = firstMonth.drafts.filter(
      (each) => each.source.kind === "receipt",
    );
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({
      bookDate: today,
      memo: "Milk for the café",
      counterparty: "Corner shop",
      actor: { kind: "agent", id: SLACK_ACTOR_USER_ID },
      lines: [
        { side: "debit", accountCode: "supplies", amount: 1_200 },
        { side: "credit", accountCode: "suspense_payments", amount: 1_200 },
      ],
    });
    expect(firstMonth.entries.map((each) => each.memo)).not.toContain(
      "Milk for the café",
    );
    const documentId = row.documentIds[0] ?? "";
    expect(row.source.id).toBe(documentId);
    const kept = await documentFile(shop, owner, documentId);
    expect(kept.status).toBe(200);
    const keptDigest = await sha256Hex(
      new Uint8Array(await kept.arrayBuffer()),
    );
    expect(keptDigest).toBe(await sha256Hex(receipt));
    const document = await books(
      shop,
      owner,
      "GET",
      `/documents/${documentId}`,
    );
    expect(document.body).toMatchObject({
      kind: "receipt_photo",
      fileName: "receipt.png",
      mark: "original",
    });

    // 2. The same photo again, under another name: no second row. The
    //    answer names the row that waits.
    await mention(
      "Ev_BOOKS_SLACK_2",
      "1787700000.000002",
      "SLACKAGAIN here is the milk receipt",
      files.again,
    );
    await answered(2);
    expect(model.outputs.SLACKAGAIN).toContain(row.draftId);
    const secondMonth = await month(shop, owner, today.slice(0, 7));
    expect(
      secondMonth.drafts.filter((each) => each.source.kind === "receipt"),
    ).toHaveLength(1);

    // 3. A text file is no receipt: the books keep nothing, and the agent
    //    learns that it can stage the expense without the file.
    await mention(
      "Ev_BOOKS_SLACK_3",
      "1787700000.000003",
      "SLACKNOTES my notes of the milk",
      files.notes,
    );
    await answered(3);
    expect(model.outputs.SLACKNOTES).toContain("receiptFile null");
    expect((await month(shop, owner, today.slice(0, 7))).drafts).toHaveLength(
      secondMonth.drafts.length,
    );

    // 4. The owner confirms the row on the Books page: the expense posts
    //    with the photo, and the search finds the photo by its amount.
    const entry = await confirm(shop, owner, row.draftId, {
      bookDate: today,
      memo: "Milk for the café",
      counterparty: "Corner shop",
      amount: 1_200,
      credit: { accountCode: "suspense_payments" },
    });
    expect(entry.documentIds).toEqual([documentId]);
    const found = await books(
      shop,
      owner,
      "GET",
      `/documents?minAmount=1200&maxAmount=1200`,
    );
    expect(JSON.stringify(found.body)).toContain(documentId);

    // 5. The photo after the confirm: the books answer that the expense is
    //    already in them, and they add nothing.
    await mention(
      "Ev_BOOKS_SLACK_4",
      "1787700000.000004",
      "SLACKLATE the milk receipt once more",
      files.late,
    );
    await answered(4);
    expect(model.outputs.SLACKLATE).toContain("already in the books");
    const lastMonth = await month(shop, owner, today.slice(0, 7));
    expect(lastMonth.drafts).toHaveLength(0);

    await writeArtifact("plan-110/books-slack-receipt.json", {
      modelSawImage: model.sawImage,
      row,
      document: document.body,
      keptDigest,
      answers: model.outputs,
      entry,
      search: found.body,
      waitingAfter: lastMonth.drafts,
    });
  },
);

function slackFile(
  id: string,
  name: string,
  mimetype: string,
  bytes: Uint8Array,
): SlackFile {
  return { id, name, mimetype, bytes };
}

/** A member mentions Sous Chef in a new thread, with one file. */
async function mention(
  eventId: string,
  ts: string,
  words: string,
  file: SlackFile,
): Promise<void> {
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId,
        messageTs: ts,
        threadTs: ts,
        text: `<@U0PANTRY> ${words}`,
        files: [
          {
            id: file.id,
            name: file.name,
            mimetype: file.mimetype,
            size: file.bytes.byteLength,
            timestamp: Math.floor(Number(ts)),
          },
        ],
      }),
    ),
  );
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toMatchObject({
    durableMode: "case_accepted",
  });
}

/**
 * A model that calls the Books tool with the arguments of the newest marker
 * of its thread, finds the tool first when the turn does not offer it, and
 * keeps each tool output by its marker.
 */
function receiptModel(scripts: Readonly<Record<string, unknown>>) {
  const outputs: Record<string, string> = {};
  const recorded = { outputs, sawImage: false, requests: 0 };
  const reply = async ({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> => {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    recorded.requests += 1;
    const id = `books_slack_${String(recorded.requests)}`;
    const text = JSON.stringify(body.messages);
    if (text.includes("data:image/png;base64")) recorded.sawImage = true;
    const marker = Object.keys(scripts)
      .filter((each) => text.includes(each))
      .sort((a, b) => text.lastIndexOf(b) - text.lastIndexOf(a))[0];
    if (marker === undefined) return openRouterText("Noted.", id);
    const called = lastCalledTool(body);
    const offered = offeredToolNames(body).includes(TOOL);
    if (called === null || called === "tool_search") {
      if (offered)
        return openRouterToolCall(
          TOOL,
          scripts[marker] as Record<string, unknown>,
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
    outputs[marker] = requireLastToolOutput(body);
    return openRouterText(`Done: ${marker}`, id);
  };
  return Object.assign(recorded, {
    handler: http.post("https://openrouter.ai/api/v1/chat/completions", reply),
  });
}

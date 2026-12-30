import { env, exports } from "cloudflare:workers";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { writeOrganisationCapabilityPolicy } from "@kiji-kinetics/authority/data/capability-policy";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import {
  parseBooksStatementAccounts,
  parseBooksStatementUploadResult,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import { ledgerPreviousMonth } from "@kiji-kinetics/ledger-contracts";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { writeArtifact } from "./bake-support";
import { books, booksDate, month, statement } from "./books-support";
import { lastCalledTool } from "./chat-permission-support";
import { commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import { activateOrganisation } from "./kitchen-slack-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  SLACK_ACTOR_USER_ID,
  USER_ID,
  WORKSPACE_ID,
  createRequiredGrant,
  discoverSlackChannel,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  signedSlackRequest,
  slackEnvelopeFor,
  slackSimulator,
} from "./slack-journey-support";
import { calledToolNames } from "./model-request-support";

const DM_CHANNEL_ID = "D0E2EACTOR";
const MARKER = "RECEIPTASK";
const CHANNEL_MARKER = "RECEIPTCHANNEL";
const CHANNEL_TS = "1787900100.000001";
const PAYEE = "Hanaya Sakura";
const PURPOSE = "flowers for the counter";

type Shop = Readonly<{ organisationId: typeof ORGANISATION_ID }>;
type Person = Readonly<{
  session: Awaited<ReturnType<typeof installSlackActorFixture>>["ownerSession"];
}>;

it(
  "asks the card holder in Slack and the admins in the operations channel one time for each line with no entry, and the holder's answer stages the line's expense",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    const shop: Shop = { organisationId: ORGANISATION_ID };
    const owner: Person = { session: fixture.ownerSession };
    await activateOrganisation();
    await allowOperators([
      CAPABILITY_KEYS.booksEntryPropose,
      CAPABILITY_KEYS.booksLedgerRead,
    ]);
    const today = booksDate();
    const statementMonth = ledgerPreviousMonth(today.slice(0, 7));
    const on = (day: number) =>
      `${statementMonth}-${String(day).padStart(2, "0")}`;
    const setUp = await books(shop, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: ledgerPreviousMonth(statementMonth),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 500_000 },
        { accountCode: "capital_stock", side: "credit", amount: 500_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    const slack = slackSimulator();
    const model = askModel();
    network.use(
      slack.handler,
      model.handler,
      http.get("https://slack.com/api/conversations.info", () =>
        HttpResponse.json({
          ok: true,
          channel: { is_private: false, is_ext_shared: false },
        }),
      ),
    );

    for (const account of [
      { kind: "bank", name: "みずほ銀行 普通" },
      { kind: "card", name: "三井住友カード", closingDay: 15 },
    ]) {
      const added = await books(
        shop,
        owner,
        "POST",
        "/statement-accounts",
        account,
      );
      expect(added.status, JSON.stringify(added.body)).toBe(200);
    }
    const held = await books(
      shop,
      owner,
      "POST",
      "/statement-accounts/card-1/holder",
      { userId: SLACK_ACTOR_USER_ID },
    );
    expect(held.status, JSON.stringify(held.body)).toBe(200);
    const accounts = parseBooksStatementAccounts(held.body);
    if (!accounts.ok) throw new Error("The accounts answer is not valid.");
    expect(
      accounts.value.accounts.find((each) => each.subAccountCode === "card-1")
        ?.holder,
    ).toEqual({ userId: SLACK_ACTOR_USER_ID, name: "E2E Slack Actor" });

    const cardFile = csv([
      ["利用日", "利用店名", "利用金額"],
      [on(5), "ハナヤ サクラ", "3300"],
    ]);
    const card = await upload(shop, owner, "card-1", statementMonth, cardFile);
    expect(card.waiting).toBe(1);
    const posts = () => slack.messages.map((each) => ({ ...each }));
    const asks = () =>
      posts().filter((each) => each.text?.includes("Sous Chef asks"));
    expect(asks()).toHaveLength(1);
    const direct = asks()[0]!;
    expect(direct.channel).toBe(USER_ID);
    expect(direct.text).toContain("三井住友カード");
    expect(direct.text).toContain("ハナヤ サクラ");
    expect(direct.text).toContain("¥3,300");
    expect(direct.text).toContain("No receipt");
    expect(direct.text).toContain("控除不可");
    expect(direct.text).toContain("少額特例");
    const cardLine = card.statement.lines[0]!;
    expect(cardLine.ask).toMatchObject({
      kind: "asked",
      name: "E2E Slack Actor",
      channel: "direct_message",
    });

    const bankFile = csv([
      ["日付", "摘要", "お引出し", "お預入れ", "残高"],
      [on(8), "振込 カ)キヨスミセイソウ", "16500", "", "483500"],
    ]);
    const bank = await upload(shop, owner, "bank-1", statementMonth, bankFile);
    expect(bank.waiting).toBe(1);
    expect(asks()).toHaveLength(2);
    const channelAsk = asks()[1]!;
    expect(channelAsk.channel).toBe(CHANNEL_ID);
    expect(channelAsk.text).toContain("E2E Slack Owner");
    expect(channelAsk.text).toContain("キヨスミセイソウ");
    expect(channelAsk.text).toContain("¥16,500");
    expect(channelAsk.text).not.toContain("少額特例");
    expect(bank.statement.lines[0]!.ask).toMatchObject({
      kind: "asked",
      name: null,
      channel: "operations",
    });

    const again = await upload(shop, owner, "card-1", statementMonth, cardFile);
    expect(again.added).toBe(0);
    const overlap = await upload(
      shop,
      owner,
      "bank-1",
      statementMonth,
      csv([
        ["日付", "摘要", "お引出し", "お預入れ", "残高"],
        [on(8), "振込 カ)キヨスミセイソウ", "16500", "", "483500"],
        [on(9), "振込手数料", "220", "", "483280"],
      ]),
    );
    expect(overlap.added).toBe(1);
    expect(overlap.matched).toBe(1);
    expect(asks()).toHaveLength(2);

    const reply = await exports.default.fetch(
      await signedSlackRequest(
        slackEnvelopeFor({
          workspaceId: WORKSPACE_ID,
          channelId: DM_CHANNEL_ID,
          userId: USER_ID,
          eventType: "app_mention",
          eventId: "Ev_RECEIPT_ASK_REPLY",
          messageTs: "1787900000.000001",
          threadTs: "1787900000.000001",
          text: `<@U0PANTRY> ${MARKER} No receipt, paid to ${PAYEE} for ${PURPOSE}.`,
        }),
      ),
    );
    expect(reply.status).toBe(200);
    await expect
      .poll(() => model.outputs.propose ?? null, { timeout: 90_000 })
      .not.toBeNull();
    expect(model.outputs.read).toContain(cardLine.lineId);
    expect(model.outputs.read).not.toContain(bank.statement.lines[0]!.lineId);
    expect(model.outputs.read).toContain("E2E Slack Actor");
    expect(model.outputs.propose).toContain("with no receipt");
    await expect
      .poll(
        () => posts().filter((each) => each.channel === DM_CHANNEL_ID).length,
        { timeout: 60_000 },
      )
      .toBeGreaterThan(0);
    const staged = await statement(
      shop,
      owner,
      `/statements/card-1/${statementMonth}`,
    );
    const stagedLine = staged.lines.find(
      (each) => each.lineId === cardLine.lineId,
    )!;
    expect(stagedLine.state).toBe("waiting");
    const row = (await month(shop, owner, on(5).slice(0, 7))).drafts.find(
      (each) => each.draftId === stagedLine.draftId,
    );
    expect(row).toMatchObject({
      bookDate: on(5),
      memo: PURPOSE,
      counterparty: PAYEE,
      documentIds: [],
    });

    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const inChannel = await exports.default.fetch(
      await signedSlackRequest(
        slackEnvelopeFor({
          workspaceId: WORKSPACE_ID,
          channelId: CHANNEL_ID,
          userId: USER_ID,
          eventType: "app_mention",
          eventId: "Ev_RECEIPT_ASK_CHANNEL",
          messageTs: CHANNEL_TS,
          threadTs: CHANNEL_TS,
          text: `<@U0PANTRY> ${CHANNEL_MARKER} which card lines did you ask me about?`,
        }),
      ),
    );
    expect(inChannel.status).toBe(200);
    const channelPosts = () =>
      posts().filter(
        (each) => each.channel === CHANNEL_ID && each.text !== channelAsk.text,
      );
    await expect
      .poll(() => channelPosts().length, { timeout: 90_000 })
      .toBeGreaterThan(0);
    expect(model.outputs.channelRead).toContain(cardLine.lineId);
    expect(model.outputs.channelRead).toContain("ハナヤ サクラ");
    const channelNotice = channelPosts()
      .map((each) => each.text)
      .join("\n");
    expect(channelNotice).toContain("private content");
    expect(channelNotice).not.toContain("ハナヤ");
    expect(channelNotice).not.toContain("3,300");

    const confirmed = await books(
      shop,
      owner,
      "POST",
      `/drafts/${stagedLine.draftId}/confirm`,
      {
        version: stagedLine.draftVersion,
        bookDate: row!.bookDate,
        memo: row!.memo,
        counterparty: row!.counterparty,
        lines: row!.lines.map((line) => ({
          accountCode: line.accountCode ?? "supplies",
          ...(line.subAccountCode === null
            ? {}
            : { subAccountCode: line.subAccountCode }),
          side: line.side,
          amount: line.amount ?? 0,
          ...(line.taxCategory === null
            ? {}
            : { taxCategory: line.taxCategory }),
        })),
      },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    const after = await statement(
      shop,
      owner,
      `/statements/card-1/${statementMonth}`,
    );
    const matched = after.lines.find(
      (each) => each.lineId === cardLine.lineId,
    )!;
    expect(matched.state).toBe("matched");
    expect(matched.ask).toBeNull();
    const entry = (await month(shop, owner, on(5).slice(0, 7))).entries.find(
      (each) => each.entryId === matched.entries[0]?.entryId,
    );
    expect(entry?.counterparty).toBe(PAYEE);
    const expense = entry?.lines.find((line) => line.side === "debit");
    expect(expense).toMatchObject({
      accountCode: "supplies",
      amount: 3_300,
      invoiceState: "small_amount",
    });
    expect(asks()).toHaveLength(2);

    await writeArtifact("plan-110/receipt-ask.json", {
      statementMonth,
      asks: asks().map((each) => ({ channel: each.channel, text: each.text })),
      cardLineAsk: cardLine.ask,
      bankLineAsk: bank.statement.lines[0]!.ask,
      secondUploads: {
        sameCardFile: { added: again.added, known: again.known },
        overlappingBankFile: {
          added: overlap.added,
          matched: overlap.matched,
        },
      },
      sousChef: model.outputs,
      channelAnswer: channelPosts().map((each) => each.text),
      stagedRow: row,
      entry,
      lineAfterConfirm: matched,
    });
  },
);

async function allowOperators(
  capabilities: readonly (typeof CAPABILITY_KEYS)[
    "booksEntryPropose" | "booksLedgerRead"][],
): Promise<void> {
  for (const capabilityId of capabilities) {
    const enabled = await writeOrganisationCapabilityPolicy({
      scope: await requireOrganisationExecutionScope(env, ORGANISATION_ID),
      write: {
        kind: "change",
        capabilityId,
        expectedRevision: 1,
        mode: "enabled",
        provenance: {
          kind: "operator",
          userId: SLACK_ACTOR_USER_ID,
          mutationReceiptId: `receipt_${capabilityId}`,
        },
        now: Date.now(),
      },
    });
    if (!enabled.ok) throw new Error(enabled.error.code);
    await createRequiredGrant({
      grantId: `grant_${capabilityId.replaceAll(".", "_")}`,
      subject: { kind: "organisation_role", role: "operator" },
      target: {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
  }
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
}

function csv(rows: readonly (readonly string[])[]): Uint8Array {
  const line = (row: readonly string[]) =>
    row.map((cell) => `"${cell}"`).join(",");
  return new TextEncoder().encode(`﻿${rows.map(line).join("\r\n")}\r\n`);
}

async function upload(
  shop: Shop,
  person: Person,
  subAccountCode: string,
  statementMonth: string,
  file: Uint8Array,
) {
  const form = new FormData();
  form.set("file", new File([file], "statement.csv", { type: "text/csv" }));
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(shop.organisationId)}/books/statements/${subAccountCode}/${statementMonth}`,
    { method: "POST", headers, body: form },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  const parsed = parseBooksStatementUploadResult(body);
  if (!parsed.ok || parsed.value.outcome !== "read")
    throw new Error(`The file was not read: ${JSON.stringify(body)}`);
  return parsed.value;
}

function askModel() {
  const outputs: { read?: string; propose?: string; channelRead?: string } = {};
  const recorded = { requests: 0 };
  const reply = async ({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> => {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    recorded.requests += 1;
    const id = `receipt_ask_${String(recorded.requests)}`;
    const said = JSON.stringify(body.messages);
    const last = lastCalledTool(body);
    if (said.includes(CHANNEL_MARKER)) {
      if (last === "ledger_read") {
        outputs.channelRead = requireLastToolOutput(body);
        return openRouterText(
          `I asked you about ハナヤ サクラ, ¥3,300: ${CHANNEL_MARKER}`,
          id,
        );
      }
      return readLinesOr(body, last, id);
    }
    if (!said.includes(MARKER)) return openRouterText("Noted.", id);
    const called = calledToolNames(body);
    if (last === "ledger_read") outputs.read = requireLastToolOutput(body);
    if (last === "ledger_draft_propose") {
      outputs.propose = requireLastToolOutput(body);
      return openRouterText(`Done: ${MARKER}`, id);
    }
    if (!called.includes("ledger_read")) return readLinesOr(body, last, id);
    if (!offeredToolNames(body).includes("ledger_draft_propose"))
      return searchTool(body, last, "ledger_draft_propose", id);
    const lineId = /stl_[0-9a-f]{32}/u.exec(outputs.read ?? "")?.[0];
    const date = /20[0-9]{2}-[0-9]{2}-[0-9]{2}/u.exec(outputs.read ?? "")?.[0];
    if (lineId === undefined || date === undefined)
      throw new Error(`No line in the read: ${outputs.read ?? ""}`);
    return openRouterToolCall(
      "ledger_draft_propose",
      {
        bookDate: date,
        memo: PURPOSE,
        counterparty: PAYEE,
        paidBy: null,
        lines: [{ accountCode: "supplies", taxCategory: null, amount: 3_300 }],
        receiptFile: null,
        statementLineId: lineId,
      },
      `call_${id}`,
    );
  };
  return Object.assign(recorded, {
    outputs,
    handler: http.post("https://openrouter.ai/api/v1/chat/completions", reply),
  });
}

function readLinesOr(
  body: Record<string, unknown>,
  last: string | null,
  id: string,
): Response {
  if (!offeredToolNames(body).includes("ledger_read"))
    return searchTool(body, last, "ledger_read", id);
  return openRouterToolCall(
    "ledger_read",
    {
      view: "open_lines",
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
}

function searchTool(
  body: Record<string, unknown>,
  last: string | null,
  wanted: string,
  id: string,
): Response {
  if (last === "tool_search")
    throw new Error(
      `${wanted} is not offered after the search: ${requireLastToolOutput(body)}`,
    );
  return openRouterToolCall(
    "tool_search",
    { query: wanted, limit: 1 },
    `call_${id}`,
  );
}

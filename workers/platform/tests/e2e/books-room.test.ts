// Plan 111 phase 2: the room of the Books page. The owner and an admin have
// the books open; an operator and a viewer get no socket. Each sees the
// other's chip, the cell that the other selected, the entry that the other
// edits and the pointer over a cell. Each accepted change of the books, from
// the page, from the agent or from Add a receipt, tells each open page the
// month that changed and nothing more; a new limit of D4 tells it with no
// month, and a refused save or the same limit again tells nothing. A save
// of an entry that the other person corrected first is refused by the
// engine. When the admin's role ends, the room ends the admin's socket with
// `access_revoked`. The room stores nothing: an open, a pointer, a selection
// and a close change no row but the sweep row of the Actor, and the next
// sweep deletes that row.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  createPresenceProtocol,
} from "@kiji-kinetics/collaboration";
import {
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import {
  addReceipt,
  books,
  booksDate,
  entryId,
  month,
  photo,
} from "./books-support";
import { runArmedAlarm } from "./durable-object-alarm-support";
import {
  closeSocket,
  dueSocketSweepNow,
  nextCloseCode,
  openSocket,
} from "./hibernatable-socket-support";
import {
  changedRows,
  PresencePage,
  readSocketSweep,
  socketStatus,
} from "./presence-room-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { WriteMeter } from "./write-meter";

const PROTOCOL = createPresenceProtocol<BooksSelection, BooksRoomEvent>(
  BOOKS_ROOM_SPEC,
);

type BooksPage = PresencePage<BooksSelection, BooksRoomEvent>;

/** The months that the room told a page of, in order. */
function changed(page: BooksPage): (string | null)[] {
  return page.events.map((event) => event.month);
}

const NOVEMBER = "2026-11";

function entry(day: number, memo: string, amount: number) {
  return {
    bookDate: `${NOVEMBER}-${String(day).padStart(2, "0")}`,
    memo,
    lines: [
      { accountCode: "utilities", side: "debit", amount },
      { accountCode: "ordinary_deposits", side: "credit", amount },
    ],
  };
}

it(
  "shows the people of the Books page to each other, tells each open page of each accepted change with no content, refuses a member who is not an admin, ends an admin whose role ends, and writes only its sweep row",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer } = fixture;
    const operator = await joinMember(
      fixture.organisationId,
      "books-room-operator",
      "operator",
    );
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: "2026-04",
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const water = entryId(
      (
        await books(
          fixture,
          owner,
          "POST",
          "/entries",
          entry(27, "Water of November", 8_800),
          crypto.randomUUID(),
        )
      ).body,
    );

    const url = `https://localhost/v1/control/organisations/${fixture.organisationId}/books/socket?${COLLABORATION_POINTER_ANCHOR_QUERY}=1`;

    // 1. An operator and a viewer read no books, so they get no socket: the
    //    route answers as for any route of the books that their role does
    //    not reach.
    const refusals = await Promise.all(
      [operator, viewer].map((person) => socketStatus(url, person.session)),
    );
    expect(refusals).toEqual([404, 404]);

    // 2. The owner and the admin open the page and see each other.
    const meter = new WriteMeter();
    let ownerPage: BooksPage | null = null;
    let adminPage: BooksPage | null = null;
    const opened = await meter.during(async () => {
      ownerPage = new PresencePage(
        await openSocket(url, owner.session),
        PROTOCOL,
      );
      adminPage = new PresencePage(
        await openSocket(url, admin.session),
        PROTOCOL,
      );
      ownerPage.join();
      adminPage.join();
      await expect.poll(() => ownerPage?.participants.length).toBe(2);
      await expect.poll(() => adminPage?.participants.length).toBe(2);
    });
    if (ownerPage === null || adminPage === null)
      throw new Error("The pages did not open");
    const ownerOn: BooksPage = ownerPage;
    const adminOn: BooksPage = adminPage;
    expect([ownerOn.access, adminOn.access]).toEqual(["edit", "edit"]);

    // 3. The admin edits the water entry and the owner points at its memo.
    //    Each sees the other's place; no row changes for it.
    const cell = `entry:${water}:1:memo`;
    const presence = await meter.during(async () => {
      adminOn.select({
        sheet: `${NOVEMBER}/journal`,
        cellKey: cell,
        editing: `entry:${water}`,
      });
      ownerOn.point(0.3, 0.6, cell);
      await expect
        .poll(() => ownerOn.other(adminOn.sessionId)?.selection)
        .toEqual({
          sheet: `${NOVEMBER}/journal`,
          cellKey: cell,
          editing: `entry:${water}`,
        });
      await expect
        .poll(() => adminOn.other(ownerOn.sessionId)?.pointer)
        .toMatchObject({ position: { x: 0.3, y: 0.6 }, anchor: cell });
    });
    expect(changedRows(presence)).toEqual({});

    // 4. Twenty seconds of two moving pointers, one frame each 100 ms. The
    //    room reuses its checks of the scope and of each page for ten
    //    seconds, so it checks each at most three times in twenty seconds.
    const before = meter.d1Statements();
    const startedAt = Date.now();
    let pointerFrames = 0;
    while (Date.now() - startedAt < 20_000) {
      const x = (pointerFrames % 100) / 100;
      ownerOn.point(x, 0.5, cell);
      adminOn.point(x, 0.25, cell);
      pointerFrames += 2;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const pointerStatements = meter.d1Statements() - before;
    // A check of the scope is five statements, as is a check of a page.
    expect(pointerStatements).toBeLessThanOrEqual(3 * (5 + 2 * 5));
    expect(pointerFrames).toBeGreaterThan(250);

    // 5. The owner corrects the entry first. The admin's save of the same
    //    entry is refused by the engine, and only the accepted save tells
    //    the pages. A correction can move the entry to another month, so it
    //    names no month: each open page reads.
    const correction = {
      reason: "The bill was 8,080",
      bookDate: `${NOVEMBER}-27`,
      memo: "Water of November",
      lines: [
        { accountCode: "utilities", side: "debit", amount: 8_080 },
        { accountCode: "ordinary_deposits", side: "credit", amount: 8_080 },
      ],
    };
    const first = await books(
      fixture,
      owner,
      "POST",
      `/entries/${water}/correct`,
      correction,
      crypto.randomUUID(),
    );
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    await expect.poll(() => changed(adminOn)).toEqual([null]);
    const late = await books(
      fixture,
      admin,
      "POST",
      `/entries/${water}/correct`,
      { ...correction, reason: "The bill was 8,800 after all" },
      crypto.randomUUID(),
    );
    expect([late.status, late.body]).toMatchObject([
      409,
      { ok: false, error: "entry_already_reversed" },
    ]);
    // The read of the page after the signal shows the corrected entry.
    const read = await month(fixture, admin, NOVEMBER);
    expect(
      read.entries.some(
        (each) =>
          each.memo === "Water of November" &&
          each.lines.some((line) => line.amount === 8_080),
      ),
    ).toBe(true);

    // 6. Seven entries in a row, as a day close posts them: seven signals,
    //    which a page reads as one (the browser journey proves the read).
    await Promise.all(
      Array.from({ length: 7 }, (_, index) =>
        books(
          fixture,
          owner,
          "POST",
          "/entries",
          entry(index + 1, `Close of day ${index + 1}`, 1_000 + index),
          crypto.randomUUID(),
        ),
      ),
    );
    await expect.poll(() => changed(ownerOn).length).toBe(1 + 7);

    // 7. A receipt from the Register and an expense that the agent puts in
    //    the books as a row that waits: each tells the pages of its month.
    const today = booksDate();
    const receipt = await addReceipt(
      fixture,
      owner,
      photo(2_000, 2_000, 7),
      today,
      "drawer",
    );
    expect(receipt.status, JSON.stringify(receipt.body)).toBe(200);
    await expect.poll(() => changed(adminOn).at(-1)).toBe(today.slice(0, 7));
    // A new limit of D4 tells the pages with no month, so that each band
    // shows it; the same limit again writes nothing and tells nothing.
    const beforeLimit = changed(adminOn).length;
    const setLimit = () =>
      books(
        fixture,
        owner,
        "POST",
        "/receipt-post-limit",
        { receiptPostLimit: 5_000 },
        crypto.randomUUID(),
      );
    const limits = [await setLimit(), await setLimit()];
    expect(limits.map((each) => [each.status, each.body])).toMatchObject([
      [200, { receiptPostLimit: 5_000 }],
      [200, { receiptPostLimit: 5_000 }],
    ]);
    const journey = installScriptedModel({
      STAGEMILK: {
        tool: "ledger_draft_propose",
        args: {
          bookDate: today,
          memo: "Milk for the café",
          counterparty: "Corner shop",
          paidBy: "drawer",
          lines: [
            { accountCode: "supplies", taxCategory: null, amount: 1_200 },
          ],
          receiptFile: null,
        },
        ask: ["books.entry.propose"],
      },
    });
    await scriptedChat(fixture, owner, "STAGEMILK");
    expect(lastScriptedOutput(journey, "STAGEMILK")).toContain(
      "waits on the Books page",
    );
    // The frames come in order: a frame of the same limit would come before
    // the frame of the agent's row.
    await expect.poll(() => changed(adminOn).length).toBe(beforeLimit + 2);
    expect(changed(adminOn).slice(beforeLimit)).toEqual([
      null,
      today.slice(0, 7),
    ]);

    // No frame of the room carries a memo, a payee or an amount.
    const frames = [...ownerOn.frames, ...adminOn.frames].join("\n");
    // (A number such as 8080 can be a part of a time or an id, so the check
    // looks for the field of an amount, not for its digits.)
    for (const content of [
      "Water of November",
      "Milk",
      "Corner shop",
      '"amount"',
    ])
      expect(frames).not.toContain(content);

    // 8. The admin's role ends: the next access check ends the admin's
    //    socket, and the owner then sees only itself.
    await changeRole(fixture.organisationId, admin.userId, "operator");
    const ended = nextCloseCode(adminOn.socket);
    await runInDurableObject(fixture.organisation, dueSocketSweepNow);
    await runArmedAlarm(fixture.organisation);
    await ended;
    expect(adminOn.failures).toEqual(["access_revoked"]);
    await expect.poll(() => ownerOn.participants.length).toBe(1);

    // 9. The owner closes the page; the next sweep deletes the sweep row.
    await closeSocket(ownerOn.socket);
    await runInDurableObject(fixture.organisation, dueSocketSweepNow);
    await runArmedAlarm(fixture.organisation);
    await expect(
      runInDurableObject(fixture.organisation, readSocketSweep),
    ).resolves.toBeNull();

    const evidence = {
      refusedRoles: { operator: refusals[0], viewer: refusals[1] },
      rowsOfOpen: changedRows(opened),
      rowsOfPresence: changedRows(presence),
      pointerFramesIn20Seconds: pointerFrames,
      d1StatementsIn20Seconds: pointerStatements,
      signalsToOwner: changed(ownerOn),
      signalsToAdmin: changed(adminOn),
      staleSave: late.body,
      adminFailures: adminOn.failures,
    };
    // Each open writes the sweep row and sets the alarm of the sweep: two
    // changes for each of the two pages.
    expect(evidence.rowsOfOpen).toEqual({ "rows ORGANISATION": 2 * 2 });
    Object.assign(task.meta, { booksRoom: evidence });
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-111/books-room.json",
      { method: "PUT", body: JSON.stringify(evidence) },
    );
    expect(written.status).toBe(200);
  },
);

async function changeRole(
  organisationId: OrganisationId,
  userId: string,
  role: "operator",
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, organisationId, userId)
    .run();
}

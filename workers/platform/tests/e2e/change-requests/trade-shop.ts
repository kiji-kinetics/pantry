import { expect } from "vitest";
import { addShopDays } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { joinMember, type Member, type MemoryFixture } from "../memory-support";
import { grantToRoles, operate } from "../operation-support";
import { readOnPage, rowsOf } from "../read-journey-support";
import { openTradeShop, orderCodes } from "../read-shops/trade";
import { capabilitiesOf } from "./live-changes";
import type { Asker } from "./requests";
import { BOARD, DRAFT_ITEMS, tradeRequests } from "./trade";

export async function openChangeShop(fixture: MemoryFixture) {
  const { author: owner, viewer, organisationId } = fixture;
  const trade = await openTradeShop(fixture);
  const operator = await joinMember(organisationId, "choices", "operator");
  const { monday, today } = trade;

  const draft = await operate(fixture, owner, "menu_draft.edit", {
    edits: [
      { kind: "add_section", title: "Drinks" },
      ...DRAFT_ITEMS.map(([productId, title], index) => ({
        kind: "add_item",
        productId,
        title,
        description: "",
        sectionId: index < 2 ? "new:0" : "section_main",
      })),
    ],
  });
  expect(draft.status, JSON.stringify(draft.body)).toBe(200);
  const board = await operate(fixture, owner, "menu_board.create", {
    title: BOARD,
    layout: "three_columns",
    start: "template",
  });
  expect(board.status, JSON.stringify(board.body)).toBe(200);

  const requests = tradeRequests({
    days: {
      short: addShopDays(today, 12),
      rest: addShopDays(today, 16),
      late: addShopDays(today, 20),
      tue: addShopDays(monday, 1),
      wed: addShopDays(monday, 2),
      thu: addShopDays(monday, 3),
      fri: addShopDays(monday, 4),
      sat: addShopDays(monday, 5),
    },
    monday,
    closedOn: trade.closedOn,
    ...(await rosterIds(owner, monday)),
    codes: await orderCodes(fixture),
    giftOrderId: trade.giftOrderId,
  });
  await grantToRoles(owner, capabilitiesOf(requests), [
    "owner",
    "admin",
    "operator",
  ]);
  const people: Readonly<Record<Asker, Member>> = { owner, operator, viewer };
  const { boardId } = (board.body as { outcome: { boardId: string } }).outcome;
  return { trade, requests, people, boardId };
}

async function rosterIds(
  owner: Member,
  week: string,
): Promise<Readonly<{ mei: string; sota: string }>> {
  const read = await readOnPage(owner, "roster.read", { week });
  const people = isRecord(read.body)
    ? rowsOf(read.body.view, "people").filter(isRecord)
    : [];
  const id = (name: string): string => {
    const person = people.find((each) => each.name === name);
    if (typeof person?.personId !== "string")
      throw new Error(`No ${name} in ${JSON.stringify(read)}`);
    return person.personId;
  };
  return { mei: id("Mei"), sota: id("Sota") };
}

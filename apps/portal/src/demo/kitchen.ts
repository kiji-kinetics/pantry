import type { BakeBoard } from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, NOT_SAVED, ok, refused, type DemoArea } from "./answers";
import { STOCKED } from "./catalogue";
import { DAY, MINUTE } from "./clock";
import { demoText } from "./language";
import { planLevelFields } from "./bake-plan";
import {
  bakedByRobot,
  DEMO_PERSON,
  KITCHEN,
  trayOf,
  type DemoShop,
} from "./shop";

/* The Bakes page of the demo shop: robots bake financiers, people the rest. */

const TEXT = demoText(
  defineMessages({
    en: {
      workflow: "Financier bake",
      decided: "This bake was decided before.",
      stale: "Someone changed this bake after you read it. Nothing changed.",
    },
    ja: {
      workflow: "フィナンシェの焼成",
      decided: "この焼成はすでに決まっています。",
      stale:
        "読み込んだ後に、ほかの人がこの焼成を変更しました。何も変更していません。",
    },
  }),
);

function level(
  shop: DemoShop,
  item: (typeof STOCKED)[number],
): BakeBoard["levels"][number] {
  const base = {
    inventoryItemId: item.inventoryItemId,
    productName: item.title,
    levelPieces: item.level ?? 1,
    piecesPerGroup: trayOf(item),
    revision: 1,
    setBy: DEMO_PERSON.userId,
    setAt: shop.dayStart - 12 * DAY,
    counterPieces: shop.counter(item),
    toBakePieces: shop.toBake(item),
    ...planLevelFields(shop, item),
  };
  return bakedByRobot(item)
    ? {
        ...base,
        workflowId: "financier-bake",
        kitchenLocation: KITCHEN,
        recipe: { title: TEXT.workflow, revision: 3, bakeMinutes: 11 },
      }
    : { ...base, workflowId: null, kitchenLocation: null, recipe: null };
}

function board(shop: DemoShop): BakeBoard {
  const now = Date.now();
  const levels = STOCKED.filter((item) => item.level !== null);
  return {
    ok: true,
    readAt: now,
    levels: levels.map((item) => level(shop, item)),
    handRecords: shop.handRecords,
    proposals: shop.proposals,
    runs: [...shop.runStarts].map(([proposalId, startedAt]) => ({
      runId: `run_${proposalId}`,
      proposalId,
      mode: "approval",
      state: now - startedAt > 25 * MINUTE ? "completed" : "running",
      problem: null,
      holdCode: null,
      startedAt,
      endedAt: now - startedAt > 25 * MINUTE ? startedAt + 25 * MINUTE : null,
      goodPieces: null,
    })),
    products: levels.map((item) => ({
      inventoryItemId: item.inventoryItemId,
      name: item.title,
      counterPieces: shop.counter(item),
    })),
    workflows: [
      { workflowId: "financier-bake", title: TEXT.workflow, revision: 3 },
    ],
    kitchenLocations: [KITCHEN],
    authority: [
      {
        kitchenLocation: KITCHEN,
        mode: "approval",
        revision: 1,
        setBy: DEMO_PERSON.userId,
        setAt: shop.dayStart - 10 * DAY,
      },
    ],
    access: { mayEditLevels: true, mayDecide: true },
  };
}

export const kitchenArea: DemoArea = (request) => {
  const { path, shop, body } = request;
  if (path === "/bakes" && isRead(request))
    return { status: 200, body: board(shop) };
  const decided = /^\/bakes\/proposals\/([^/]+)\/decision$/u.exec(path)?.[1];
  if (decided !== undefined && isRecord(body))
    return shop.decideBake(decodeURIComponent(decided), body.decision)
      ? ok({})
      : refused("bake_proposal_closed", TEXT.decided);
  const recordId = /^\/bakes\/hand-records\/([^/]+)$/u.exec(path)?.[1];
  if (recordId !== undefined) {
    const record = shop.handBake(decodeURIComponent(recordId), body);
    return record === null
      ? refused("bake_hand_record_stale", TEXT.stale)
      : ok({ changed: true, record });
  }
  return path.startsWith("/bakes/") ? NOT_SAVED : null;
};

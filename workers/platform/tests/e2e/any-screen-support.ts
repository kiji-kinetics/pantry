// The shop of the journeys that ask about any screen of the Portal (FND-12).
import { http } from "msw";
import { expect } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import type { Member } from "./memory-support";
import { network } from "./network";
import {
  allowRecordReads,
  grantToRoles,
  SHOP_TIME_ZONE,
  saveShopHours,
} from "./operation-support";
import { openReadShop } from "./read-journey-support";
import {
  connectSquare,
  FakeSquare,
  refreshResources,
  squareAccount,
} from "./square-cafe-support";

const DAY_MS = 86_400_000;
/** The date that is this number of days from now. */
export const day = (days: number): string =>
  new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
export const CLOSED_ON = day(9);
export const ARRIVES_ON = day(2);
/** Three card sales, less the fee of Square. */
export const SENT = { gross: 41_600, fee: 1_352 };

/** The shop: its recipes, one closed day, and money that is on its way. */
export async function openAnyScreenShop(
  owner: Pick<Member, "organisationId" | "userId" | "session">,
): Promise<void> {
  await openReadShop(owner);
  const square = new FakeSquare();
  network.use(
    http.all("https://connect.squareupsandbox.com/*", ({ request }) =>
      square.answer(request),
    ),
  );
  await connectSquare(owner.organisationId, owner.session);
  await refreshResources(
    owner.organisationId,
    owner.session,
    await squareAccount(owner.organisationId),
  );
  square.pay({
    id: "po_this_week",
    status: "SENT",
    arrivalDate: ARRIVES_ON,
    entries: [{ type: "CHARGE", ...SENT }],
  });
  const open = { closed: false, opensAtMinute: 480, closesAtMinute: 1_080 };
  const saved = await saveShopHours(owner, owner, {
    hours: {
      timeZone: SHOP_TIME_ZONE,
      week: [open, open, open, open, open, open, open],
      specialDays: [
        { ...open, date: CLOSED_ON, closed: true, reason: "Oven service" },
      ],
    },
    specialDaysFrom: day(0),
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  // The owner allowed the agent to read the hours and the records before.
  await grantToRoles(
    owner,
    [CAPABILITY_KEYS.shopHoursRead],
    ["owner", "admin", "operator"],
  );
  await allowRecordReads(
    owner,
    ["order", "product", "recipe_revision"],
    ["owner", "admin", "operator"],
  );
}

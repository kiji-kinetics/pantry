// The office of a shop, for the questions about its pages: the books and a
// month that does not close, a trial shift in the kitchen, a warm fridge at
// night, what the agents remember, who works here and what each may do.
import { expect } from "vitest";

import { joinMember, type MemoryFixture } from "../memory-support";
import { fridgeNight } from "../fridge-night-support";
import { openReadShop } from "../read-journey-support";
import { booksMonths, openBooks } from "./books";
import { teachBrain } from "./brain";
import {
  publishLatte,
  runRobotChecks,
  saveFloor,
  saveScenario,
} from "./kitchen";
import { openOffice } from "./organisation";

export async function openBackOffice(fixture: MemoryFixture) {
  const { author: owner, organisationId } = fixture;
  const mika = await joinMember(organisationId, "mika", "operator");
  await openReadShop(owner);
  const books = await openBooks(fixture);
  const floor = await saveFloor(owner);
  const trial = { product: "Cardamom bun", staff: ["Aki"] };
  await saveScenario(owner, floor, null, trial);
  await saveScenario(owner, floor, 1, { ...trial, staff: ["Aki", "Ren"] });
  await publishLatte(owner);
  await runRobotChecks(organisationId, owner);
  const night = await fridgeNight(owner);
  const brain = await teachBrain(fixture);
  const { agentId } = await openOffice(owner, {
    maxTokens: 400_000,
    maxWallMs: 180_000,
    maxToolCalls: 20,
  });
  expect(agentId).not.toBe("");
  return { mika, ...booksMonths(), books, night, brain, agentId };
}

import { env } from "cloudflare:workers";
import { it } from "vitest";

import {
  askForChanges,
  expectGoodChoices,
} from "./change-requests/live-changes";
import { openChangeShop } from "./change-requests/trade-shop";
import { installMemoryFixture } from "./memory-support";

const live = it.skipIf(env.OPENROUTER_API_KEY === "openrouter-e2e-key");

live(
  "chooses the change that a person asks for, asks when the request is not clear, and changes nothing for a person without the right",
  { timeout: 3_000_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { requests, people } = await openChangeShop(fixture);
    expectGoodChoices(await askForChanges("trade", fixture, people, requests));
  },
);

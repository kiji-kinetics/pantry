import { expect, it } from "vitest";
import { parseJevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";

import { change, features } from "./jev-journey-support";
import { installMemoryFixture } from "./memory-support";
import {
  activityCounts,
  agentKnowsTheEnd,
  answerOnlyCard,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { changeMember } from "./passkey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";
import { toolValue } from "./tool-answer-support";

const SCRIPTS: ScriptedTools = {
  READJEV: {
    tool: "jev_features_read",
    args: {},
    ask: ["jev.features.read"],
  },
  SCREENOFF: {
    tool: "jev_feature_set",
    args: { feature: "screen_relevance", enabled: false, mode: null },
    ask: ["jev.features.manage"],
  },
  SCREENON: {
    tool: "jev_feature_set",
    args: { feature: "screen_relevance", enabled: true, mode: null },
    ask: ["jev.features.manage"],
  },
};

it(
  "J5: the agent reads the Jev settings, turns screen relevance off after the owner approves the card, and a member who is not an admin changes nothing",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, organisationId } = fixture;
    const journey = installScriptedModel(SCRIPTS);
    const screenRelevance = async () =>
      (await features(organisationId, author.session)).screenRelevance.enabled;

    await change(organisationId, author.session, {
      feature: "screen_relevance",
      enabled: true,
    });
    expect(await screenRelevance()).toBe(true);

    await scriptedChat(fixture, author, "READJEV");
    const read = parseJevFeaturesView(
      toolValue(lastScriptedOutput(journey, "READJEV")),
    );
    expect(read).toEqual(await features(organisationId, author.session));
    expect(read).toMatchObject({
      funding: "pantry_platform",
      keyAvailable: true,
      screenRelevance: { enabled: true },
    });

    const off = await scriptedChat(fixture, author, "SCREENOFF");
    expect(lastScriptedOutput(journey, "SCREENOFF")).toContain(
      "operation_staged",
    );
    expect(await screenRelevance()).toBe(true);
    expect(await waitingOperations(fixture, reviewer)).toEqual([]);
    const { card, body } = await answerOnlyCard(fixture, author, "allow");
    expect(JSON.stringify(card)).toContain("Screen relevance");
    expect(body).toMatchObject({
      outcome: { feature: "screen_relevance", enabled: false, changed: true },
    });
    await agentKnowsTheEnd(author, off);
    expect(await screenRelevance()).toBe(false);

    await scriptedChat(fixture, reviewer, "SCREENON");
    const [onCard] = await waitingOperations(fixture, reviewer);
    if (onCard === undefined) throw new Error("No card waits for the admin");
    const demoted = await changeMember(organisationId, author, reviewer, {
      role: "operator",
    });
    expect(demoted.status, JSON.stringify(demoted.body)).toBe(200);
    const refused = await decideOperation(fixture, reviewer, onCard, "allow");
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    const direct = await operate(fixture, reviewer, "jev_feature.set", {
      feature: "screen_relevance",
      enabled: true,
      mode: null,
    });
    expect(direct.status).toBe(404);
    expect(await screenRelevance()).toBe(false);
    expect(await activityCounts(fixture, "agent")).toEqual([
      { operation: "jev_feature.set", status: "done", n: 1 },
      { operation: "jev_feature.set", status: "staged", n: 1 },
    ]);
  },
);

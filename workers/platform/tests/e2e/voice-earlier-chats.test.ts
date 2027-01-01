import { expect, it, type TestContext } from "vitest";
import {
  newConversationId,
  type ConversationId,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";

import {
  cancelRunningTurn,
  portalBrowser,
  queueIsDone,
  replyText,
  startHeldChat,
  timelineOf,
} from "./chat-queued-steer-support";
import { controlPaths, post, storedConversation } from "./memory-support";
import { openRouterText } from "./slack-journey-support";

it(
  "keeps a private message of an earlier chat out of an answer on the shop speaker, and gives it to the headset of the same person",
  earlierChatsJourney,
  180_000,
);

const TYPED = "Croissant flour can wait, because my knee operation is Monday.";
const STOPPED = "Count the croissant flour in the cellar.";
const QUESTION = "When can the croissant flour wait?";

type How = VoiceHearers | "typed";

async function earlierChatsJourney(test: TestContext): Promise<void> {
  const { owner, route, conversationId, model } = await startHeldChat(
    test,
    () => openRouterText(replyText("Too late"), "too_late"),
  );
  const chat = controlPaths(owner.organisationId).chat;
  const ask = async (
    asked: ConversationId,
    requestId: string,
    text: string,
    how: How,
  ): Promise<void> => {
    const response = await post(owner, chat, {
      kind: "message",
      conversationId: asked,
      requestId,
      model: route,
      text,
      browserContext: portalBrowser(asked),
      ...(how === "typed"
        ? {}
        : {
            inputMode: {
              kind: "voice",
              transcriptionPath: "shop_mac",
              transcriptionEngine: "whisper-large-v3-turbo",
              hearers: how,
            },
          }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
  };
  const answerTo = async (
    asked: ConversationId,
    requestId: string,
    text: string,
    how: How,
  ) => {
    await ask(asked, requestId, text, how);
    await expect
      .poll(() => queueIsDone(owner, asked), { timeout: 30_000 })
      .toBe(true);
    const stored = await storedConversation(owner, asked);
    const answer = stored?.conversation.timeline.findLast(
      (event) => event.kind === "assistant",
    );
    return {
      heardBy: answer?.kind === "assistant" ? answer.heardBy : null,
      modelRead: JSON.stringify(model.requests.at(-1)),
    };
  };

  await ask(conversationId, "request_stopped", STOPPED, "shop");
  await model.firstStarted.promise;
  await cancelRunningTurn(owner, conversationId);
  model.releaseFirst.resolve();
  await expect
    .poll(async () =>
      (await timelineOf(owner, conversationId)).map(({ kind }) => kind),
    )
    .toContain("run_cancelled");
  const afterStop = await answerTo(
    conversationId,
    "request_after_stop",
    "Count the croissant flour on the shelf.",
    "shop",
  );
  expect(afterStop.modelRead).toContain(STOPPED);
  expect(afterStop.heardBy).toBe("shop");

  const typed = await answerTo(
    newConversationId(),
    "request_typed",
    TYPED,
    "typed",
  );
  expect(typed.modelRead).toContain(STOPPED);

  const onSpeaker = await answerTo(
    newConversationId(),
    "request_speaker",
    QUESTION,
    "shop",
  );
  expect(onSpeaker.modelRead).toContain(QUESTION);
  expect(onSpeaker.modelRead).not.toContain(TYPED);
  expect(onSpeaker.heardBy).toBe("shop");

  const inHeadset = await answerTo(
    newConversationId(),
    "request_headset",
    QUESTION,
    "person",
  );
  expect(inHeadset.modelRead).toContain(TYPED);
  expect(inHeadset.heardBy).toBe("person");

  Object.assign(test.task.meta, {
    earlierChats: {
      speakerAfterAStop: afterStop.heardBy,
      speakerReadsThePrivateMessage: onSpeaker.modelRead.includes(TYPED),
      speaker: onSpeaker.heardBy,
      headsetReadsThePrivateMessage: inHeadset.modelRead.includes(TYPED),
      headset: inHeadset.heardBy,
    },
  });
}

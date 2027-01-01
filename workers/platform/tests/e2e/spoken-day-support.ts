import { expect } from "vitest";
import {
  mayBeHeard,
  pageForTheShop,
  type ConversationId,
  type PendingOperation,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { ON_YOUR_SCREEN } from "@kiji-kinetics/control-api/speech/read-back";
import {
  parseChat,
  type ChatTimelineView,
} from "@kiji-kinetics/control-api/portal/chat";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";

import { toolPermission } from "../../src/agent-tools/registry";
import { enableCapability } from "./access-route-support";
import { ChatSteps, heard, type Step } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  post,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  decideOperation,
  grantToRoles,
  waitingOperations,
} from "./operation-support";
import {
  microphoneOf,
  type Transcript,
  type VoiceMicrophone,
} from "./voice-support";

const SPOKEN = {
  en: {
    cards: "Read my cards.",
    number: (place: number) => `Number ${String(place)}.`,
    undo: "Undo that.",
    no: "No.",
    left: "Nothing changed.",
    onToday: "Answer it on the Today page.",
  },
  ja: {
    cards: "承認待ちを読んで。",
    number: (place: number) => `${String(place)}番。`,
    undo: "元に戻して。",
    no: "いいえ。",
    left: "何も変更していません。",
    onToday: "「今日」のページで回答してください。",
  },
} as const;

function openToday(): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: "today",
    area: "Workspace",
    instance: null,
    title: "Today",
    path: "/portal/shop/base/today",
    record: null,
    place: { tab: null, filter: null, selected: [], unsaved: false },
    capturedAt: Date.now(),
    view: [],
    state: null,
    commands: [],
    sources: [],
  };
}

type Answer = Variant<ChatTimelineView, "assistant">;

export class SpokenDay {
  readonly transcript: Transcript = [];
  readonly model = new ChatSteps();
  readonly speaker: VoiceMicrophone;
  readonly headset: VoiceMicrophone;
  private asked = 0;

  private constructor(
    private readonly fixture: MemoryFixture,
    private readonly person: Member,
    readonly language: Language,
  ) {
    const shop = {
      organisationId: fixture.organisationId,
      language,
      transcript: this.transcript,
    };
    const { session } = person;
    this.speaker = microphoneOf(shop, {
      session,
      hearers: "shop",
    });
    this.headset = microphoneOf(shop, {
      session,
      hearers: "person",
    });
  }

  static async open(
    fixture: MemoryFixture,
    person: Member,
    language: Language,
    tools: readonly string[],
  ): Promise<SpokenDay> {
    const day = new SpokenDay(fixture, person, language);
    await enableCapability(
      fixture.organisationId,
      fixture.author.session,
      CAPABILITY_KEYS.voiceTranscription,
    );
    const platform = new Set<string>(
      CAPABILITY_CATALOGUE.filter(({ target }) => target === "platform").map(
        ({ capabilityId }) => capabilityId,
      ),
    );
    await grantToRoles(
      fixture.author,
      [...new Set(tools.flatMap((tool) => toolPermission(tool) ?? []))].filter(
        (capability) => platform.has(capability),
      ),
      ["owner", "admin", "operator"],
    );
    for (const { conversationId } of [day.speaker, day.headset])
      await createConversation(person, conversationId, fixture.route);
    day.model.install();
    return day;
  }

  get words() {
    return SPOKEN[this.language];
  }

  uses(
    tool: string,
    args: Record<string, unknown>,
    found: string,
    answer: string,
  ): readonly Step[] {
    const { model } = this;
    return [
      model.find(tool),
      model.call(tool, args),
      heard(found, model.reply(answer)),
    ];
  }

  async ask(
    microphone: VoiceMicrophone,
    text: string,
    steps: readonly Step[],
  ): Promise<string> {
    expect(await microphone.say(text)).toBeNull();
    const { conversationId } = microphone;
    const before = (await this.answers(conversationId)).length;
    this.model.add(...steps);
    this.asked += 1;
    const sent = await post(this.person, this.fixture.paths.chat, {
      kind: "message",
      conversationId,
      requestId: `request_spoken_${String(this.asked)}`,
      model: this.fixture.route.model,
      text,
      browserContext: { kind: "unavailable" },
      surfaceObservation:
        microphone.hearers === "shop"
          ? pageForTheShop(openToday())
          : openToday(),
      inputMode: {
        kind: "voice",
        transcriptionPath: "workers_ai",
        transcriptionEngine: "whisper-large-v3-turbo",
        hearers: microphone.hearers,
      },
    });
    expect(sent.status, await sent.clone().text()).toBe(200);
    await this.model.settled(this.person, conversationId);
    const answers = await this.answers(conversationId);
    expect(answers.length).toBeGreaterThan(before);
    return this.hear(microphone, text, answers);
  }

  async hearCard(
    microphone: VoiceMicrophone,
    operation: string,
  ): Promise<string> {
    const cards = await waitingOperations(this.fixture, this.person);
    const title = cards.find((card) => card.operation === operation)?.title;
    if (title === undefined) throw new Error(`No card of ${operation}`);
    const list = (await microphone.say(this.words.cards)) ?? "";
    const place = new RegExp(`(\\d): ${title[this.language]}`, "u").exec(list);
    return place === null
      ? list
      : ((await microphone.say(this.words.number(Number(place[1])))) ?? "");
  }

  async allow(
    microphone: VoiceMicrophone,
    steps: readonly Step[],
  ): Promise<string> {
    const { phrase } = microphone;
    this.model.add(...steps);
    const answer = await microphone.say(phrase);
    await this.model.settled(this.person, microphone.conversationId);
    return answer ?? "";
  }

  async press(
    { conversationId }: VoiceMicrophone,
    card: PendingOperation,
    steps: readonly Step[],
    decide = () => decideOperation(this.fixture, this.person, card, "allow"),
  ): Promise<void> {
    this.model.add(...steps);
    const pressed = await decide();
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
    await this.model.settled(this.person, conversationId);
  }

  async onlyCard(person: Member = this.person): Promise<PendingOperation> {
    const [card, ...others] = await waitingOperations(this.fixture, person);
    expect(others).toEqual([]);
    if (card === undefined) throw new Error("No card waits");
    return card;
  }

  private async answers(chat: ConversationId): Promise<readonly Answer[]> {
    const { body } = await send(
      `${controlBase(this.fixture.organisationId)}/chat?conversation=${chat}&observe=true`,
      this.person.session,
      "GET",
    );
    if (!isRecord(body) || !isRecord(body.conversation)) return [];
    return parseChat(body.conversation).timeline.flatMap((event) =>
      event.kind === "assistant" ? [event] : [],
    );
  }

  private hear(
    { hearers }: VoiceMicrophone,
    said: string,
    answers: readonly Answer[],
  ): string {
    const answer = answers.at(-1);
    if (answer === undefined) throw new Error("No answer");
    const spoken = mayBeHeard(answer.heardBy, hearers)
      ? answer.text
      : ON_YOUR_SCREEN[this.language];
    this.transcript.pop();
    this.transcript.push({ speaker: hearers, said, heard: spoken });
    return spoken;
  }
}

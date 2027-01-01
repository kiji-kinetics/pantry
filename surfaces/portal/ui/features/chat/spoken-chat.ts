import {
  newConversationId,
  type ConversationId,
  type VoiceHeard,
} from "@kiji-kinetics/control-api";
import type {
  Chat,
  ChatPageData,
} from "@kiji-kinetics/control-api/portal/chat";
import { captureBakeryBrowserContext } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-browser-context";
import {
  lastAssistantEvent,
  speakVoiceAnswer,
  type VoiceAnswerWait,
} from "@kiji-kinetics/surface-voice/ui/features/voice/answer";
import {
  attachVoiceChat,
  noteVoiceConversation,
  voiceConversation,
} from "@kiji-kinetics/surface-voice/ui/features/voice/host";
import type {
  VoiceCommandSink,
  VoiceSession,
} from "@kiji-kinetics/surface-voice/ui/features/voice/session";

import { ChatAccessError, chatStops, readChat, stopChat } from "./api";
import { streamAfterConversationRefresh } from "./chat-route-helpers";
import {
  ChatDelivery,
  type ChatStreamState,
  type DeliveryIdentity,
} from "./delivery";
import { selectedEffortFromData, selectedModelFromData } from "./model-choice";
import { sendChat } from "./screen-send";
import { isSpokenStop, spokenChatCommand } from "./spoken-command";
import { isOlderSnapshot } from "./submission";

export class SpokenChat {
  readonly #listeners = new Set<() => void>();
  #conversation: Chat | null = null;
  #stream: ChatStreamState = { kind: "idle" };
  #delivery: ChatDelivery | null = null;
  #waiting: VoiceAnswerWait | null = null;
  #sending = false;
  #attached = false;

  constructor(
    private readonly organisationId: string,
    private readonly voice: VoiceSession,
  ) {}

  readonly attach = (): (() => void) => {
    this.#attached = true;
    const detach = attachVoiceChat(this.organisationId, this.accept);
    return () => {
      detach();
      this.#attached = false;
      this.leave();
    };
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly working = (): boolean => this.#waiting !== null;

  private readonly accept: VoiceCommandSink = async (command, heard) => {
    const say = this.voice.sentences;
    if (this.#sending) return say.waitForSend;
    this.#sending = true;
    try {
      const data = await this.readLastSpoken();
      const work = data.conversation?.work;
      if (isSpokenStop(command, heard, work)) {
        this.#conversation = data.conversation;
        return (await this.stop()) ? say.stopped : null;
      }
      return await this.send(command, heard, data);
    } catch {
      return say.notSentSayAgain;
    } finally {
      this.#sending = false;
    }
  };

  readonly stop = async (): Promise<boolean> => {
    const conversation = this.#conversation;
    this.leave();
    if (!chatStops(conversation)) return false;
    this.#conversation = await stopChat(this.organisationId, conversation);
    return true;
  };

  private leave(): void {
    this.#delivery?.dispose();
    this.#delivery = null;
    this.#stream = { kind: "idle" };
    this.wait(null);
    this.voice.releaseAnnouncements();
  }

  private async readLastSpoken(): Promise<ChatPageData> {
    const last = voiceConversation(this.organisationId);
    const read = async (id: ConversationId | null): Promise<ChatPageData> =>
      readChat(this.organisationId, id, "", "observe");
    const data =
      last === null
        ? await read(null)
        : await read(last).catch((error: unknown) => {
            if (error instanceof ChatAccessError) return read(null);
            throw error;
          });
    const conversation = data.conversation;
    return conversation?.id === last &&
      conversation?.lifecycle === "active" &&
      conversation.work.kind !== "awaiting_permission"
      ? data
      : { ...data, conversation: null };
  }

  private async send(
    command: Exclude<Parameters<VoiceCommandSink>[0], { kind: "stop" }>,
    heard: VoiceHeard,
    data: ChatPageData,
  ): Promise<string | null> {
    const { conversation } = data;
    const model = selectedModelFromData(data);
    if (model === null) return this.voice.sentences.connectAi;
    const conversationId = conversation?.id ?? newConversationId();
    const requestId = crypto.randomUUID();
    const accepted = await sendChat(
      this.organisationId,
      spokenChatCommand(
        command,
        heard,
        conversation,
        {
          conversationId,
          requestId,
          model,
          browserContext: await captureBakeryBrowserContext(
            this.organisationId,
            conversationId,
          ),
          effort: selectedEffortFromData(data),
        },
        this.voice.hearers(),
      ),
    );
    noteVoiceConversation(this.organisationId, accepted.id);
    if (!this.#attached) return null;
    this.voice.holdAnnouncements();
    this.wait({
      conversationId: accepted.id,
      requestId,
      lastAssistantId:
        conversation === null
          ? null
          : (lastAssistantEvent(conversation)?.eventId ?? null),
      spoken: [],
    });
    this.show(accepted);
    return null;
  }

  private wait(waiting: VoiceAnswerWait | null): void {
    this.#waiting = waiting;
    for (const listener of this.#listeners) listener();
  }

  private show(conversation: Chat): void {
    if (isOlderSnapshot(this.#conversation, conversation)) return;
    this.#conversation = conversation;
    this.#stream = streamAfterConversationRefresh(
      conversation.work,
      this.#stream,
    );
    this.follow(conversation);
    this.answer();
  }

  private follow(conversation: Chat): void {
    const { work } = conversation;
    if (
      work.kind === "ready" ||
      work.kind === "failed" ||
      work.kind === "awaiting_permission"
    ) {
      this.#delivery?.dispose();
      this.#delivery = null;
      return;
    }
    const identity: DeliveryIdentity = {
      organisationId: this.organisationId,
      conversationId: conversation.id,
      requestId: work.requestId,
      generation: 0,
    };
    if (this.#delivery?.matches(identity) !== true) {
      this.#delivery?.dispose();
      this.#delivery = new ChatDelivery(identity, conversation.revision, {
        changed: (_, stream) => {
          this.#stream = stream;
          this.answer();
        },
        refresh: async () => {
          const delivery = this.#delivery;
          const { conversation: read } = await readChat(
            this.organisationId,
            conversation.id,
            "",
            "observe",
          ).catch(() => ({ conversation: null }));
          if (read !== null && delivery !== null && this.#delivery === delivery)
            this.show(read);
        },
        signalsLive: () => false,
      });
    }
    this.#delivery?.observe(conversation.revision, work);
  }

  private answer(): void {
    const waiting = this.#waiting;
    const conversation = this.#conversation;
    if (waiting === null || conversation === null) return;
    const all = this.voice.sentences;
    const say = {
      moreOnScreen: all.moreInChat,
      needsApproval: all.needsApprovalInChat,
      answerFailed: all.answerFailedInChat,
      notAloud: all.notAloudInChat,
    };
    const next = speakVoiceAnswer(
      this.voice,
      waiting,
      conversation,
      this.#stream,
      say,
    );
    if (
      next !== null &&
      conversation.work.kind === "ready" &&
      conversation.pendingInputs.length === 0
    ) {
      this.voice.speak(say.answerFailed);
      this.wait(null);
    } else if (next !== waiting) this.wait(next);
  }
}

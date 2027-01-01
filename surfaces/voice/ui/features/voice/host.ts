import type { ConversationId } from "@kiji-kinetics/control-api";

import type { BenchCommandRunner, SpokenAnswer } from "./bench-command";
import { VoiceSession, type VoiceCommandSink } from "./session";

type Command = Parameters<VoiceCommandSink>;
type Waiting = Readonly<{
  command: Command;
  settle: (sentence: string | null) => void;
}>;

const OPEN_WAIT_MS = 10_000;

class VoiceHost {
  readonly session: VoiceSession;
  private chat: VoiceCommandSink | null = null;
  private opener: (() => void) | null = null;
  private waiting: Waiting | null = null;
  private bench: BenchCommandRunner | null = null;
  private chatRefused = false;
  private cardScreens = 0;
  conversationId: ConversationId | null = null;

  constructor(organisationId: string) {
    this.session = new VoiceSession(
      organisationId,
      this.deliver.bind(this),
      this.runBench.bind(this),
    );
  }

  attachBench(runner: BenchCommandRunner): () => void {
    this.bench = runner;
    return () => {
      if (this.bench === runner) this.bench = null;
    };
  }

  refuseChat(): () => void {
    this.chatRefused = true;
    return () => {
      this.chatRefused = false;
    };
  }

  showCards(): () => void {
    this.cardScreens += 1;
    return () => {
      this.cardScreens -= 1;
    };
  }

  get cardsOnScreen(): boolean {
    return this.cardScreens > 0;
  }

  private runBench(
    ...heard: Parameters<BenchCommandRunner>
  ): Promise<SpokenAnswer | null> | null {
    return this.bench === null ? null : this.bench(...heard);
  }

  attachChat(sink: VoiceCommandSink): () => void {
    this.chat = sink;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting !== null)
      sink(...waiting.command).then(waiting.settle, () =>
        waiting.settle(this.session.sentences.notSent),
      );
    return () => {
      if (this.chat === sink) this.chat = null;
    };
  }

  attachOpener(open: () => void): () => void {
    this.opener = open;
    return () => {
      if (this.opener === open) this.opener = null;
    };
  }

  private deliver(...command: Command): Promise<string | null> {
    const sentences = this.session.sentences;
    if (this.chatRefused)
      return Promise.resolve(
        command[0].kind === "stop" ? null : sentences.shortCommandsOnly,
      );
    if (this.chat !== null) return this.chat(...command);
    const open = this.opener;
    if (open === null) return Promise.resolve(sentences.openChat);
    this.waiting?.settle(sentences.sayAgain);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (this.waiting !== waiting) return;
        this.waiting = null;
        resolve(sentences.chatDidNotOpen);
      }, OPEN_WAIT_MS);
      const waiting: Waiting = {
        command,
        settle: (sentence) => {
          window.clearTimeout(timer);
          resolve(sentence);
        },
      };
      this.waiting = waiting;
      open();
    });
  }
}

const hosts = new Map<string, VoiceHost>();

function hostFor(organisationId: string): VoiceHost {
  let host = hosts.get(organisationId);
  if (host === undefined) {
    host = new VoiceHost(organisationId);
    hosts.set(organisationId, host);
  }
  return host;
}

export function voiceSessionFor(organisationId: string): VoiceSession {
  return hostFor(organisationId).session;
}

export function attachVoiceChat(
  organisationId: string,
  sink: VoiceCommandSink,
): () => void {
  return hostFor(organisationId).attachChat(sink);
}

export function attachVoiceChatOpener(
  organisationId: string,
  open: () => void,
): () => void {
  return hostFor(organisationId).attachOpener(open);
}

export function attachVoiceBench(
  organisationId: string,
  runner: BenchCommandRunner,
): () => void {
  return hostFor(organisationId).attachBench(runner);
}

export function refuseVoiceChat(organisationId: string): () => void {
  return hostFor(organisationId).refuseChat();
}

export function showVoiceCards(organisationId: string): () => void {
  return hostFor(organisationId).showCards();
}

export function voiceCardsOnScreen(organisationId: string): boolean {
  return hosts.get(organisationId)?.cardsOnScreen ?? false;
}

export function noteVoiceConversation(
  organisationId: string,
  conversationId: ConversationId,
): void {
  hostFor(organisationId).conversationId = conversationId;
}

export function voiceConversation(
  organisationId: string,
): ConversationId | null {
  return hosts.get(organisationId)?.conversationId ?? null;
}

import {
  holdsJapaneseScript,
  normalizeVoicePhrase,
  parseVoiceConfirmationCheck,
  type ChatTranscriptionPath,
  type VoiceConfirmationTarget,
  type VoiceHeard,
  type VoiceMacLanguageLimit,
} from "@kiji-kinetics/control-api";
import type { Language } from "@kiji-kinetics/std/language";

import {
  controlAnswer,
  controlWrite,
} from "@kiji-kinetics/control/portal/control-client";
import {
  encodeVoiceWav,
  isVoiceConfirmationAttempt,
  readVoiceCommand,
  type VoiceCommand,
} from "./command";
import { readBenchCommand, type BenchCommand } from "./bench-command";
import {
  closeVoiceAudio,
  connectVoiceMicrophone,
  newVoiceAudio,
  newVoiceWorker,
  microphoneIsAllowed,
  openVoiceMicrophone,
  playVoiceTone,
  startVoiceWorker,
  stopVoiceMicrophone,
  VOICE_SAMPLE_RATE,
  voiceLevelMeter,
} from "./capture";
import { addVoiceCount, addVoiceHeard } from "./counts";
import { deleteVoiceModels } from "./model-cache";
import {
  readStored,
  rememberVoiceControl,
  rememberVoiceHost,
  rememberVoiceLanguage,
  voiceControlIsOn,
  voiceHostChoice,
  voiceLanguageChoice,
  writeStored,
} from "./setting";
import { spokenSentences, type SpokenSentences } from "./spoken-sentences";
import { StartAttempt } from "./start-attempt";
import { VoiceTransport } from "./transport";
import type { VoiceTalkKey } from "./voice-messages";
import { WAKE_PHRASE } from "./wake-phrase";
import type { VoiceWorkerEvent } from "./worker-protocol";

const LOCK_NAME = "pantry-voice-control";
const DEVICE_KEY = "pantry.voice.device";
const MICROPHONE_KEY = "pantry.voice.microphone";
const MICROPHONE_WAIT_MS = 8000;
const RESUME_WAIT_MS = 1000;
const SPEAKER_RESUME_WAIT_MS = 300;
const HOLD_MINIMUM_MS = 180;

export type VoiceStatus =
  | Readonly<{ kind: "off" }>
  | Readonly<{ kind: "starting" }>
  | Readonly<{ kind: "listening"; path: ChatTranscriptionPath }>
  | Readonly<{
      kind: "capturing";
      path: ChatTranscriptionPath;
      hold: boolean;
    }>
  | Readonly<{ kind: "transcribing"; path: ChatTranscriptionPath }>
  | Readonly<{ kind: "needs_tap" }>
  | Readonly<{
      kind: "blocked";
      reason: "other_tab" | "microphone" | "microphone_silent" | "failed";
    }>
  | Readonly<{
      kind: "blocked";
      reason: "voice_disabled";
      asked: boolean;
    }>;

type VoiceApproval = Readonly<{
  conversationId: string;
  target: VoiceConfirmationTarget;
  phrase: string;
  approve: () => Promise<VoiceApprovalEnd>;
}>;

export type VoiceTurn = Readonly<{
  id: number;
  words: string;
  approval: "none" | "asked" | "approved";
  said: string;
}>;

export type VoiceApprovalEnd = string | null | Readonly<{ said: string }>;

export function voiceIsListening(status: VoiceStatus): boolean {
  return (
    status.kind === "listening" ||
    status.kind === "capturing" ||
    status.kind === "transcribing"
  );
}

export type VoiceCommandSink = (
  command: Exclude<VoiceCommand, Readonly<{ kind: "empty" }>>,
  heard: VoiceHeard,
) => Promise<string | null>;

function deviceId(): string {
  const stored = readStored(DEVICE_KEY);
  if (stored !== null) return stored;
  const created = crypto.randomUUID().replaceAll("-", "");
  writeStored(DEVICE_KEY, created);
  return created;
}

export { voiceControlIsOn } from "./setting";

export function chosenMicrophone(): string | null {
  return readStored(MICROPHONE_KEY);
}

function isTalkKey(event: KeyboardEvent): boolean {
  return event.code === "AltRight" || event.code === "Fn" || event.key === "Fn";
}

export function voiceTalkKey(): VoiceTalkKey | null {
  if (!matchMedia("(pointer: fine)").matches) return null;
  return /Mac/u.test(navigator.userAgent) ? "right_option" : "right_alt";
}

export class VoiceSession {
  private current: VoiceStatus = { kind: "off" };
  private readonly listeners = new Set<() => void>();
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private meter: (() => number) | null = null;
  private speaker: AudioContext | null = null;
  private answerSound: AudioBufferSourceNode | null = null;
  private speechTurn = 0;
  private speechQueue: Promise<void> = Promise.resolve();
  private worker: Worker | null = null;
  private transport: VoiceTransport | null = null;
  private attempt: StartAttempt | null = null;
  private screenLock: WakeLockSentinel | null = null;
  private generation = 0;
  private speechUnlocked = false;
  private readonly approvals = new Map<string, VoiceApproval>();
  private epoch = 0;
  private holdingAnnouncements = false;
  private announcements: string[] = [];
  private announced: string | null = null;
  private lastTurn: VoiceTurn | null = null;
  private talking = false;
  private hold: { timer: number; started: boolean } | null = null;
  private lastStart: "wake" | "hold" = "wake";
  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (!isTalkKey(event)) {
      if (!event.repeat) this.giveUpTalk();
      return;
    }
    if (event.repeat || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    this.startTalk();
  };
  private readonly onKeyUp = (event: KeyboardEvent) => {
    if (isTalkKey(event) && this.endTalk() === "sent") event.preventDefault();
  };
  private readonly onVisibility = () => {
    if (document.visibilityState === "visible" && this.stream !== null)
      void this.holdScreen();
  };
  readonly unlockSpeech = () => {
    document.removeEventListener("click", this.unlockSpeech);
    if (this.speechUnlocked) return;
    this.speechUnlocked = true;
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    speechSynthesis.speak(silent);
    this.speaker ??= new AudioContext();
    void this.speaker.resume().catch(() => undefined);
  };
  private readonly onAudioState = () => {
    const audio = this.audio;
    if (audio === null) return;
    if (audio.state === "running") {
      if (this.current.kind === "needs_tap") this.listenAgain();
    } else if (voiceIsListening(this.current)) {
      this.spendHold();
      this.set({ kind: "needs_tap" });
    }
  };

  constructor(
    private readonly organisationId: string,
    private readonly sink: VoiceCommandSink,
    private readonly bench: (
      command: BenchCommand,
    ) => Promise<string | null> | null = () => null,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly status = (): VoiceStatus => this.current;

  readonly turn = (): VoiceTurn | null => this.lastTurn;

  readonly level = (): number => this.meter?.() ?? 0;

  readonly approvalEpoch = (): number => this.epoch;

  get organisation(): string {
    return this.organisationId;
  }

  readonly voiceLanguage = (): Language =>
    voiceLanguageChoice(this.organisationId);

  get sentences(): SpokenSentences {
    return spokenSentences(this.organisationId);
  }

  readonly macLanguageLimit = (): VoiceMacLanguageLimit | null | undefined =>
    this.transport?.macLanguageLimit;

  readonly takesSpokenApprovals = (): boolean => this.voiceLanguage() === "en";

  registerApproval(approval: VoiceApproval): () => void {
    const key = `${approval.target.kind}:${approval.target.id}`;
    this.approvals.set(key, approval);
    return () => {
      if (this.approvals.get(key) === approval) this.approvals.delete(key);
    };
  }

  holdAnnouncements(): void {
    this.holdingAnnouncements = true;
  }

  releaseAnnouncements(): void {
    this.holdingAnnouncements = false;
    for (const text of this.announcements.splice(0)) this.utter(text);
  }

  announcePhrase(phrase: string): void {
    if (this.announced === phrase) return;
    this.announced = phrase;
    const text = `To confirm, say ${WAKE_PHRASE}, ${phrase}.`;
    if (this.holdingAnnouncements) this.announcements.push(text);
    else this.utter(text);
  }

  private openTurn(words: string, approval: VoiceTurn["approval"]): void {
    this.lastTurn = {
      id: (this.lastTurn?.id ?? 0) + 1,
      words,
      approval,
      said: "",
    };
    this.notify();
  }

  private changeTurn(
    change: Partial<Pick<VoiceTurn, "approval" | "said">>,
  ): void {
    if (this.lastTurn === null) return;
    this.lastTurn = { ...this.lastTurn, ...change };
    this.notify();
  }

  private utter(sentence: string): void {
    if (this.stream === null || sentence.length === 0) return;
    const turn = this.speechTurn;
    this.speechQueue = this.speechQueue.then(() =>
      this.sayInOrder(sentence, turn).catch(() => undefined),
    );
  }

  private async sayInOrder(sentence: string, turn: number): Promise<void> {
    if (turn !== this.speechTurn) return;
    const japanese = holdsJapaneseScript(sentence);
    if (!japanese) {
      const wav = (await this.transport?.speak(sentence)) ?? null;
      if (turn !== this.speechTurn) return;
      if (wav !== null && (await this.playOnSpeaker(wav, turn))) return;
      if (turn !== this.speechTurn) return;
    }
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = japanese ? "ja-JP" : "en";
    speechSynthesis.speak(utterance);
  }

  private async playOnSpeaker(
    wav: ArrayBuffer,
    turn: number,
  ): Promise<boolean> {
    this.speaker ??= new AudioContext();
    const speaker = this.speaker;
    if (speaker.state !== "running")
      await Promise.race([
        speaker.resume().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, SPEAKER_RESUME_WAIT_MS)),
      ]);
    if (speaker.state !== "running") return false;
    const buffer = await speaker.decodeAudioData(wav).catch(() => null);
    if (buffer === null) return false;
    if (turn !== this.speechTurn) return true;
    const sound = speaker.createBufferSource();
    sound.buffer = buffer;
    sound.connect(speaker.destination);
    this.answerSound = sound;
    await new Promise<void>((resolve) => {
      sound.onended = () => resolve();
      sound.start();
    });
    if (this.answerSound === sound) this.answerSound = null;
    return true;
  }

  private cancelSpeech(): void {
    this.speechTurn += 1;
    speechSynthesis.cancel();
    try {
      this.answerSound?.stop();
    } catch {}
    this.answerSound = null;
  }

  private async confirmSpoken(
    transcript: string,
    heard: VoiceHeard,
  ): Promise<string> {
    const waiting = [...this.approvals.values()];
    const spoken = normalizeVoicePhrase(transcript);
    const conversationId = (
      waiting.find(({ phrase }) => normalizeVoicePhrase(phrase) === spoken) ??
      waiting[0]
    )?.conversationId;
    if (conversationId === undefined) return "That card is gone.";
    try {
      const answer = await controlAnswer(
        controlWrite(
          `/v1/control/organisations/${encodeURIComponent(this.organisationId)}/voice/confirmations/check`,
          "POST",
          {
            conversationId,
            transcript,
            transcriptionPath: heard.path,
            transcriptionEngine: heard.engine,
          },
        ),
      );
      const check = parseVoiceConfirmationCheck(answer.body);
      if (check === null)
        return this.sentences.refusal.transcription_unavailable;
      if (check.outcome === "refused") {
        this.epoch += 1;
        this.notify();
        return "That did not match. The card stays open.";
      }
      const approval = this.approvals.get(
        `${check.target.kind}:${check.target.id}`,
      );
      if (approval === undefined) return "That card is gone.";
      const end = await approval
        .approve()
        .catch(() => "That did not work. The card stays open.");
      if (end === null || typeof end !== "string") {
        this.changeTurn({ approval: "approved" });
        return end?.said ?? "Done.";
      }
      this.epoch += 1;
      this.notify();
      return end;
    } catch {
      return this.sentences.refusal.transcription_unavailable;
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private set(status: VoiceStatus): void {
    this.current = status;
    this.notify();
  }

  private path(): ChatTranscriptionPath {
    return this.transport?.nextPath ?? "workers_ai";
  }

  async turnOn(microphone: string | null): Promise<void> {
    rememberVoiceControl(this.organisationId, true);
    writeStored(MICROPHONE_KEY, microphone);
    await this.start(true);
  }

  get hostChoice(): ChatTranscriptionPath {
    return voiceHostChoice(this.organisationId);
  }

  chooseHost(host: ChatTranscriptionPath): void {
    rememberVoiceHost(this.organisationId, host);
    this.transport?.useHost(host);
  }

  chooseLanguage(language: Language): void {
    rememberVoiceLanguage(this.organisationId, language);
    this.transport?.useLanguage(language);
    this.notify();
  }

  async turnOff(): Promise<void> {
    rememberVoiceControl(this.organisationId, false);
    this.shutDown();
    this.set({ kind: "off" });
    await deleteVoiceModels();
  }

  close(): void {
    this.shutDown();
  }

  async resume(): Promise<void> {
    if (voiceControlIsOn(this.organisationId) && this.attempt === null)
      await this.start(false);
  }

  async tap(): Promise<void> {
    await this.audio?.resume();
  }

  private async takeLock(): Promise<(() => void) | null> {
    if (navigator.locks === undefined) return ignore;
    return new Promise((resolve) => {
      void navigator.locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
        if (lock === null) {
          resolve(null);
          return undefined;
        }
        return new Promise<void>((release) => resolve(() => release()));
      });
    });
  }

  private async holdScreen(): Promise<void> {
    try {
      const screenLock = (await navigator.wakeLock?.request("screen")) ?? null;
      if (this.stream === null) void screenLock?.release();
      else this.screenLock = screenLock;
    } catch {
      this.screenLock = null;
    }
  }

  private async start(asked: boolean): Promise<void> {
    this.attempt?.cancel();
    const attempt = new StartAttempt();
    this.attempt = attempt;
    this.generation += 1;
    this.set({ kind: "starting" });
    if (!this.speechUnlocked)
      document.addEventListener("click", this.unlockSpeech);
    const releaseLock = await this.takeLock();
    if (releaseLock === null) {
      if (!attempt.cancelled)
        this.set({ kind: "blocked", reason: "other_tab" });
      return;
    }
    if (!attempt.open(releaseLock)) return;
    const transport = new VoiceTransport(
      this.organisationId,
      deviceId(),
      voiceHostChoice(this.organisationId),
      this.voiceLanguage(),
      () => {
        this.refreshPath();
      },
    );
    const grant = await transport.start();
    if (!attempt.open(transport.stop.bind(transport))) return;
    this.transport = transport;
    if (grant === "voice_disabled") {
      this.shutDown();
      this.set({ kind: "blocked", reason: "voice_disabled", asked });
      return;
    }
    let stream: MediaStream;
    const silent = setTimeout(() => {
      void this.giveUpMicrophone(attempt);
    }, MICROPHONE_WAIT_MS);
    try {
      stream = await openVoiceMicrophone(chosenMicrophone());
    } catch {
      if (attempt.cancelled) return;
      this.shutDown();
      this.set({ kind: "blocked", reason: "microphone" });
      return;
    } finally {
      clearTimeout(silent);
    }
    if (!attempt.open(stopVoiceMicrophone.bind(null, stream))) return;
    this.stream = stream;
    try {
      await this.connect(attempt, stream);
    } catch {
      if (attempt.cancelled) return;
      this.shutDown();
      this.set({ kind: "blocked", reason: "failed" });
    }
  }

  private async giveUpMicrophone(attempt: StartAttempt): Promise<void> {
    const allowed = await microphoneIsAllowed();
    if (!allowed || attempt.cancelled || this.stream !== null) return;
    this.shutDown();
    this.set({ kind: "blocked", reason: "microphone_silent" });
  }

  private async connect(
    attempt: StartAttempt,
    stream: MediaStream,
  ): Promise<void> {
    const audio = newVoiceAudio();
    if (!attempt.open(closeVoiceAudio.bind(null, audio))) return;
    this.audio = audio;
    const capture = await connectVoiceMicrophone(audio, stream);
    if (attempt.cancelled) return;
    this.meter = voiceLevelMeter(audio, stream);
    const worker = newVoiceWorker();
    if (!attempt.open(worker.terminate.bind(worker))) return;
    this.worker = worker;
    await startVoiceWorker(worker, capture, (event) => {
      void this.acceptWorker(event);
    });
    if (attempt.cancelled) return;
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.giveUpTalk);
    void this.holdScreen();
    if (audio.state !== "running")
      await Promise.race([
        audio.resume().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, RESUME_WAIT_MS)),
      ]);
    if (attempt.cancelled) return;
    audio.addEventListener("statechange", this.onAudioState);
    this.set(
      audio.state === "running"
        ? { kind: "listening", path: this.path() }
        : { kind: "needs_tap" },
    );
  }

  private shutDown(): void {
    this.generation += 1;
    this.attempt?.cancel();
    this.attempt = null;
    document.removeEventListener("visibilitychange", this.onVisibility);
    document.removeEventListener("click", this.unlockSpeech);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.giveUpTalk);
    this.spendHold();
    this.transport = null;
    this.worker = null;
    this.stream = null;
    this.meter = null;
    this.audio?.removeEventListener("statechange", this.onAudioState);
    this.audio = null;
    void this.screenLock?.release();
    this.screenLock = null;
    this.cancelSpeech();
    void this.speaker?.close();
    this.speaker = null;
    this.speechUnlocked = false;
  }

  private refreshPath(): void {
    const status = this.current;
    if (
      status.kind === "listening" ||
      status.kind === "capturing" ||
      status.kind === "transcribing"
    )
      this.set({ ...status, path: this.path() });
    else this.notify();
  }

  private tone(frequency: number, repeat = 1): void {
    if (this.audio !== null) playVoiceTone(this.audio, frequency, repeat);
  }

  private listenAgain(): void {
    this.worker?.postMessage({ type: "listen" });
    if (this.stream === null) return;
    this.set(
      this.audio?.state === "running"
        ? { kind: "listening", path: this.path() }
        : { kind: "needs_tap" },
    );
    this.startHold();
  }

  private startHold(): void {
    if (
      !this.talking ||
      this.hold !== null ||
      this.current.kind !== "listening"
    )
      return;
    this.worker?.postMessage({ type: "hold_start" });
    this.hold = {
      started: false,
      timer: window.setTimeout(() => {
        if (this.hold !== null) this.hold.started = true;
        addVoiceCount("holds");
        this.lastStart = "hold";
        this.cancelSpeech();
        this.tone(880);
        this.set({ kind: "capturing", path: this.path(), hold: true });
      }, HOLD_MINIMUM_MS),
    };
  }

  private clearHold(): void {
    if (this.hold !== null) window.clearTimeout(this.hold.timer);
    this.hold = null;
  }

  readonly startTalk = (): void => {
    if (this.talking) return;
    this.talking = true;
    this.startHold();
  };

  readonly endTalk = (): "sent" | "too_short" | "idle" => {
    if (!this.talking || this.hold === null) {
      this.talking = false;
      return "idle";
    }
    if (!this.hold.started) {
      this.giveUpTalk();
      return "too_short";
    }
    this.spendHold();
    this.worker?.postMessage({ type: "hold_end" });
    this.set({ kind: "transcribing", path: this.path() });
    return "sent";
  };

  readonly giveUpTalk = (): void => {
    this.talking = false;
    if (this.hold === null) return;
    if (this.hold.started) this.tone(440, 2);
    this.clearHold();
    this.listenAgain();
  };

  private spendHold(): void {
    this.talking = false;
    this.clearHold();
  }

  private heardNothing(): void {
    this.tone(440, 2);
    if (this.lastStart === "hold") this.openTurn("", "none");
  }

  private async acceptWorker(event: VoiceWorkerEvent): Promise<void> {
    switch (event.type) {
      case "wake":
        if (this.hold !== null) return;
        addVoiceCount("wakes");
        this.lastStart = "wake";
        this.cancelSpeech();
        this.tone(880);
        this.set({ kind: "capturing", path: this.path(), hold: false });
        return;
      case "near_wake":
        addVoiceCount("nearWakes");
        return;
      case "no_speech":
        if (this.hold !== null) this.spendHold();
        if (this.lastStart === "wake") addVoiceCount("noCommand");
        this.heardNothing();
        this.listenAgain();
        return;
      case "captured":
        if (this.hold !== null) this.spendHold();
        this.tone(660);
        await this.transcribe(event.pcm);
        return;
      case "failed":
        this.shutDown();
        this.set({ kind: "blocked", reason: "failed" });
        return;
      case "ready":
        return;
    }
  }

  private async transcribe(pcm: Float32Array): Promise<void> {
    const transport = this.transport;
    if (transport === null) return;
    const generation = this.generation;
    transport.useLanguage(this.voiceLanguage());
    this.set({ kind: "transcribing", path: this.path() });
    const result = await transport.transcribe(
      encodeVoiceWav(pcm),
      pcm.length / VOICE_SAMPLE_RATE,
    );
    if (generation !== this.generation) return;
    if (result.kind === "refused") {
      this.openTurn("", "none");
      this.speak(this.sentences.refusal[result.code]);
      if (result.code === "voice_disabled") {
        this.shutDown();
        this.set({ kind: "blocked", reason: "voice_disabled", asked: true });
        return;
      }
    } else {
      const command = readVoiceCommand(result.text, transport.names);
      addVoiceHeard(result.heard, command.kind !== "empty");
      if (command.kind === "empty") {
        this.heardNothing();
      } else {
        const phrases = this.takesSpokenApprovals()
          ? [...this.approvals.values()].map((approval) => approval.phrase)
          : [];
        if (
          command.kind !== "stop" &&
          isVoiceConfirmationAttempt(command.text, phrases)
        ) {
          this.openTurn(command.text, "asked");
          const sentence = await this.confirmSpoken(command.text, result.heard);
          if (generation !== this.generation) return;
          this.speak(sentence);
        } else {
          this.openTurn(
            command.kind === "stop" ? result.text : command.text,
            "none",
          );
          this.holdAnnouncements();
          let sentence = await this.runShort(command);
          if (sentence === null) {
            this.releaseAnnouncements();
            sentence = await this.sink(command, result.heard);
          }
          if (generation !== this.generation) return;
          if (sentence !== null) this.speak(sentence);
        }
      }
    }
    this.listenAgain();
  }

  private async runShort(command: VoiceCommand): Promise<string | null> {
    if (command.kind !== "send") return null;
    const { text } = command;
    try {
      return await this.bench(
        readBenchCommand(text) ?? { kind: "sentence", text },
      );
    } catch {
      return this.sentences.didNotWork;
    }
  }

  speak(sentence: string): void {
    if (this.stream !== null) this.cancelSpeech();
    this.changeTurn({ said: sentence });
    this.utter(sentence);
    this.releaseAnnouncements();
  }

  speakPart(sentence: string): boolean {
    if (
      this.stream === null ||
      this.hold !== null ||
      this.current.kind === "capturing" ||
      this.current.kind === "transcribing"
    )
      return false;
    this.changeTurn({
      said: `${this.lastTurn?.said ?? ""} ${sentence}`.trim(),
    });
    this.utter(sentence);
    return true;
  }

  finishSpeech(sentence: string, whole: string): void {
    this.changeTurn({ said: whole });
    this.utter(sentence);
    this.releaseAnnouncements();
  }
}

function ignore(): void {}

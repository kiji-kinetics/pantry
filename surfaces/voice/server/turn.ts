import { isConversationId } from "@kiji-kinetics/control-api/ids";
import {
  keptVoiceText,
  mayBeHeard,
  takesSpokenYes,
  type OperationWords,
  type VoiceConfirmationTarget,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import {
  asksForCards,
  asksToUndo,
  soundsLikePhrase,
  spokenChoice,
  spokenYesOrNo,
  withoutWakePhrase,
} from "@kiji-kinetics/control-api/speech/phrase";
import {
  inOneBreath,
  numberedChoices,
  ON_YOUR_SCREEN,
  questionFor,
} from "@kiji-kinetics/control-api/speech/read-back";
import { speakable } from "@kiji-kinetics/control-api/speech/speakable";
import {
  OPERATION_CARD,
  parseVoiceTurnRequest,
  SPOKEN_CHOICES,
  type CardPlace,
  type VoiceTurnAnswer,
  type VoiceTurnRequest,
  type VoiceWait,
} from "@kiji-kinetics/control-api/speech/voice-turn";
import {
  authorizeOrganisationRequest,
  memberCapabilityIds,
  memberReader,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  answerAlreadyGiven,
  answerOperation,
  mayDecide,
  type OperationCardId,
} from "@kiji-kinetics/operations/answer";
import {
  hasOperationGrant,
  type AllowAnswer,
  type GateAnswer,
} from "@kiji-kinetics/operations/gate";
import type {
  Operation,
  OperationFact,
  OperationMember,
} from "@kiji-kinetics/operations/operation";
import {
  memberOf,
  PASSED_ON,
  pendingOperations,
  personContext,
  sharedScreenOperations,
  STOPPED,
  VALUES_CHANGED,
} from "@kiji-kinetics/operations/page";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import type { ReadRegistry } from "@kiji-kinetics/operations/read-registry";
import type { OperationRegistry } from "@kiji-kinetics/operations/registry";
import {
  decidingMember,
  heardByOf,
  spokenYesOf,
} from "@kiji-kinetics/operations/shared-screen";
import { undoLastStep } from "@kiji-kinetics/operations/undo";
import type { WaitingCardSource } from "@kiji-kinetics/operations/waiting-cards";
import {
  runForPerson,
  runSpokenOperation,
  runSpokenRead,
} from "@kiji-kinetics/operations/spoken-run";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { checkVoiceConfirmation, issueVoiceConfirmation } from "./confirmation";
import {
  pageRequests,
  type PagePress,
  type PageRequests,
  type RoutePage,
} from "./page-requests";
import { isVoiceTranscriptionEnabled } from "./store";
import {
  cardLabel,
  operationCard,
  pageCards,
  type SpokenCard,
} from "./waiting-cards";

type VoiceTurnRoute = Readonly<{
  kind: "voiceTurn";
  organisationIdRaw: string;
}>;

const PATH = /^\/v1\/control\/organisations\/([^/]+)\/voice\/turns$/u;

export function matchVoiceTurnRoute(pathname: string): VoiceTurnRoute | null {
  const match = PATH.exec(pathname);
  return match?.[1] === undefined
    ? null
    : { kind: "voiceTurn", organisationIdRaw: decodeURIComponent(match[1]) };
}

export type VoiceParts = Readonly<{
  operations: OperationRegistry<Env>;
  reads: ReadRegistry<Env>;
  cards: readonly WaitingCardSource<Env>[];
}>;

const MAX_BODY_BYTES = 32_768;

export async function handleVoiceTurnRoute(
  parts: VoiceParts,
  request: Request,
  env: Env,
  route: VoiceTurnRoute,
  routePage: RoutePage,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  if (
    !(await isVoiceTranscriptionEnabled(
      authorized.executionScope.database,
      authorized.organisationId,
    ))
  )
    return controlError("voice_disabled", 403);
  const context = personContext(request, env, authorized);
  if (context === null) return controlError("idempotency_key_invalid", 422);
  const body = parseVoiceTurnRequest(
    await readBoundedJsonRecord(request, MAX_BODY_BYTES),
  );
  if (body === null || !isConversationId(body.conversationId))
    return controlError("voice_turn_invalid", 400);
  const text = withoutWakePhrase(keptVoiceText(body.text, []));
  if (text === "")
    return controlJson({ ok: true, heard: false } satisfies VoiceTurnAnswer);
  return controlJson(
    (await new VoiceTurn(
      parts,
      env,
      authorized,
      context,
      {
        ...body,
        text,
        hearers: authorized.sharedScreen === null ? body.hearers : "shop",
      },
      pageRequests(routePage, request, route.organisationIdRaw),
    ).answer()) satisfies VoiceTurnAnswer,
  );
}

const WORDS = {
  sayToConfirm: {
    en: "To confirm, say: {phrase}.",
    ja: "確認するには「{phrase}」と言ってください。",
  },
  phraseMissed: {
    en: "That did not match. Nothing changed.",
    ja: "確認の言葉が合いませんでした。何も変更していません。",
  },
  sayToRefuse: {
    en: "To refuse it, say no.",
    ja: "断る場合は「いいえ」と言ってください。",
  },
  noCards: {
    en: "No card waits for you.",
    ja: "承認待ちのカードはありません。",
  },
  moreCards: {
    en: "Other cards are on the Today page.",
    ja: "ほかのカードは「今日」のページにあります。",
  },
  leftOpen: {
    en: "I did not do it. Nothing changed.",
    ja: "取りやめました。何も変更していません。",
  },
  onCard: {
    en: "Allow it on the card.",
    ja: "カードで許可してください。",
  },
  onToday: {
    en: "Answer it on the Today page.",
    ja: "「今日」のページで回答してください。",
  },
  onPhone: {
    en: "Finish it in Pantry on your phone.",
    ja: "スマートフォンのPantryで完了してください。",
  },
  otherPerson: {
    en: "An owner or an admin decides this. The card waits for them.",
    ja: "オーナーまたは管理者が決定します。カードで確認を待っています。",
  },
  closed: {
    en: "That card is closed already.",
    ja: "そのカードはすでに終了しています。",
  },
  whichOne: {
    en: "Which one? {options} Say the number.",
    ja: "どれですか？{options}番号で答えてください。",
  },
  noUndoLeft: {
    en: "You changed nothing in the last ten minutes.",
    ja: "直近10分間に変更した内容はありません。",
  },
  undoneAlready: {
    en: "The last change is undone already.",
    ja: "最後の変更はすでに元に戻しています。",
  },
  noUndo: {
    en: "The last change cannot be undone here. Use the page of the record.",
    ja: "最後の変更はここでは元に戻せません。対象のページで操作してください。",
  },
  notUnderstood: {
    en: "I did not understand the values. Nothing changed.",
    ja: "内容を聞き取れませんでした。何も変更していません。",
  },
  noRight: {
    en: "You do not have the right to do this. Nothing changed.",
    ja: "この操作をする権限がありません。何も変更していません。",
  },
  pressNeeded: {
    en: "A person must press for this. Do it in Pantry on your phone.",
    ja: "この操作は画面で行う必要があります。スマートフォンのPantryで操作してください。",
  },
  unavailable: {
    en: "Pantry could not do this now. Nothing changed. Try again in a moment.",
    ja: "現在実行できません。何も変更していません。少ししてからもう一度お試しください。",
  },
  unknown: {
    en: "Pantry does not know if this was done. Look at the page before you try again.",
    ja: "実行できたか確認できません。もう一度行う前に、ページで確認してください。",
  },
  notRead: {
    en: "Pantry could not read this now.",
    ja: "現在読み取れません。",
  },
  done: { en: "Done.", ja: "完了しました。" },
} as const satisfies Readonly<Record<string, OperationWords>>;

const PRESSED = {
  closed: WORDS.closed,
  not_taken: WORDS.onToday,
  sign_in: WORDS.onPhone,
  forbidden: WORDS.noRight,
  unavailable: WORDS.unavailable,
  unknown: WORDS.unknown,
} as const;

const AT_THE_CARD: Readonly<Record<CardPlace, OperationWords>> = {
  here: WORDS.onCard,
  today_page: WORDS.onToday,
  phone: WORDS.onPhone,
};

type Call = NonNullable<ReturnType<typeof personContext<Env>>>;
type Said = Readonly<{
  say: string;
  speech?: string;
  changed?: boolean;
  waiting?: VoiceWait | null;
}>;
type Staged = Readonly<{
  card: OperationCardId;
  facts: readonly OperationFact[];
  level: number;
  askerPersonId: string | null;
  role: Parameters<typeof mayDecide>[0]["role"];
}>;

class VoiceTurn {
  private readonly member: OperationMember;

  constructor(
    private readonly parts: VoiceParts,
    private readonly env: Env,
    private readonly authorized: AuthorizedOrganisationRequest,
    private readonly context: Call,
    private readonly turn: VoiceTurnRequest,
    private readonly page: PageRequests,
  ) {
    this.member = memberOf(authorized);
  }

  async answer(): Promise<VoiceTurnAnswer> {
    const said = await this.hear();
    return said === null
      ? { ok: true, heard: false }
      : {
          ok: true,
          heard: true,
          say: said.say,
          speech: speakable(said.speech ?? said.say, this.turn.language),
          changed: said.changed ?? false,
          waiting: said.waiting ?? null,
        };
  }

  private async hear(): Promise<Said | null> {
    const { text, waiting } = this.turn;
    const answered = waiting === null ? null : await this.answerWait(waiting);
    if (answered !== null) return answered;
    if (asksToUndo(text)) return this.undo();
    if (asksForCards(text)) return this.readCards();
    const step = await runSpokenOperation(
      this.parts.operations,
      text,
      this.call,
    );
    switch (step.kind) {
      case "answer":
        return this.sayAnswer(step.operation, step.answer, step.named);
      case "choose":
        return this.ask(step.operation, step.options);
      case "not_heard":
        return this.read();
      default:
        return assertNever(step);
    }
  }

  private get call() {
    return {
      actor: {
        kind: "person",
        member: this.member,
        through: "voice",
      } as const,
      context: this.context,
    };
  }

  private words(words: OperationWords, values: Record<string, string> = {}) {
    return Object.entries(values).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, () => value),
      words[this.turn.language],
    );
  }

  private join(...parts: readonly string[]): string {
    return inOneBreath(this.turn.language, ...parts);
  }

  private answerWait(waiting: VoiceWait): Promise<Said | null> {
    switch (waiting.kind) {
      case "card":
        return this.answerCard(waiting);
      case "cards":
        return this.chooseCard(waiting);
      case "choice":
        return this.answerChoice(waiting);
      default:
        return assertNever(waiting);
    }
  }

  private async answerCard(
    waiting: Variant<VoiceWait, "card">,
  ): Promise<Said | null> {
    const { text, askedLast } = this.turn;
    const reply = askedLast ? spokenYesOrNo(text) : null;
    if (reply === "no") return this.refuseCard(waiting);
    const { phrase } = waiting;
    if (phrase === null)
      return reply === "yes" ? { say: this.words(WORDS.onToday) } : null;
    if (reply === "yes") return this.askForPhrase(waiting);
    if (!soundsLikePhrase(text, [phrase])) return null;
    const { organisationId, executionScope } = this.authorized;
    const heard = await checkVoiceConfirmation(executionScope.database, {
      organisationId,
      userId: this.authorized.authenticated.session.userId,
      conversationId: this.turn.conversationId,
      transcript: text,
      transcriptionPath: this.turn.transcriptionPath,
      transcriptionEngine: this.turn.transcriptionEngine ?? null,
      now: this.context.now,
    });
    if (
      heard.outcome === "refused" ||
      heard.target.id !== phraseTarget(waiting).id
    ) {
      const again = await this.askForPhrase(waiting);
      return {
        ...again,
        say: this.join(this.words(WORDS.phraseMissed), again.say),
      };
    }
    return waiting.source === OPERATION_CARD
      ? this.allowOperation(waiting)
      : this.allowPageCard(waiting);
  }

  private async refuseCard(waiting: Variant<VoiceWait, "card">): Promise<Said> {
    if (waiting.source === OPERATION_CARD) {
      const { kind } = await this.decide(waiting, "refuse");
      return {
        say: this.words(kind === "denied" ? WORDS.leftOpen : WORDS.closed),
      };
    }
    const card = await this.findCard(waiting);
    if (card === null || card.page === null)
      return { say: this.words(WORDS.closed) };
    if (card.digest !== waiting.digest) return this.readChangedCard(card);
    const { kind } = await this.press(waiting, card.page.refuse);
    return {
      say: this.words(kind === "done" ? WORDS.leftOpen : PRESSED[kind]),
    };
  }

  private async allowOperation(
    waiting: Variant<VoiceWait, "card">,
  ): Promise<Said> {
    const answered = await this.decide(waiting, "allow");
    switch (answered.kind) {
      case "answered": {
        const { operation, answer } = answered;
        const given =
          answer.kind === "not_waiting"
            ? await answerAlreadyGiven(this.env, {
                scope: this.authorized.executionScope,
                member: this.member,
                card: { decisionId: waiting.id, digest: waiting.digest },
                now: this.context.now,
              })
            : null;
        return this.sayAnswer(operation, given ?? answer);
      }
      case "not_found":
      case "denied":
        return { say: this.words(WORDS.closed) };
      case "role":
      case "grant_required":
        return { say: this.words(WORDS.noRight) };
      case "phrase_refused":
      case "sign_in_required":
        return { say: this.words(WORDS.onPhone) };
      default:
        return assertNever(answered);
    }
  }

  private async allowPageCard(
    waiting: Variant<VoiceWait, "card">,
  ): Promise<Said> {
    const card = await this.findCard(waiting);
    const allow = card?.page?.allow ?? null;
    if (card === null || allow === null)
      return { say: this.words(WORDS.closed) };
    if (card.digest !== waiting.digest) return this.readChangedCard(card);
    if (!takesSpokenYes(card.spokenYes, this.turn.hearers))
      return { say: this.words(WORDS.onPhone) };
    const { kind } = await this.press(waiting, allow);
    return kind === "done"
      ? { say: this.words(allow.done), changed: true }
      : { say: this.words(PRESSED[kind]), changed: kind === "unknown" };
  }

  private async readChangedCard(card: SpokenCard): Promise<Said> {
    return this.afterChange(await this.readCard(card));
  }

  private afterChange(asked: Said): Said {
    const changed = this.words(VALUES_CHANGED);
    return {
      ...asked,
      say: this.join(changed, asked.say),
      speech: this.join(changed, asked.speech ?? asked.say),
    };
  }

  private async press(
    waiting: Pick<SpokenCard, "source" | "id">,
    request: PagePress,
  ): Promise<Readonly<{ kind: "done" | keyof typeof PRESSED }>> {
    const { kind } = await this.page.press(request);
    if (kind !== "not_taken") return { kind };
    const card = await this.findCard(waiting);
    return { kind: card === null ? "closed" : kind };
  }

  private get readContext(): ReadContext<Env> {
    const reader = memberReader(this.authorized);
    return {
      env: this.env,
      scope: this.authorized.executionScope,
      member: this.authorized.membership,
      accountAuthority: reader.accountAuthority,
      now: this.context.now,
      agentCapabilities: () => memberCapabilityIds(reader),
    };
  }

  private async cards(source?: string): ReturnType<typeof pageCards> {
    const { sharedScreen } = this.authorized;
    const reader = memberReader(this.authorized);
    const wants = (kind: string) => source === undefined || source === kind;
    const [operations, pages] = await Promise.all([
      !wants(OPERATION_CARD)
        ? []
        : sharedScreen === null
          ? pendingOperations(reader)
          : sharedScreenOperations(reader, sharedScreen).then(
              ({ decisions }) => decisions,
            ),
      sharedScreen === null
        ? pageCards(
            this.parts.cards.filter(({ kind }) => wants(kind)),
            this.readContext,
            this.page.read,
          )
        : { cards: [], more: false },
    ]);
    return {
      cards: [...operations.map(operationCard), ...pages.cards],
      more: pages.more,
    };
  }

  private async findCard({
    source,
    id,
  }: Pick<SpokenCard, "source" | "id">): Promise<SpokenCard | null> {
    const { cards } = await this.cards(source);
    return cards.find((card) => card.id === id) ?? null;
  }

  private async readCards(): Promise<Said> {
    const { cards, more } = await this.cards();
    const [only] = cards;
    if (only === undefined)
      return { say: this.words(more ? WORDS.moreCards : WORDS.noCards) };
    const shown = cards.slice(0, SPOKEN_CHOICES);
    const rest =
      more || cards.length > shown.length ? [this.words(WORDS.moreCards)] : [];
    if (cards.length === 1) {
      const { say, speech = say, waiting } = await this.readCard(only);
      return {
        say: this.join(...rest, say),
        speech: this.join(...rest, speech),
        waiting,
      };
    }
    const list = (hearers: VoiceHearers) =>
      this.join(
        this.words(WORDS.whichOne, {
          options: numberedChoices(
            this.turn.language,
            shown.map((card) => cardLabel(card, hearers, this.turn.language)),
          ),
        }),
        ...rest,
      );
    return {
      say: list("person"),
      speech: list(this.turn.hearers),
      waiting: {
        kind: "cards",
        cards: shown.map(({ source, id }) => ({ source, id })),
      },
    };
  }

  private async chooseCard(
    waiting: Variant<VoiceWait, "cards">,
  ): Promise<Said | null> {
    const reply = this.replyToChoice();
    if (reply === "no") return { say: this.words(WORDS.leftOpen) };
    const chosen = waiting.cards[reply ?? -1];
    if (chosen === undefined) return null;
    const card = await this.findCard(chosen);
    return card === null
      ? { say: this.words(WORDS.closed) }
      : this.readCard(card);
  }

  private async readCard(card: SpokenCard): Promise<Said> {
    const next = await this.offer(
      card,
      card.level === 4 || this.turn.cards === "phone"
        ? WORDS.onPhone
        : WORDS.onToday,
    );
    return this.questionWith(card, {
      say: this.join(
        next.say,
        ...(next.waiting === null ? [] : [this.words(WORDS.sayToRefuse)]),
      ),
      waiting: next.waiting,
    });
  }

  private questionWith(
    card: Parameters<typeof questionFor>[0],
    next: Readonly<{ say: string; waiting: VoiceWait | null }>,
  ): Said {
    const { hearers, language } = this.turn;
    return {
      say: this.join(questionFor(card, "person", language), next.say),
      speech: this.join(questionFor(card, hearers, language), next.say),
      waiting: next.waiting,
    };
  }

  private async offer(
    {
      source,
      id,
      digest,
      spokenYes,
      heardBy,
    }: Pick<SpokenCard, "source" | "id" | "digest" | "spokenYes" | "heardBy">,
    elsewhere: OperationWords,
  ): Promise<Readonly<{ say: string; waiting: VoiceWait | null }>> {
    const { hearers } = this.turn;
    const card = { kind: "card" as const, source, id, digest };
    if (!takesSpokenYes(spokenYes, hearers))
      return {
        say: this.words(elsewhere),
        waiting:
          source !== OPERATION_CARD && mayBeHeard(heardBy, hearers)
            ? { ...card, phrase: null }
            : null,
      };
    return this.askForPhrase(card);
  }

  private async askForPhrase({
    source,
    id,
    digest,
  }: Pick<SpokenCard, "source" | "id" | "digest">): Promise<
    Readonly<{ say: string; waiting: Variant<VoiceWait, "card"> }>
  > {
    const { phrase } = await issueVoiceConfirmation(
      this.authorized.executionScope.database,
      {
        organisationId: this.authorized.organisationId,
        userId: this.authorized.authenticated.session.userId,
        conversationId: this.turn.conversationId,
        target: phraseTarget({ source, id, digest }),
        language: this.turn.language,
        now: this.context.now,
      },
    );
    return {
      say: this.words(WORDS.sayToConfirm, { phrase }),
      waiting: { kind: "card", source, id, digest, phrase },
    };
  }

  private decide(
    { id, digest }: Pick<SpokenCard, "id" | "digest">,
    answer: "allow" | "refuse",
  ) {
    return answerOperation(this.env, {
      scope: this.authorized.executionScope,
      organisationId: this.authorized.organisationId,
      member: this.member,
      card: { decisionId: id, digest },
      answer,
      factor: { kind: "phrase", hearers: this.turn.hearers },
      signIn: null,
      now: this.context.now,
    });
  }

  private async answerChoice(
    waiting: Variant<VoiceWait, "choice">,
  ): Promise<Said | null> {
    const reply = this.replyToChoice();
    if (reply === "no") return { say: this.words(WORDS.leftOpen) };
    const option = waiting.options[reply ?? -1];
    const operation = this.parts.operations.find(waiting.operation);
    if (option === undefined || operation === null || operation.spoken === null)
      return null;
    return this.sayAnswer(
      operation,
      await runForPerson(operation, option.input, this.call),
      option.label,
    );
  }

  private replyToChoice(): "no" | number | null {
    const { text, askedLast } = this.turn;
    if (!askedLast) return null;
    return spokenYesOrNo(text) === "no" ? "no" : spokenChoice(text);
  }

  private ask(
    operation: Operation<Env>,
    options: Readonly<Variant<VoiceWait, "choice">["options"]>,
  ): Said {
    const whichOne = (choices: string) =>
      this.words(WORDS.whichOne, { options: choices });
    const say = whichOne(
      numberedChoices(
        this.turn.language,
        options.map(({ label }) => label),
      ),
    );
    return {
      say,
      speech: this.mayHear(operation)
        ? say
        : whichOne(this.words(ON_YOUR_SCREEN)),
      waiting: {
        kind: "choice",
        operation: operation.id,
        options: [...options],
      },
    };
  }

  private async undo(): Promise<Said> {
    const step = await undoLastStep(this.env, {
      scope: this.authorized.executionScope,
      organisationId: this.authorized.organisationId,
      member: this.member,
      now: this.context.now,
      key: this.context.key,
    });
    switch (step.kind) {
      case "none":
        return { say: this.words(WORDS.noUndoLeft) };
      case "undone":
        return { say: this.words(WORDS.undoneAlready) };
      case "final":
        return { say: this.words(WORDS.noUndo) };
      case "undo":
        return this.sayAnswer(step.operation, step.answer);
      default:
        return assertNever(step);
    }
  }

  private async read(): Promise<Said | null> {
    if (this.authorized.sharedScreen !== null) return null;
    const heard = await runSpokenRead(
      this.parts.reads,
      this.turn.text,
      this.readContext,
      this.turn.hearers,
    );
    const spoken = heard?.read.spoken ?? null;
    if (heard === null || spoken === null) return null;
    const { answer } = heard;
    switch (answer.kind) {
      case "found":
        return { say: spoken.say[this.turn.language](answer.view) };
      case "forbidden":
        return {
          say: this.words(
            answer.because === "flow" ? ON_YOUR_SCREEN : WORDS.noRight,
          ),
        };
      case "closed":
        return { say: this.words(WORDS.noRight) };
      case "missing":
      case "invalid":
      case "unavailable":
        return { say: this.words(WORDS.notRead) };
      default:
        return assertNever(answer);
    }
  }

  private async sayAnswer(
    operation: Operation<Env>,
    answer: GateAnswer | AllowAnswer,
    named?: string,
  ): Promise<Said> {
    switch (answer.kind) {
      case "done": {
        const said = operation.say[this.turn.language](
          answer.outcome,
          answer.input,
        );
        const say =
          named === undefined
            ? said
            : this.turn.language === "ja"
              ? `${named}：${said}`
              : `${named}: ${said}`;
        return {
          say,
          speech: this.mayHear(operation)
            ? say
            : this.join(this.words(WORDS.done), this.words(ON_YOUR_SCREEN)),
          changed:
            !isRecord(answer.outcome) || answer.outcome.changed !== false,
        };
      }
      case "staged":
        return this.readBack(operation, { ...answer, card: answer });
      case "values_changed": {
        const { decision } = answer;
        return this.afterChange(
          await this.readBack(operation, { ...decision, card: decision }),
        );
      }
      case "refused": {
        const refusal = operation.refusals[answer.code];
        if (refusal === undefined)
          throw new Error(`${operation.id} has no words for ${answer.code}`);
        return { say: this.words(refusal.words) };
      }
      case "stopped":
        return { say: this.words(STOPPED[answer.because]) };
      case "passed_on":
        return { say: this.words(PASSED_ON) };
      case "invalid":
        return { say: this.words(WORDS.notUnderstood) };
      case "forbidden":
        return {
          say: this.words(
            answer.because === "human_only" ? WORDS.pressNeeded : WORDS.noRight,
          ),
        };
      case "not_waiting":
        return { say: this.words(WORDS.closed) };
      case "conflict":
      case "unavailable":
      case "not_checked":
        return { say: this.words(WORDS.unavailable) };
      case "unknown":
        return { say: this.words(WORDS.unknown) };
      default:
        return assertNever(answer);
    }
  }

  private mayHear(operation: Operation<Env>): boolean {
    return mayBeHeard(heardByOf(operation), this.turn.hearers);
  }

  private async readBack(
    operation: Operation<Env>,
    staged: Staged,
  ): Promise<Said> {
    return this.questionWith(
      {
        title: operation.title,
        facts: staged.facts,
        heardBy: heardByOf(operation),
      },
      await this.howToAnswer(operation, staged),
    );
  }

  private async howToAnswer(
    operation: Operation<Env>,
    { card, level, askerPersonId, role }: Staged,
  ): Promise<Readonly<{ say: string; waiting: VoiceWait | null }>> {
    const { executionScope, sharedScreen } = this.authorized;
    const staged = { level: level as 1 | 2 | 3 | 4, askerPersonId, role };
    const decider = decidingMember(operation, staged, this.member);
    if (decider === null || !mayDecide(staged, decider))
      return {
        say: this.words(
          sharedScreen !== null && askerPersonId !== null
            ? WORDS.onPhone
            : WORDS.otherPerson,
        ),
        waiting: null,
      };
    if (!(await hasOperationGrant(operation, executionScope, decider)))
      return { say: this.words(WORDS.noRight), waiting: null };
    return this.offer(
      {
        source: OPERATION_CARD,
        id: card.decisionId,
        digest: card.digest,
        spokenYes: spokenYesOf(operation, level),
        heardBy: heardByOf(operation),
      },
      level === 4 && this.turn.cards === "here"
        ? WORDS.onPhone
        : AT_THE_CARD[this.turn.cards],
    );
  }
}

function phraseTarget({
  source,
  id,
  digest,
}: Pick<SpokenCard, "source" | "id" | "digest">): VoiceConfirmationTarget {
  const card = `${id}.${digest}`;
  return {
    kind: "operation",
    id: source === OPERATION_CARD ? card : `${source}:${card}`,
  };
}

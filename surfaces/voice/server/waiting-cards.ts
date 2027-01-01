import {
  factTexts,
  mayBeHeard,
  type OperationWords,
  type PendingOperation,
  type PendingOperationFact,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import {
  HEARD_TEXT_MAX,
  nameForSpeech,
} from "@kiji-kinetics/control-api/speech/names";
import { ON_SCREEN } from "@kiji-kinetics/control-api/speech/read-back";
import { OPERATION_CARD } from "@kiji-kinetics/control-api/speech/voice-turn";
import { digestCanonical } from "@kiji-kinetics/authority/policy/information-flow/digest";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import type {
  ReadPage,
  WaitingCard,
  WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";
import { errorMessage } from "@kiji-kinetics/std";

export type SpokenCard = Readonly<{
  source: string;
  id: string;
  digest: string;
  title: OperationWords;
  facts: readonly PendingOperationFact[];
  level: 1 | 2 | 3 | 4;
  heardBy: VoiceHearers;
  spokenYes: VoiceHearers | null;
  page: Pick<WaitingCard, "allow" | "refuse"> | null;
}>;

type SpokenCards = Readonly<{
  cards: readonly SpokenCard[];
  more: boolean;
}>;

export function operationCard(card: PendingOperation): SpokenCard {
  return {
    source: OPERATION_CARD,
    id: card.id,
    digest: card.digest,
    title: card.title,
    facts: card.facts,
    level: card.level,
    heardBy: card.heardBy,
    spokenYes: card.spokenYes,
    page: null,
  };
}

async function pageCard(
  source: string,
  card: WaitingCard,
): Promise<SpokenCard> {
  const { id, version, title, facts, level, heardBy, allow, refuse } = card;
  const heard = facts.every(
    ({ after }) => typeof after !== "string" || after.length <= HEARD_TEXT_MAX,
  );
  return {
    source,
    id,
    digest: await digestCanonical({ id, version, title, facts }),
    title,
    facts: facts.map((fact) =>
      typeof fact.after === "string" && fact.after.length > HEARD_TEXT_MAX
        ? { ...fact, after: ON_SCREEN }
        : fact,
    ),
    level,
    heardBy,
    spokenYes:
      allow === null || !heard || level === 4
        ? null
        : level === 3
          ? "person"
          : heardBy,
    page: { allow, refuse },
  };
}

export async function pageCards(
  sources: readonly WaitingCardSource<Env>[],
  context: ReadContext<Env>,
  page: ReadPage,
): Promise<SpokenCards> {
  const found = await Promise.all(
    sources.map(async (source) => {
      try {
        const { cards, more } = await source.read(context, page);
        return {
          cards: await Promise.all(
            cards.map((card) => pageCard(source.kind, card)),
          ),
          more,
        };
      } catch (error) {
        traceWarn("voice.waiting_cards_not_read", {
          requestId: newRequestId(),
          organisationId: context.scope.organisationId,
          source: source.kind,
          error: errorMessage(error),
        });
        return { cards: [], more: true };
      }
    }),
  );
  return {
    cards: found.flatMap(({ cards }) => cards),
    more: found.some(({ more }) => more),
  };
}

export function cardLabel(
  { title, facts, heardBy }: SpokenCard,
  hearers: VoiceHearers,
  language: keyof OperationWords,
): string {
  const [first] = facts;
  if (first === undefined || !mayBeHeard(heardBy, hearers))
    return title[language];
  const to = nameForSpeech(factTexts(first, language).to);
  if (to === null) return title[language];
  return language === "ja" ? `${title.ja}、${to}` : `${title.en}, ${to}`;
}

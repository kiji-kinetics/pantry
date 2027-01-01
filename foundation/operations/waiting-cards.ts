import type {
  OperationWords,
  PendingOperationFact,
  VoiceHearers,
} from "@kiji-kinetics/control-api";
import type { ReadContext } from "./read";

const WAITING_CARDS_READ = 5;

export type PageRequest = Readonly<{
  path: string;
  body: Readonly<Record<string, unknown>>;
}>;

export type WaitingCard = Readonly<{
  id: string;
  version: number;
  title: OperationWords;
  facts: readonly PendingOperationFact[];
  level: 1 | 2 | 3 | 4;
  heardBy: VoiceHearers;
  allow:
    | (PageRequest &
        Readonly<{
          done: OperationWords;
          isDone?: (answer: Readonly<Record<string, unknown>>) => boolean;
        }>)
    | null;
  refuse: PageRequest;
}>;

export type ReadPage = <View>(
  path: string,
  parse: (raw: unknown) => View,
) => Promise<View | null>;

type WaitingCards = Readonly<{
  cards: readonly WaitingCard[];
  more: boolean;
}>;

export type WaitingCardSource<Bindings> = Readonly<{
  kind: string;
  read: (
    context: ReadContext<Bindings>,
    page: ReadPage,
  ) => Promise<WaitingCards>;
}>;

export const NO_CARDS: WaitingCards = { cards: [], more: false };

export function allCards(cards: readonly WaitingCard[]): WaitingCards {
  return { cards, more: false };
}

export async function firstCards<Waiting>(
  waiting: readonly Waiting[],
  read: (each: Waiting) => Promise<WaitingCard | null>,
): Promise<WaitingCards> {
  const found = await Promise.all(
    waiting.slice(0, WAITING_CARDS_READ).map(read),
  );
  const cards = found.filter((card) => card !== null);
  return { cards, more: cards.length < waiting.length };
}

export const SAID_NO = "A person said no by voice.";

export function cardFact(
  label: OperationWords,
  after: PendingOperationFact["after"],
  written?: "written",
): readonly PendingOperationFact[] {
  return after === null || after === ""
    ? []
    : [
        {
          label,
          before: null,
          after,
          ...(written === undefined ? {} : { written: true as const }),
        },
      ];
}

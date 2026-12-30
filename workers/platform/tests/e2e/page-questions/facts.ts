import type { PortalPage } from "@kiji-kinetics/control-api";

export type PageQuestion = Readonly<{
  question: string;
  facts: readonly RegExp[];
}>;

type PageQuestions = readonly [PageQuestion, PageQuestion, PageQuestion];

export type QuestionsOfPages = Readonly<
  Partial<Record<PortalPage, PageQuestions>>
>;

export function ask(
  question: string,
  ...facts: readonly RegExp[]
): PageQuestion {
  return { question, facts };
}

export function plainText(answer: string): string {
  return answer
    .normalize("NFKC")
    .replace(/(?<=\d),(?=\d)/gu, "")
    .replace(/[*`_]/gu, "");
}

export function amount(value: number): RegExp {
  return new RegExp(
    `(?<![\\d.])${String(value).replace(".", "\\.")}(?!\\d|\\.\\d)`,
    "u",
  );
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "June?",
  "July?",
  "Aug",
  "Sept?",
  "Oct",
  "Nov",
  "Dec",
];

export function onDay(day: string): RegExp {
  const [month, date] = [Number(day.slice(5, 7)), Number(day.slice(8, 10))];
  const name = `${MONTHS[month - 1] ?? ""}[a-z]*\\.?`;
  return new RegExp(
    [
      day,
      `${name} ${String(date)}(?!\\d)`,
      `(?<!\\d)${String(date)}(?:st|nd|rd|th)?(?: of)? ${name}`,
      `(?<!\\d)${String(month)}月${String(date)}日`,
      `(?<!\\d)0?${String(month)}/0?${String(date)}(?!\\d)`,
    ].join("|"),
    "iu",
  );
}

export function atHour(hour: number): RegExp {
  const half = hour % 12 === 0 ? 12 : hour % 12;
  const [mark, words] = hour < 12 ? ["a", "午前"] : ["p", "午後"];
  return new RegExp(
    [
      `(?<!\\d)0?${String(hour)}:00`,
      `(?<!\\d)${String(hour)}時`,
      `(?<!\\d)${String(half)}(?::00)? ?${mark}\\.?m`,
      `${words}${String(half)}時`,
    ].join("|"),
    "iu",
  );
}

export const NO =
  /\bno\b|\bnot\b|n['’]t\b|\bnone\b|\bnever\b|\boff\b|\bcannot\b|\bwithout\b|いいえ|ません|ない|なし|未|オフ|無効/iu;

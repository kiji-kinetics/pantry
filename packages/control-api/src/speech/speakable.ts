import type { Language } from "@kiji-kinetics/std/language";

type Reader = Readonly<{
  pattern: RegExp;
  read: Readonly<
    Record<Language, (match: readonly string[], now: Date) => string>
  >;
}>;

const CURRENCY: Readonly<
  Record<string, Readonly<{ en: readonly [string, string]; ja: string }>>
> = {
  "¥": { en: ["yen", "yen"], ja: "円" },
  "￥": { en: ["yen", "yen"], ja: "円" },
  $: { en: ["dollar", "dollars"], ja: "ドル" },
  "₩": { en: ["won", "won"], ja: "ウォン" },
  "฿": { en: ["baht", "baht"], ja: "バーツ" },
  "€": { en: ["euro", "euros"], ja: "ユーロ" },
  "£": { en: ["pound", "pounds"], ja: "ポンド" },
};

const UNITS: Readonly<
  Record<string, Readonly<{ en: readonly [string, string]; ja: string }>>
> = {
  kg: { en: ["kilogram", "kilograms"], ja: "キログラム" },
  g: { en: ["gram", "grams"], ja: "グラム" },
  ml: { en: ["milliliter", "milliliters"], ja: "ミリリットル" },
  l: { en: ["liter", "liters"], ja: "リットル" },
  "°c": { en: ["degree", "degrees"], ja: "度" },
  "℃": { en: ["degree", "degrees"], ja: "度" },
  "%": { en: ["percent", "percent"], ja: "パーセント" },
};

function counted(
  amount: string,
  [one, more]: readonly [string, string],
): string {
  return `${amount} ${Number(amount.replaceAll(",", "")) === 1 ? one : more}`;
}

const NUMBER = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?";
const CLOCK = "([01]?\\d|2[0-4]):([0-5]\\d)";
const DATE = "(\\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])";

function englishClock(hour: string, minute: string): string {
  const hours = Number(hour);
  const part = hours % 24 < 12 ? "AM" : "PM";
  const shown = hours % 12 === 0 ? 12 : hours % 12;
  return minute === "00"
    ? `${String(shown)} ${part}`
    : `${String(shown)}:${minute} ${part}`;
}

function japaneseClock(hour: string, minute: string): string {
  return minute === "00"
    ? `${String(Number(hour))}時`
    : `${String(Number(hour))}時${String(Number(minute))}分`;
}

function spokenDate(
  language: Language,
  [year = "", month = "", day = ""]: readonly string[],
  now: Date,
): string {
  const date = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  return new Intl.DateTimeFormat(language === "ja" ? "ja-JP" : "en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    weekday: "long",
    ...(Number(year) === now.getUTCFullYear() ? {} : { year: "numeric" }),
  })
    .format(date)
    .replace(/[（(](.+?)[）)]/u, "$1");
}

const READERS: readonly Reader[] = [
  {
    pattern: /https?:\/\/\S+/gu,
    read: { en: () => "a link", ja: () => "リンク" },
  },
  {
    pattern: /([\w.%+-]+)@([\w-]+(?:\.[\w-]+)+)/gu,
    read: {
      en: ([, person = "", place = ""]) =>
        `${person.replaceAll(".", " dot ")} at ${place.replaceAll(".", " dot ")}`,
      ja: ([, person = "", place = ""]) =>
        `${person.replaceAll(".", "ドット")}アットマーク${place.replaceAll(".", "ドット")}`,
    },
  },
  {
    pattern: /\+(\d{8,15})(?!\d)/gu,
    read: {
      en: ([, digits = ""]) => `plus ${[...digits].join(" ")}`,
      ja: ([, digits = ""]) => `プラス ${[...digits].join(" ")}`,
    },
  },
  {
    pattern: new RegExp(
      `${DATE}T${CLOCK}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:\\d{2})?`,
      "gu",
    ),
    read: {
      en: (match, now) =>
        `${spokenDate("en", match.slice(1, 4), now)} at ${englishClock(match[4] ?? "", match[5] ?? "")}`,
      ja: (match, now) =>
        `${spokenDate("ja", match.slice(1, 4), now)}${japaneseClock(match[4] ?? "", match[5] ?? "")}`,
    },
  },
  {
    pattern: new RegExp(`(?<!\\d)${DATE}(?!\\d)`, "gu"),
    read: {
      en: (match, now) => spokenDate("en", match.slice(1, 4), now),
      ja: (match, now) => spokenDate("ja", match.slice(1, 4), now),
    },
  },
  {
    pattern: /(?<![\d-])(\d{4})-(0[1-9]|1[0-2])(?![\d-])/gu,
    read: {
      en: ([, year = "", month = ""]) =>
        new Intl.DateTimeFormat("en-US", {
          timeZone: "UTC",
          month: "long",
          year: "numeric",
        }).format(new Date(`${year}-${month}-01T00:00:00.000Z`)),
      ja: ([, year = "", month = ""]) => `${year}年${String(Number(month))}月`,
    },
  },
  {
    pattern: new RegExp(
      `(?<![\\d:])${CLOCK}\\s*[–—~〜-]\\s*${CLOCK}(?![\\d:])`,
      "gu",
    ),
    read: {
      en: ([, fromHour = "", from = "", toHour = "", to = ""]) =>
        `${englishClock(fromHour, from)} to ${englishClock(toHour, to)}`,
      ja: ([, fromHour = "", from = "", toHour = "", to = ""]) =>
        `${japaneseClock(fromHour, from)}から${japaneseClock(toHour, to)}`,
    },
  },
  {
    pattern: new RegExp(`(?<![\\d:])${CLOCK}(?![\\d:]|\\s*[AaPp][Mm])`, "gu"),
    read: {
      en: ([, hour = "", minute = ""]) => englishClock(hour, minute),
      ja: ([, hour = "", minute = ""]) => japaneseClock(hour, minute),
    },
  },
  {
    pattern: new RegExp(`(-)?[A-Z]{0,2}([¥￥$₩฿€£])\\s?(${NUMBER})`, "gu"),
    read: {
      en: ([, minus, sign = "", amount = ""]) =>
        `${minus === undefined ? "" : "minus "}${counted(wholeAmount(amount), CURRENCY[sign]?.en ?? ["", ""])}`,
      ja: ([, minus, sign = "", amount = ""]) =>
        `${minus === undefined ? "" : "マイナス"}${wholeAmount(amount)}${CURRENCY[sign]?.ja ?? ""}`,
    },
  },
  {
    pattern: new RegExp(
      `(${NUMBER})\\s?(kg|ml|°C|℃|%|g|l|L)(?![\\p{L}\\p{N}])`,
      "gu",
    ),
    read: {
      en: ([, amount = "", unit = ""]) =>
        counted(amount, UNITS[unit.toLowerCase()]?.en ?? [unit, unit]),
      ja: ([, amount = "", unit = ""]) =>
        `${amount}${UNITS[unit.toLowerCase()]?.ja ?? unit}`,
    },
  },
  {
    pattern: /(?<![\p{L}\p{N}])([A-Z])-?(\d{2,4})(?![\p{L}\p{N}])/gu,
    read: {
      en: ([, letter = "", digits = ""]) => [letter, ...digits].join(" "),
      ja: ([, letter = "", digits = ""]) => `${letter}${digits}`,
    },
  },
  {
    pattern: /(\d+)\s*[×x]\s*(?=\S)/gu,
    read: {
      en: ([, count = ""]) => `${count} `,
      ja: ([, count = ""]) => `${count}点の`,
    },
  },
  {
    pattern: /\s*(?:→|->)\s*/gu,
    read: { en: () => " to ", ja: () => "から" },
  },
  { pattern: /\s*&\s*/gu, read: { en: () => " and ", ja: () => "と" } },
  { pattern: /\s*·\s*/gu, read: { en: () => ", ", ja: () => "、" } },
];

function wholeAmount(amount: string): string {
  return amount.replace(/\.0+$/u, "");
}

export function speakable(
  text: string,
  language: Language,
  now = new Date(),
): string {
  return READERS.reduce(
    (spoken, { pattern, read }) =>
      spoken.replace(pattern, (...match: unknown[]) =>
        read[language](
          match.slice(
            0,
            match.findIndex((part) => typeof part === "number"),
          ) as string[],
          now,
        ),
      ),
    text,
  )
    .replace(/ {2,}/gu, " ")
    .trim();
}

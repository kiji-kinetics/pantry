import { KANJI_NUMBER, kanjiNumber } from "./japanese.ts";

const SMALL: readonly string[] = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS: readonly string[] = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

const DIGITS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/u;
const KANJI = new RegExp(`^(?:${KANJI_NUMBER}|[\\d]|万)+$`, "u");

function heardNumber(text: string): number | null {
  const spoken = text.normalize("NFKC").trim().toLowerCase();
  if (spoken === "") return null;
  if (DIGITS.test(spoken)) return Number(spoken.replaceAll(",", ""));
  const half = /^(.+?)(?: and a half|半)$/u.exec(spoken);
  if (half?.[1] !== undefined) {
    const whole = heardNumber(half[1]);
    return whole === null ? null : whole + 0.5;
  }
  if (KANJI.test(spoken)) return kanjiNumber(spoken);
  return englishNumber(spoken.split(/[\s-]+/u));
}

function englishNumber(words: readonly string[]): number | null {
  let total = 0;
  let part = 0;
  let counted = false;
  for (const word of words) {
    if (word === "and" && counted) continue;
    const small = word === "a" ? 1 : SMALL.indexOf(word);
    const ten = TENS.indexOf(word);
    if (small >= 0) part += small;
    else if (ten > 0) part += ten * 10;
    else if (word === "dozen") part = (part || 1) * 12;
    else if (word === "hundred") part = (part || 1) * 100;
    else if (word === "thousand") {
      total += (part || 1) * 1000;
      part = 0;
    } else if (DIGITS.test(word)) part += Number(word.replaceAll(",", ""));
    else return null;
    counted = true;
  }
  return counted ? total + part : null;
}

const CURRENCY_WORDS: readonly Readonly<{
  words: RegExp;
  currencies: readonly string[];
}>[] = [
  { words: /^(?:yen|円|¥|jpy)$/u, currencies: ["JPY"] },
  {
    words: /^(?:dollars?|ドル|\$)$/u,
    currencies: ["USD", "AUD", "NZD", "SGD", "HKD", "TWD", "CAD"],
  },
  { words: /^(?:won|ウォン|₩)$/u, currencies: ["KRW"] },
  { words: /^(?:baht|バーツ|฿)$/u, currencies: ["THB"] },
  { words: /^(?:ringgit|リンギット)$/u, currencies: ["MYR"] },
  { words: /^(?:euros?|ユーロ|€)$/u, currencies: ["EUR"] },
  { words: /^(?:pounds?|ポンド|£)$/u, currencies: ["GBP"] },
];
const MONEY =
  /^([¥$₩฿€£])?\s*(.+?)\s*([a-z]+|円|ドル|ウォン|バーツ|リンギット|ユーロ|ポンド)?$/u;

function currencyDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

export function heardMoney(text: string, currency: string): number | null {
  const spoken = text.normalize("NFKC").trim().toLowerCase();
  const plain = heardNumber(spoken);
  const match = plain === null ? MONEY.exec(spoken) : null;
  const amount = plain ?? heardNumber(match?.[2] ?? "");
  if (amount === null) return null;
  for (const unit of [match?.[1], match?.[3]])
    if (
      unit !== undefined &&
      !CURRENCY_WORDS.some(
        ({ words, currencies }) =>
          words.test(unit) && currencies.includes(currency),
      )
    )
      return null;
  const minor = amount * 10 ** currencyDigits(currency);
  return Number.isInteger(Math.round(minor * 1e6) / 1e6)
    ? Math.round(minor)
    : null;
}

type SpokenUnit = "each" | "gram" | "kilogram" | "milliliter" | "liter";

const UNITS: readonly Readonly<{ unit: SpokenUnit; words: string }>[] = [
  { unit: "kilogram", words: "kilos?|kilograms?|kg|キログラム|キロ" },
  { unit: "gram", words: "grams?|g|グラム" },
  {
    unit: "milliliter",
    words: "milliliters?|millilitres?|ml|ミリリットル|ミリ",
  },
  { unit: "liter", words: "liters?|litres?|l|リットル" },
  { unit: "each", words: "pieces?|each|個|本|枚|袋|つ|箱" },
];

type HeardQuantity = Readonly<{
  amount: number;
  unit: SpokenUnit | null;
}>;

function heardQuantity(text: string): HeardQuantity | null {
  const spoken = text.normalize("NFKC").trim().toLowerCase();
  const whole = heardNumber(spoken);
  if (whole !== null) return { amount: whole, unit: null };
  for (const { unit, words } of UNITS) {
    const match = new RegExp(`^(.+?)\\s*(?:${words})(半)?$`, "u").exec(spoken);
    const amount = heardNumber(`${match?.[1] ?? ""}${match?.[2] ?? ""}`);
    if (match !== null && amount !== null) return { amount, unit };
  }
  return null;
}

type HeardAmount = Readonly<{ name: string; quantity: HeardQuantity }>;

export function heardAmountOf(text: string): HeardAmount | null {
  const spoken = text.normalize("NFKC").trim();
  const words = spoken.split(/\s+/u);
  for (let count = words.length - 1; count > 0; count -= 1) {
    const first = heardQuantity(words.slice(0, count).join(" "));
    const name = words
      .slice(count)
      .join(" ")
      .replace(/^(?:of |の)/u, "");
    if (first !== null && name !== "") return { name, quantity: first };
  }
  for (let index = 1; index < spoken.length; index += 1) {
    const last = heardQuantity(spoken.slice(index));
    if (last !== null)
      return { name: spoken.slice(0, index).trim(), quantity: last };
    const first = heardQuantity(spoken.slice(0, -index));
    const name = spoken.slice(-index);
    if (first !== null && /^の./u.test(name))
      return { name: name.slice(1), quantity: first };
  }
  return null;
}

const IN_BASE: Readonly<
  Record<SpokenUnit, Readonly<{ base: SpokenUnit; factor: number }>>
> = {
  each: { base: "each", factor: 1 },
  gram: { base: "gram", factor: 1 },
  kilogram: { base: "gram", factor: 1000 },
  milliliter: { base: "milliliter", factor: 1 },
  liter: { base: "milliliter", factor: 1000 },
};

export function quantityInUnit(
  { amount, unit }: HeardQuantity,
  wanted: SpokenUnit,
): string | null {
  const said = IN_BASE[unit ?? wanted];
  const kept = IN_BASE[wanted];
  if (said.base !== kept.base || amount <= 0) return null;
  const value = Number(((amount * said.factor) / kept.factor).toFixed(6));
  return String(value);
}

const HALF_DAY = 12 * 60;
const ENGLISH_TIME =
  /^(half past |quarter past |quarter to )?(.+?)(?:\s*o ?clock)?\s*(am|pm|in the morning|in the afternoon|in the evening)?$/u;
const JAPANESE_TIME =
  /^(午前|朝|午後|夕方|夜)?(.+?)(?:時(?:(半)|(.+?)分)?|:(\d{2}))$/u;

type HeardTime = Readonly<{ minute: number; certain: boolean }>;

export function heardTime(text: string): HeardTime | null {
  const spoken = text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\b([ap])\.? ?m\b\.?/u, "$1m");
  if (spoken === "noon" || spoken === "正午")
    return { minute: HALF_DAY, certain: true };
  if (spoken === "midnight") return { minute: 0, certain: true };
  const japanese = JAPANESE_TIME.exec(spoken.replaceAll(" ", ""));
  if (japanese !== null) {
    const [, part, hour = "", half, minutes, clock] = japanese;
    const late =
      part === undefined
        ? null
        : part === "午後" || part === "夕方" || part === "夜";
    return clockTime(
      heardNumber(hour),
      half === undefined ? heardNumber(minutes ?? clock ?? "0") : 30,
      late,
      clock !== undefined && /^0/u.test(hour),
    );
  }
  const match = ENGLISH_TIME.exec(spoken);
  if (match === null) return null;
  const [, around, said = "", part] = match;
  const late =
    part === undefined ? null : !["am", "in the morning"].includes(part);
  const clock = /^(\d{1,2})[: ](\d{2})$/u.exec(said);
  if (clock !== null)
    return clockTime(
      Number(clock[1]),
      Number(clock[2]),
      late,
      said.startsWith("0"),
    );
  const hour = heardNumber(said);
  if (around === "quarter to ")
    return clockTime(
      hour === null ? null : hour === 1 ? 12 : hour - 1,
      45,
      late,
    );
  return clockTime(
    hour,
    around === undefined ? 0 : around === "half past " ? 30 : 15,
    late,
  );
}

function clockTime(
  hour: number | null,
  minute: number | null,
  late: boolean | null,
  twentyFour = false,
): HeardTime | null {
  if (
    hour === null ||
    minute === null ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 24 ||
    minute < 0 ||
    minute > 59
  )
    return null;
  if (late === null)
    return {
      minute: hour * 60 + minute,
      certain: twentyFour || hour === 0 || hour > 12,
    };
  if (hour > 12) return { minute: hour * 60 + minute, certain: true };
  return {
    minute: (hour % 12) * 60 + minute + (late ? HALF_DAY : 0),
    certain: true,
  };
}

export function minutesOf({ minute, certain }: HeardTime): readonly number[] {
  return certain || minute >= 2 * HALF_DAY
    ? [minute]
    : [minute % HALF_DAY, (minute % HALF_DAY) + HALF_DAY];
}

const WEEKDAYS: readonly string[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const MONTHS: readonly string[] = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const JAPANESE_WEEKDAYS = "日月火水木金土";
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_WORDS = MONTHS.join("|");

export function heardDay(text: string, today: string): string | null {
  const spoken = text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/^(?:on|for) /u, "")
    .replace(/(\d)(?:st|nd|rd|th)\b/gu, "$1");
  const start = Date.parse(`${today}T00:00:00.000Z`);
  const after = (days: number) =>
    new Date(start + days * DAY_MS).toISOString().slice(0, 10);
  if (/^(?:today|今日|本日)$/u.test(spoken)) return today;
  if (/^(?:tomorrow|明日|あした)$/u.test(spoken)) return after(1);
  if (/^(?:the day after tomorrow|明後日|あさって)$/u.test(spoken))
    return after(2);
  const weekday = heardWeekday(spoken);
  if (weekday !== null) {
    const now = new Date(start).getUTCDay();
    const ahead = (weekday.day - now + 7) % 7 || 7;
    const sameWeek = (now + 6) % 7 < (weekday.day + 6) % 7;
    return after(weekday.nextWeek && sameWeek ? ahead + 7 : ahead);
  }
  const date = heardDate(spoken);
  if (date === null) return null;
  const [year = 0, month = 0, day = 0] = today.split("-").map(Number);
  if (date.month !== null)
    return realDate(
      date.month < month || (date.month === month && date.day < day)
        ? year + 1
        : year,
      date.month,
      date.day,
    );
  return date.day >= day
    ? realDate(year, month, date.day)
    : month === 12
      ? realDate(year + 1, 1, date.day)
      : realDate(year, month + 1, date.day);
}

function heardWeekday(
  spoken: string,
): Readonly<{ day: number; nextWeek: boolean }> | null {
  const english = /^(this |next |coming )?([a-z]+)$/u.exec(spoken);
  const day = WEEKDAYS.indexOf(english?.[2] ?? "");
  if (day >= 0) return { day, nextWeek: english?.[1] === "next " };
  const japanese = /^(今週の?|来週の?|次の)?([日月火水木金土])曜日?$/u.exec(
    spoken.replaceAll(" ", ""),
  );
  return japanese === null
    ? null
    : {
        day: JAPANESE_WEEKDAYS.indexOf(japanese[2] ?? ""),
        nextWeek: japanese[1]?.startsWith("来週") ?? false,
      };
}

function heardDate(
  spoken: string,
): Readonly<{ month: number | null; day: number }> | null {
  const japanese = /^(?:(.+?)月)?(.+?)日$/u.exec(spoken.replaceAll(" ", ""));
  if (japanese !== null) {
    const day = heardNumber(japanese[2] ?? "");
    const month = japanese[1] === undefined ? null : heardNumber(japanese[1]);
    return day === null || (japanese[1] !== undefined && month === null)
      ? null
      : { month, day };
  }
  const only = /^(?:the )?(\d{1,2})$/u.exec(spoken);
  if (only !== null) return { month: null, day: Number(only[1]) };
  const monthFirst = new RegExp(
    `^(${MONTH_WORDS}) (?:the )?(\\d{1,2})$`,
    "u",
  ).exec(spoken);
  const dayFirst = new RegExp(
    `^(?:the )?(\\d{1,2}) (?:of )?(${MONTH_WORDS})$`,
    "u",
  ).exec(spoken);
  const month = MONTHS.indexOf(monthFirst?.[1] ?? dayFirst?.[2] ?? "") + 1;
  return month === 0
    ? null
    : { month, day: Number(monthFirst?.[2] ?? dayFirst?.[1]) };
}

function realDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

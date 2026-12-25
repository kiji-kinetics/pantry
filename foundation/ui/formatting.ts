/**
 * Presentation formatters with no JSX, so logic that only decides wording can
 * be imported and tested without pulling a component tree along with it.
 * Each one writes in the Portal's language (`language-state.ts`).
 */
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage, portalLocale } from "./language-state";
import { calendarDay } from "./local-day";

const MESSAGES = defineMessages({
  en: {
    justNow: "just now",
    now: "now",
    underAMinute: "in under a minute",
    minutesAgo: (count: number) =>
      `${count} minute${count === 1 ? "" : "s"} ago`,
    hoursAgo: (count: number) => `${count} hour${count === 1 ? "" : "s"} ago`,
    daysAgo: (count: number) => `${count} day${count === 1 ? "" : "s"} ago`,
    inMinutes: (count: number) => `in ${count} minute${count === 1 ? "" : "s"}`,
    inHours: (count: number) => `in ${count} hour${count === 1 ? "" : "s"}`,
    inDays: (count: number) => `in ${count} day${count === 1 ? "" : "s"}`,
    onDate: (date: string) => `on ${date}`,
    unknownStatus: "Unknown status",
    lifecycle: {
      draft: "Draft",
      configuring: "Configuring",
      connecting: "Connecting",
      activating: "Activating",
      active: "Active",
      suspended: "Suspended",
      archived: "Archived",
      ready: "Ready",
      blocked: "Blocked",
      degraded: "Needs attention",
      reauth_required: "Reconnect required",
      activation_failed: "Activation failed",
      pending: "Pending",
      invited: "Invited",
      revoked: "Revoked",
      disabled: "Disabled",
      installed: "Installed",
      validating: "Validating",
      assigning_runtime: "Assigning runtime",
      publishing_policy: "Publishing policy",
      publishing_cues: "Publishing cues",
      enabling_connections: "Enabling connections",
      finalizing: "Finalizing",
    },
  },
  ja: {
    justNow: "たった今",
    now: "今",
    underAMinute: "1分以内",
    minutesAgo: (count) => `${count}分前`,
    hoursAgo: (count) => `${count}時間前`,
    daysAgo: (count) => `${count}日前`,
    inMinutes: (count) => `${count}分後`,
    inHours: (count) => `${count}時間後`,
    inDays: (count) => `${count}日後`,
    onDate: (date) => date,
    unknownStatus: "状態不明",
    lifecycle: {
      draft: "下書き",
      configuring: "設定中",
      connecting: "接続中",
      activating: "有効化中",
      active: "有効",
      suspended: "停止中",
      archived: "アーカイブ済み",
      ready: "準備完了",
      blocked: "ブロック中",
      degraded: "要確認",
      reauth_required: "再接続が必要",
      activation_failed: "有効化に失敗",
      pending: "保留中",
      invited: "招待済み",
      revoked: "取り消し済み",
      disabled: "無効",
      installed: "インストール済み",
      validating: "確認中",
      assigning_runtime: "実行環境を割り当て中",
      publishing_policy: "ポリシーを公開中",
      publishing_cues: "キューを公開中",
      enabling_connections: "接続を有効化中",
      finalizing: "仕上げ中",
    },
  },
});

export function formatAbsoluteTime(value: number): string {
  return new Date(value).toLocaleString(portalLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** The time of day: "2:20 PM", "14:20". */
export function formatClockTime(at: number): string {
  return new Intl.DateTimeFormat(portalLocale(), { timeStyle: "short" }).format(
    new Date(at),
  );
}

/**
 * The time since which something is so: the time of day, with the weekday
 * before it when that was not today: "2:20 PM", "Tue 2:20 PM".
 */
export function formatSince(at: number): string {
  if (calendarDay(at) === calendarDay(Date.now())) return formatClockTime(at);
  return new Intl.DateTimeFormat(portalLocale(), {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}

/** A date with the month as a word: "Oct 10, 2026", not "10/10/2026". */
export function formatMediumDate(value: number): string {
  return new Date(value).toLocaleDateString(portalLocale(), {
    dateStyle: "medium",
  });
}

export function formatLifecycle(value: string): string {
  const messages = MESSAGES[portalLanguage()];
  return isLifecycle(value)
    ? messages.lifecycle[value]
    : messages.unknownStatus;
}

function isLifecycle(
  value: string,
): value is keyof (typeof MESSAGES)["en"]["lifecycle"] {
  return Object.hasOwn(MESSAGES.en.lifecycle, value);
}

/**
 * Renders a commerce minor-unit amount in the viewer's locale, deriving the
 * currency's minor-unit digits from Intl so ¥ and $ amounts both read right.
 */
export function formatMoneyMinor(
  amountMinor: number | bigint,
  currency: string,
): string {
  const minor = Number(amountMinor);
  try {
    const formatter = new Intl.NumberFormat(portalLocale(), {
      style: "currency",
      currency,
    });
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(minor / 10 ** digits);
  } catch {
    return `${minor.toLocaleString(portalLocale())} ${currency}`;
  }
}

/**
 * A minor-unit amount in a few characters, for a chart: "¥61K", "$1.2K".
 */
export function formatMoneyMinorCompact(
  amountMinor: number,
  currency: string,
): string {
  try {
    const digits =
      new Intl.NumberFormat(portalLocale(), {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
    return new Intl.NumberFormat(portalLocale(), {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amountMinor / 10 ** digits);
  } catch {
    return formatMoneyMinor(amountMinor, currency);
  }
}

/**
 * A minor-unit amount in English, whatever the viewer's locale: the menu
 * boards, the menu price card and the refund card show money so.
 */
export function formatMoneyMinorEnglish(
  amountMinor: number,
  currency: string,
): string {
  const format = new Intl.NumberFormat("en", { style: "currency", currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amountMinor / 10 ** digits);
}

/** A signed amount, rounded to a whole minor unit, with a minus sign (U+2212). */
export function formatSignedMoneyRounded(
  amountMinor: number,
  currency: string,
): string {
  if (amountMinor < 0) {
    return `−${formatMoneyMinor(Math.abs(Math.round(amountMinor)), currency)}`;
  }
  return formatMoneyMinor(Math.round(amountMinor), currency);
}

/** A change of money with its sign: "+¥540", "−¥120" or "¥0". */
export function formatMoneyChange(
  amountMinor: number,
  currency: string,
): string {
  const signed = formatSignedMoneyRounded(amountMinor, currency);
  return Math.round(amountMinor) > 0 ? `+${signed}` : signed;
}

export function formatRelativeTime(
  at: number,
  now: number = Date.now(),
): string {
  const messages = MESSAGES[portalLanguage()];
  const elapsed = now - at;
  if (elapsed < 0) return messages.justNow;
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return messages.justNow;
  if (minutes < 60) return messages.minutesAgo(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return messages.hoursAgo(hours);
  const days = Math.floor(hours / 24);
  if (days < 7) return messages.daysAgo(days);
  return messages.onDate(formatMediumDate(at));
}

/**
 * Last-resort label for an identifier the caller could not resolve to a
 * published label: `expected_delivery_at` reads as "Expected delivery at".
 * Prefer the definition's own label whenever one is available.
 */
export function humanizeIdentifier(value: string): string {
  const words = value.replace(/[._-]+/gu, " ").trim();
  if (words.length === 0) return "this resource";
  return words.replace(/\b\p{L}/gu, uppercaseLetter);
}

function uppercaseLetter(letter: string): string {
  return letter.toUpperCase();
}

export function formatFutureRelativeTime(
  at: number,
  now: number = Date.now(),
): string {
  const messages = MESSAGES[portalLanguage()];
  const remaining = at - now;
  if (remaining <= 0) return messages.now;
  const minutes = Math.floor(remaining / 60_000);
  if (minutes < 1) return messages.underAMinute;
  if (minutes < 60) return messages.inMinutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return messages.inHours(hours);
  const days = Math.floor(hours / 24);
  if (days < 7) return messages.inDays(days);
  return messages.onDate(formatMediumDate(at));
}

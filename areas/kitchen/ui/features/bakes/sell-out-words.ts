import type { SellOutBoardProduct } from "@kiji-kinetics/kitchen-control-api";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

type SellOut = SellOutBoardProduct["sellOuts"][number];

export function sellOutWords(timeZone: string): Readonly<{
  weekday: (sellOut: SellOut) => string;
  time: (at: string) => string;
}> {
  const day = new Intl.DateTimeFormat(portalLocale(), {
    weekday: "short",
    timeZone: "UTC",
  });
  const clock = new Intl.DateTimeFormat(portalLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
  return {
    weekday: ({ localDate }) =>
      day.format(Date.parse(`${localDate}T12:00:00Z`)),
    time: (at) => clock.format(Date.parse(at)),
  };
}

export function lastSellOut(
  sellOuts: readonly SellOut[],
  timeZone: string,
): string | null {
  const words = sellOutWords(timeZone);
  let last: Readonly<{ at: string; text: string }> | null = null;
  for (const sellOut of sellOuts) {
    const { at } = sellOut;
    if (at !== null && (last === null || Date.parse(at) > Date.parse(last.at)))
      last = { at, text: `${words.weekday(sellOut)} ${words.time(at)}` };
  }
  return last?.text ?? null;
}

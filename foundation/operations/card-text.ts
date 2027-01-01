export function moneyText(amountMinor: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${String(amountMinor)} ${currency}`;
  }
}

const CARD_TEXT_MAX = 400;

export function cardText(text: string): string {
  const characters = [...text];
  return characters.length <= CARD_TEXT_MAX
    ? text
    : `${characters.slice(0, CARD_TEXT_MAX).join("")}…`;
}

const ZONE = /T.+(?:Z|(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2}))$/u;

export function momentText(moment: string, like: string = moment): string {
  const time = Date.parse(moment);
  const zone = ZONE.exec(like);
  if (zone === null || !Number.isFinite(time)) return moment;
  const { sign, hours = "0", minutes = "0" } = zone.groups ?? {};
  const offset = (Number(hours) * 60 + Number(minutes)) * 60_000;
  const local = new Date(
    sign === "-" ? time - offset : time + offset,
  ).toISOString();
  const date = local.slice(0, 10);
  const clock = local.slice(11, 16);
  if (sign === undefined) return `${date} ${clock} UTC`;
  return clock === "23:59" ? date : `${date} ${clock}`;
}

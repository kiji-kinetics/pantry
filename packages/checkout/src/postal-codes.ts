// The postal codes of Japan and the check of an address against them (Plan 170
// phase 2). The list is Japan Post's public one, which Kiji stores: no address
// of a buyer goes to an outside service.

/**
 * The codes of one three-digit prefix. A code has one place for each city, and
 * a place has the number of its city and the names of its towns. A place with
 * no town is a code for the rest of a city, or for a floor of a tower.
 */
export type PostalCodeFile = Readonly<{
  cities: readonly (readonly [area: string, locality: string])[];
  codes: Readonly<
    Record<string, readonly (readonly [city: number, ...towns: string[]])[]>
  >;
}>;

type PostalCodePlace = Readonly<{
  administrativeArea: string;
  locality: string;
  towns: readonly string[];
}>;

/** Reads the file of a prefix: null when no code has this prefix. */
export type PostalCodeReader = (
  prefix: string,
) => Promise<PostalCodeFile | null>;

/** The asset of a prefix, beside the frame's script. */
export function postalCodeAsset(prefix: string): string {
  return `/postal/jp/${prefix}.json`;
}

/** The seven digits of a Japanese postal code, however the buyer types it. */
export function japanPostalCode(value: string): string | undefined {
  const digits = value.normalize("NFKC").replace(/[\s\-‐‑–—―−ー〒]/gu, "");
  return /^\d{7}$/u.test(digits) ? digits : undefined;
}

/** The places of a code, or none when the list does not have it. */
export async function readPostalCode(
  read: PostalCodeReader,
  postalCode: string,
): Promise<readonly PostalCodePlace[]> {
  const digits = japanPostalCode(postalCode);
  if (digits === undefined) return [];
  const file = await read(digits.slice(0, 3));
  return (file?.codes[digits.slice(3)] ?? []).flatMap(([index, ...towns]) => {
    const city = file?.cities[index];
    return city === undefined
      ? []
      : [{ administrativeArea: city[0], locality: city[1], towns }];
  });
}

type JapanAddress = Readonly<{
  administrativeArea: string;
  locality: string;
  addressLine1: string;
}>;

type JapanAddressCheck =
  | Readonly<{ kind: "agrees" }>
  /** A small error, with the address that the list gives. */
  | Readonly<{ kind: "correction"; address: JapanAddress }>
  /** The code is not in the list, or it is the code of another place. */
  | Readonly<{ kind: "disagrees" }>;

/**
 * Compares an address with the places of its postal code. An address in Latin
 * letters passes, because the list has Japanese names only.
 */
export function checkJapanAddress(
  places: readonly PostalCodePlace[],
  address: JapanAddress,
): JapanAddressCheck {
  if (places.length === 0) return { kind: "disagrees" };
  if (!JAPANESE.test(`${address.administrativeArea}${address.locality}`))
    return { kind: "agrees" };
  const sameCity = places.filter((place) => inCity(place, address));
  if (sameCity.length > 0) return checkTown(sameCity, address);
  // The town agrees, so the prefecture or the city has the error.
  const sameTown = places.filter(
    (place) =>
      place.towns.length > 0 && checkTown([place], address).kind === "agrees",
  );
  const [place] = sameTown;
  return place === undefined || sameTown.length > 1
    ? { kind: "disagrees" }
    : {
        kind: "correction",
        address: {
          administrativeArea: place.administrativeArea,
          locality: place.locality,
          addressLine1: address.addressLine1,
        },
      };
}

/** A block number, which the carrier needs after the name of the town. */
export function hasBlockNumber(addressLine1: string): boolean {
  return /\d|[一二三四五六七八九十](?:丁目|番|号)|無番地/u.test(
    addressLine1.normalize("NFKC"),
  );
}

const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function inCity(place: PostalCodePlace, address: JapanAddress): boolean {
  const area = comparable(address.administrativeArea);
  const placeArea = comparable(place.administrativeArea);
  // "東京" is "東京都", but "京都" is not "東京都".
  if (area !== placeArea && area !== placeArea.slice(0, -1)) return false;
  const locality = comparable(address.locality);
  const placeLocality = comparable(place.locality);
  // A buyer can leave out the county ("郡"), or write the town here too.
  return (
    locality.startsWith(placeLocality) ||
    locality.startsWith(placeLocality.replace(/^.+?郡(?=.)/u, ""))
  );
}

function checkTown(
  places: readonly PostalCodePlace[],
  address: JapanAddress,
): JapanAddressCheck {
  const towns = places.flatMap((place) => place.towns);
  // In Kyoto the streets come before the town, so it can be anywhere.
  const line = comparable(`${address.locality}${address.addressLine1}`);
  if (
    places.some((place) => place.towns.length === 0) ||
    towns.some((town) => line.includes(comparable(town)))
  )
    return { kind: "agrees" };
  const entered = address.addressLine1.trim();
  const [only] = towns;
  if (
    only !== undefined &&
    towns.length === 1 &&
    /^\d/u.test(comparable(entered))
  )
    return corrected(address, `${only}${entered}`);
  let best: Readonly<{ distance: number; line: string }> | undefined;
  for (const town of towns)
    for (const length of [town.length, town.length - 1, town.length + 1]) {
      if (length < 1 || length > entered.length) continue;
      const distance = editDistance(
        comparable(entered.slice(0, length)),
        comparable(town),
      );
      if (
        distance <= (town.length < 5 ? 1 : 2) &&
        // One letter of a name of one letter is no likeness.
        distance < town.length &&
        (best === undefined || distance < best.distance)
      )
        best = { distance, line: `${town}${entered.slice(length)}` };
    }
  return best === undefined
    ? { kind: "disagrees" }
    : corrected(address, best.line);
}

function corrected(
  address: JapanAddress,
  addressLine1: string,
): JapanAddressCheck {
  return { kind: "correction", address: { ...address, addressLine1 } };
}

/** The ways to write one name: the first form stands for the others. */
const VARIANTS: readonly (readonly [form: string, others: string])[] = [
  ["ケ", "ヶがガヵカか"],
  ["ノ", "のの之乃"],
  ["ツ", "ッつっ"],
  ["沢", "澤"],
  ["広", "廣"],
  ["辺", "邊邉"],
  ["斎", "齋齊斉"],
  ["竜", "龍"],
  ["桜", "櫻"],
  ["島", "嶋嶌"],
  ["高", "髙"],
  ["崎", "﨑嵜"],
  ["桧", "檜"],
  ["条", "條"],
  ["国", "國"],
  ["渋", "澁"],
  ["浜", "濱"],
  ["瀬", "瀨"],
  ["塩", "鹽"],
  ["富", "冨"],
  ["曽", "曾"],
  ["薮", "藪"],
];
const FORM_OF = new Map(
  VARIANTS.flatMap(([form, others]) =>
    [...others].map((other) => [other, form] as const),
  ),
);

const DIGITS = "〇一二三四五六七八九";

/** A name without its way of writing: letters, digits, spaces and old forms. */
function comparable(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\s/gu, "")
    .replaceAll("大字", "")
    .replace(/[〇一二三四五六七八九十]+/gu, kanjiNumber)
    .replace(/./gu, (letter) => FORM_OF.get(letter) ?? letter);
}

/** "二十四" is 24; a run such as "一三" keeps its digits. */
function kanjiNumber(run: string): string {
  const tens = run.split("十");
  const [ten = "", unit = ""] = tens;
  if (tens.length !== 2 || ten.length > 1 || unit.length > 1)
    return [...run]
      .map((digit) => (digit === "十" ? "10" : String(DIGITS.indexOf(digit))))
      .join("");
  return String(
    (ten.length === 0 ? 1 : DIGITS.indexOf(ten)) * 10 +
      (unit.length === 0 ? 0 : DIGITS.indexOf(unit)),
  );
}

function editDistance(left: string, right: string): number {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (const [index, letter] of [...left].entries()) {
    const next = [index + 1];
    for (let column = 1; column <= right.length; column += 1)
      next.push(
        Math.min(
          (next[column - 1] ?? 0) + 1,
          (row[column] ?? 0) + 1,
          (row[column - 1] ?? 0) + (right[column - 1] === letter ? 0 : 1),
        ),
      );
    row = next;
  }
  return row[right.length] ?? 0;
}

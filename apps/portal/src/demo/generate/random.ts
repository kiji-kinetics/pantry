/*
 * The numbers of the generators. A stream comes from its seed alone, so the
 * same seed gives the same records on each load, in each browser.
 */
export type Numbers = Readonly<{
  /** The next number, from 0 to 1 and never 1. */
  next: () => number;
  /** A whole number from `from` to `to`, both included. */
  whole: (from: number, to: number) => number;
  /** True for the given share of the calls. */
  chance: (share: number) => boolean;
  pick: <Item>(items: readonly Item[]) => Item;
  /** One item; an item with twice the weight comes twice as often. */
  weighted: <Item>(
    items: readonly Item[],
    weightOf: (item: Item) => number,
  ) => Item;
}>;

/** A text or a number as one seed (FNV-1a over its characters). */
function hashed(parts: readonly (string | number)[]): number {
  let hash = 0x811c9dc5;
  for (const character of parts.join("|")) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * The stream of one generator. Name the generator and what it makes, such as
 * `numbers("orders", dayStart)`, so that two generators never share a stream
 * and a new generator changes no record of another one.
 */
export function numbers(...seed: readonly (string | number)[]): Numbers {
  let state = hashed(seed);
  // mulberry32
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  const first = <Item>(items: readonly Item[]): Item => {
    const [item] = items;
    if (item === undefined) throw new Error("The generator has no item.");
    return item;
  };
  return {
    next,
    whole: (from, to) => from + Math.floor(next() * (to - from + 1)),
    chance: (share) => next() < share,
    pick: (items) => items[Math.floor(next() * items.length)] ?? first(items),
    weighted: (items, weightOf) => {
      let left = next() * items.reduce((sum, item) => sum + weightOf(item), 0);
      for (const item of items) {
        left -= weightOf(item);
        if (left < 0) return item;
      }
      return first(items);
    },
  };
}

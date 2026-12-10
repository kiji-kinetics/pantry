import * as THREE from "three";

/** Which of the two figure files: 0 is the male one, 1 the female one. */
export type FigureModel = 0 | 1;

/** Default apron colours for patissiers when no explicit accent is supplied. */
export const WORKER_ACCENT_HEX = [0x3f72af, 0xb5543c, 0x4f8a4b] as const;

const CUSTOMER_COAT_HEX = [
  0xc29b70, // warm camel
  0x4b6358, // forest green
  0x3b4d6b, // slate navy
  0x8c584c, // terracotta-plum
] as const;

/**
 * Five warm Studio Ghibli gouache scarf colours, coprime with the four coats so
 * coats and scarves mix independently across visitors. Ordered so the first ten
 * visitors avoid low-contrast pairings naturally.
 */
const CUSTOMER_SCARF_HEX = [
  0xf3ece0, // warm cream
  0xd8a84e, // warm mustard ochre
  0x99ab8c, // muted sage
  0xdccbb5, // soft warm oat
  0xc46b4e, // dusty terracotta
] as const;

/** Coat-to-scarf pairs whose hues sit too close in cel shading (lit or shadow). */
const AVOID_SCARF_FOR_COAT: Readonly<Record<number, readonly number[]>> = {
  0xc29b70: [0xd8a84e, 0xdccbb5], // camel blends into mustard ochre and soft oat
  0x8c584c: [0xc46b4e], // terracotta-plum blends into dusty terracotta
};

/**
 * Five brow-safe visitor hair shades per figure file in `FigureModel` order
 * (coprime with the four coats so hair and coat mix freely). None repeats the
 * hero hair of the file (`#43312a` male, `#9a5331` female), and each list stays
 * compatible with the painted brows of that file and `hairLineColor`.
 */
const VISITOR_HAIR_HEX: readonly [readonly number[], readonly number[]] = [
  // Male (dark espresso brows #43312a): chestnut, near black, light brown, warm pewter silver-grey, salt-and-pepper
  [0x6e4129, 0x2a201c, 0x8a6446, 0x948e86, 0x625852],
  // Female (warm chestnut brows #9a5331): dark chestnut, honey, deep brown, warm oat-silver, warm hazelnut
  [0x55301f, 0xb3824f, 0x3a2a22, 0xa3988c, 0x7a5c46],
];

/**
 * Subtle, warm alternative hair shades for additional staff (`workerIndex >= 2`)
 * in `FigureModel` order. Worker 0 (male) and Worker 1 (female) keep `undefined`
 * so they retain their hero GLB hair colours.
 */
const WORKER_HAIR_HEX: readonly [readonly number[], readonly number[]] = [
  // Male staff (espresso brows): warm roasted chestnut, soft walnut, warm silver-pewter
  [0x6a412a, 0x846247, 0x8b847c],
  // Female staff (chestnut brows): deep cocoa-chestnut, warm honey-caramel, warm oat-silver
  [0x513122, 0xb0804e, 0x9c9185],
];

type VisitorPalette = Readonly<{
  model: FigureModel;
  coatColor: number | string;
  trimColor: number;
  scarfColor: number;
  hairColor: number;
}>;

function pickScarfForCoat(coatHex: number, startIndex: number): number {
  const blocked = AVOID_SCARF_FOR_COAT[coatHex];
  for (let step = 0; step < CUSTOMER_SCARF_HEX.length; step++) {
    const candidate =
      CUSTOMER_SCARF_HEX[(startIndex + step) % CUSTOMER_SCARF_HEX.length] ??
      0xf3ece0;
    if (
      candidate !== coatHex &&
      (blocked === undefined || !blocked.includes(candidate))
    ) {
      return candidate;
    }
  }
  return CUSTOMER_SCARF_HEX[startIndex % CUSTOMER_SCARF_HEX.length] ?? 0xf3ece0;
}

/**
 * Resolves the figure model, coat, trim, contrast-safe scarf, and brow-safe
 * hair colour for a café visitor.
 */
export function pickVisitorPalette(
  customerIndex: number,
  coatOverride?: number | string,
): VisitorPalette {
  const safeIndex = Math.max(0, Math.floor(Math.abs(customerIndex)));
  // the other figure first, so a patissier and the first visitor differ
  const model: FigureModel = safeIndex % 2 === 0 ? 1 : 0;
  // the visitors alternate between the two files: this is the n-th of its file
  const ofFile = Math.floor(safeIndex / 2);
  // Each file wears each coat in turn, and two visitors in a row differ. With
  // the index alone, the visitors of one file would only get every other coat.
  const look = safeIndex + ofFile;
  const coatColor =
    coatOverride ??
    CUSTOMER_COAT_HEX[look % CUSTOMER_COAT_HEX.length] ??
    0xc29b70;
  const coatThree = new THREE.Color(coatColor);
  const resolvedCoatHex = coatThree.getHex();
  const trimColor = coatThree.multiplyScalar(0.84).getHex();
  const scarfColor = pickScarfForCoat(
    resolvedCoatHex,
    look % CUSTOMER_SCARF_HEX.length,
  );
  const hairs = VISITOR_HAIR_HEX[model];
  const hairColor = hairs[ofFile % hairs.length] ?? hairs[0] ?? 0x6e4129;

  return { model, coatColor, trimColor, scarfColor, hairColor };
}

/**
 * Resolves the hair override for a patissier. Workers 0 and 1 keep `undefined`
 * (their hero GLB hair); additional bakers receive subtle warm alternatives so
 * shifts of three or more staff do not look like cloned twins.
 */
export function pickWorkerHair(
  workerIndex: number,
  model: FigureModel,
): number | undefined {
  const safeIndex = Math.max(0, Math.floor(Math.abs(workerIndex)));
  if (safeIndex < 2) return undefined;
  const altIndex = Math.floor(safeIndex / 2) - 1;
  const hairs = WORKER_HAIR_HEX[model];
  return hairs[altIndex % hairs.length];
}

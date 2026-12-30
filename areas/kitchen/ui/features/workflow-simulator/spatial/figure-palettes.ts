import * as THREE from "three";

export type FigureModel = 0 | 1;

export const WORKER_ACCENT_HEX = [0x3f72af, 0xb5543c, 0x4f8a4b] as const;

const CUSTOMER_COAT_HEX = [0xc29b70, 0x4b6358, 0x3b4d6b, 0x8c584c] as const;

const CUSTOMER_SCARF_HEX = [
  0xf3ece0, 0xd8a84e, 0x99ab8c, 0xdccbb5, 0xc46b4e,
] as const;

const AVOID_SCARF_FOR_COAT: Readonly<Record<number, readonly number[]>> = {
  0xc29b70: [0xd8a84e, 0xdccbb5],
  0x8c584c: [0xc46b4e],
};

const VISITOR_HAIR_HEX: readonly [readonly number[], readonly number[]] = [
  [0x6e4129, 0x2a201c, 0x8a6446, 0x948e86, 0x625852],
  [0x55301f, 0xb3824f, 0x3a2a22, 0xa3988c, 0x7a5c46],
];

const WORKER_HAIR_HEX: readonly [readonly number[], readonly number[]] = [
  [0x6a412a, 0x846247, 0x8b847c],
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

export function pickVisitorPalette(
  customerIndex: number,
  coatOverride?: number | string,
): VisitorPalette {
  const safeIndex = Math.max(0, Math.floor(Math.abs(customerIndex)));
  const model: FigureModel = safeIndex % 2 === 0 ? 1 : 0;
  const ofFile = Math.floor(safeIndex / 2);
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

export const PIE_TYPES = [
  "steak-and-pepper",
  "beef-and-carotte",
  "curry-chicken",
] as const;
export type PieType = (typeof PIE_TYPES)[number];

export function isPieType(value: string): value is PieType {
  return (PIE_TYPES as readonly string[]).includes(value);
}

type PieProduct = Readonly<{
  pie: PieType;
  title: string;
  description: string;
  unitPriceJpy: number;
}>;

export const PIE_PRODUCTS: Readonly<Record<PieType, PieProduct>> = {
  "steak-and-pepper": {
    pie: "steak-and-pepper",
    title: "Steak and pepper pie",
    description: "Beef, cracked black pepper and gravy",
    unitPriceJpy: 1_600,
  },
  "beef-and-carotte": {
    pie: "beef-and-carotte",
    title: "Beef and carotte pie",
    description: "Beef, carrot and thyme",
    unitPriceJpy: 1_500,
  },
  "curry-chicken": {
    pie: "curry-chicken",
    title: "Curry chicken pie",
    description: "Chicken, curry and potato",
    unitPriceJpy: 1_400,
  },
};

export function pieTypeOf(id: string): PieType | null {
  const subject = id.split("#")[0] ?? id;
  for (const pie of PIE_TYPES) if (subject.startsWith(`${pie}-`)) return pie;
  return null;
}

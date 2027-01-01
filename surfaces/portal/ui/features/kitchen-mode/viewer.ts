export type WallState = Readonly<{ resting: boolean; refused: boolean }>;

export type KitchenViewer =
  | Readonly<{
      kind: "person";
      name: string;
      elsewhere: number | null;
      close: () => void;
    }>
  | Readonly<{
      kind: "shared_screen";
      name: string;
      watch: (now: WallState) => void;
    }>;

export function closeOf(viewer: KitchenViewer): (() => void) | null {
  return viewer.kind === "person" ? viewer.close : null;
}

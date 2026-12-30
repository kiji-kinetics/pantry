import type { Frame } from "./run";
export type Camera =
  "follow" | "overview" | "mouth" | "rack" | "overhead" | "latch";
export class OverheadScene {
  constructor(
    container: HTMLDivElement,
    replay: Readonly<{ frames: readonly Frame[]; hz: number }>,
  );
  load(): Promise<void>;
  setCameraPreset(view: Camera | null): void;
  setFrame(frame: Readonly<{ time: number }>): void;
  dispose(): void;
}

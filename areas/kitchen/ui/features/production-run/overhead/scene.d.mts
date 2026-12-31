import type { Frame, Scenario } from "./run";
export type Camera =
  | "loader"
  | "unloader"
  | "follow"
  | "overview"
  | "mouth"
  | "rack"
  | "overhead"
  | "latch";
export class OverheadScene {
  constructor(
    container: HTMLDivElement,
    replay: Readonly<{
      scenario: Scenario;
      frames: readonly Frame[];
      hz: number;
    }>,
  );
  load(): Promise<void>;
  readonly heatZones: readonly { color: string; celsius: number }[];
  setHeatMap(enabled: boolean): void;
  setCameraPreset(view: Camera | null): void;
  setFrame(frame: Readonly<{ time: number }>): void;
  dispose(): void;
}

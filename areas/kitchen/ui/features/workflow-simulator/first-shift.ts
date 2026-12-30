import { sampleSettings } from "@kiji-kinetics/bakery-model/bakery";
import type { ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import type { Variant } from "@kiji-kinetics/type-utils";
import { useEffect, useState } from "react";
import { floorRunErrorText, sampleShift } from "./floor-shift";
import type { SimulatorShift } from "./simulator-state";

export type FirstShift =
  | Readonly<{ kind: "running" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      shift: Variant<SimulatorShift, "sample">;
      layout: ScheduleSpatialLayout | null;
    }>;

export function useFirstShift(
  layout: ScheduleSpatialLayout | null,
): FirstShift {
  const [first, setFirst] = useState<FirstShift>({ kind: "running" });
  const [startLayout] = useState(layout);
  useEffect(() => {
    let current = true;
    void sampleShift(sampleSettings(), startLayout).then((result) => {
      if (!current) return;
      setFirst(
        result.ok
          ? { kind: "ready", shift: result.value, layout: startLayout }
          : { kind: "failed", message: floorRunErrorText(result.error) },
      );
    });
    return () => {
      current = false;
    };
  }, [startLayout]);
  return first;
}

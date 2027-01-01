import { snapMove, type CanvasRect } from "@kiji-kinetics/ui/canvas-geometry";
import type { KitchenDeviceView } from "@kiji-kinetics/control-api";
import type { PANEL_MESSAGES } from "./panel-messages";
import type { DeviceDay } from "./status";

import {
  minimum,
  panelSize,
  headerHeight,
  type Layout,
  type Kind,
  type Widget,
  type Content,
} from "@kiji-kinetics/control-api/portal/touchscreen";
function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)));
}
export function normalize(rect: CanvasRect): CanvasRect {
  const width = clamp(rect.width, minimum.width, panelSize.width);
  const height = clamp(
    rect.height,
    minimum.height,
    panelSize.height - headerHeight,
  );
  return {
    x: clamp(rect.x, 0, panelSize.width - width),
    y: clamp(rect.y, headerHeight, panelSize.height - height),
    width,
    height,
  };
}
export const panelLimits = { minimum, normalize };
function makeWidget(kind: Kind, rect: CanvasRect): Widget {
  const base = { id: crypto.randomUUID(), rect: normalize(rect), label: "" };
  switch (kind) {
    case "text":
      return { ...base, content: { kind, text: "" } };
    case "target":
      return {
        ...base,
        content: { kind, binding: { kind: "unbound" }, target: 0 },
      };
    case "alert":
      return {
        ...base,
        content: {
          kind,
          binding: { kind: "unbound" },
          threshold: 0,
          direction: "above",
        },
      };
    case "timer":
      return { ...base, content: { kind, minutes: 12 } };
    case "status":
      return { ...base, content: { kind, deviceId: null } };
    case "reading":
    case "trend":
      return { ...base, content: { kind, binding: { kind: "unbound" } } };
  }
}
export function insertWidget(
  kind: Kind,
  x: number,
  y: number,
  snap: boolean,
  widgets: Layout,
) {
  const width =
    kind === "reading" || kind === "timer" || kind === "status" ? 160 : 288;
  const height = 120;
  const start = { x: x - width / 2, y: y - height / 2, width, height };
  const neighbours = widgets.map((widget) => widget.rect);
  const { rect } = snapMove(start, neighbours, panelSize, panelLimits, !snap);
  return makeWidget(kind, rect);
}
export function initialLayout(
  devices: readonly KitchenDeviceView[],
  history: ReadonlyMap<string, DeviceDay>,
): Layout {
  const widgets: Widget[] = [];
  for (const device of devices) {
    const reading = history.get(device.deviceId)?.entry.reading;
    if (!reading) continue;
    const binding = {
      kind: "measure" as const,
      deviceId: device.deviceId,
      name: reading.name,
      unit: reading.unit,
    };
    widgets.push(
      {
        id: crypto.randomUUID(),
        label: "",
        rect: { x: 16, y: 56, width: 264, height: 136 },
        content: { kind: "reading", binding },
      },
      {
        id: crypto.randomUUID(),
        label: "",
        rect: { x: 16, y: 208, width: 448, height: 120 },
        content: { kind: "trend", binding },
      },
    );
    break;
  }
  const first = devices[0];
  if (first)
    widgets.push({
      id: crypto.randomUUID(),
      label: "",
      rect: { x: 224, y: 344, width: 240, height: 120 },
      content: { kind: "status", deviceId: first.deviceId },
    });
  widgets.push(makeWidget("timer", { x: 16, y: 344, width: 192, height: 120 }));
  return widgets;
}

export const templateNames = [
  "bench",
  "fermentation",
  "refrigeration",
] as const;
export type TemplateName = (typeof templateNames)[number];

function templateWidget(
  rect: CanvasRect,
  content: Content,
  label = "",
): Widget {
  return { id: crypto.randomUUID(), rect, content, label };
}
export function templateLayout(
  template: TemplateName,
  words: typeof PANEL_MESSAGES.en,
): Layout {
  const binding = { kind: "unbound" } as const;
  switch (template) {
    case "bench":
      return [
        templateWidget(
          { x: 16, y: 56, width: 216, height: 144 },
          { kind: "reading", binding },
          words.temperature,
        ),
        templateWidget(
          { x: 248, y: 56, width: 216, height: 144 },
          { kind: "reading", binding },
          words.humidity,
        ),
        templateWidget(
          { x: 16, y: 212, width: 448, height: 112 },
          { kind: "trend", binding },
          words.trend,
        ),
        makeWidget("timer", { x: 16, y: 336, width: 248, height: 128 }),
        makeWidget("status", { x: 276, y: 336, width: 188, height: 128 }),
      ];
    case "fermentation":
      return [
        templateWidget(
          { x: 16, y: 56, width: 228, height: 292 },
          { kind: "target", binding, target: 24 },
          words.temperature,
        ),
        templateWidget(
          { x: 256, y: 56, width: 208, height: 132 },
          { kind: "reading", binding },
          words.humidity,
        ),
        templateWidget(
          { x: 256, y: 200, width: 208, height: 148 },
          { kind: "timer", minutes: 30 },
        ),
        templateWidget(
          { x: 16, y: 360, width: 448, height: 104 },
          { kind: "text", text: words.checkDough },
          words.note,
        ),
      ];
    case "refrigeration":
      return [
        templateWidget(
          { x: 16, y: 56, width: 448, height: 180 },
          { kind: "alert", binding, direction: "above", threshold: 5 },
          words.temperature,
        ),
        templateWidget(
          { x: 16, y: 248, width: 448, height: 120 },
          { kind: "trend", binding },
          words.trend,
        ),
        templateWidget(
          { x: 16, y: 380, width: 448, height: 84 },
          { kind: "text", text: words.checkDoor },
          words.note,
        ),
      ];
  }
}

import { textLimit } from "@kiji-kinetics/contract-schema";
import type { KitchenDeviceView } from "../devices.ts";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const panelSize = { width: 480, height: 480 };
export const headerHeight = 48;
export const minimum = { width: 112, height: 80 };
const strict = { additionalProperties: false };
const id = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const binding = Type.Union([
  Type.Object({ kind: Type.Literal("unbound") }, strict),
  Type.Object({ kind: Type.Literal("device"), deviceId: id }, strict),
  Type.Object(
    { kind: Type.Literal("measure"), deviceId: id, name: id, unit: id },
    strict,
  ),
]);
const reference = Type.Number({ minimum: -99999.9, maximum: 99999.9 });
const content = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("text"),
      text: textLimit(Type.String({ maxLength: 64, pattern: "^[^\\r\\n]*$" })),
    },
    strict,
  ),
  Type.Object(
    { kind: Type.Literal("target"), binding, target: reference },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("alert"),
      binding,
      direction: Type.Union([Type.Literal("above"), Type.Literal("below")]),
      threshold: reference,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("timer"),
      minutes: Type.Integer({ minimum: 1, maximum: 999 }),
    },
    strict,
  ),
  Type.Object(
    { kind: Type.Literal("status"), deviceId: Type.Union([id, Type.Null()]) },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Union([Type.Literal("reading"), Type.Literal("trend")]),
      binding,
    },
    strict,
  ),
]);
const widget = Type.Object(
  {
    id,
    label: textLimit(Type.String({ maxLength: 32 })),
    content,
    rect: Type.Object(
      {
        x: Type.Integer(),
        y: Type.Integer(),
        width: Type.Integer(),
        height: Type.Integer(),
      },
      strict,
    ),
  },
  strict,
);
export const layoutSchema = Type.Array(widget, { maxItems: 32 });
export type Widget = Static<typeof widget>;
export type Content = Widget["content"];
export type Kind = Content["kind"];
export type Layout = readonly Widget[];
export function sourceOf(content: Content) {
  switch (content.kind) {
    case "text":
    case "timer":
      return null;
    case "status":
      return content.deviceId;
    case "target":
    case "alert":
    case "reading":
    case "trend":
      return content.binding.kind === "unbound"
        ? null
        : content.binding.deviceId;
  }
}
export function hasOverlap(widgets: Layout) {
  for (const [index, { rect: a }] of widgets.entries()) {
    for (const { rect: b } of widgets.slice(index + 1)) {
      if (
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
      )
        return true;
    }
  }
  return false;
}
export function validLayout(items: Layout): boolean {
  const ids = new Set<string>();
  for (const { id, rect, content } of items) {
    if (content.kind === "target" || content.kind === "alert") {
      if (content.binding.kind === "measure" && content.binding.unit === "open")
        return false;
      const value =
        content.kind === "target" ? content.target : content.threshold;
      if (!Number.isSafeInteger(value * 10)) return false;
    }
    if (
      ids.has(id) ||
      rect.width < minimum.width ||
      rect.height < minimum.height ||
      rect.x < 0 ||
      rect.y < headerHeight ||
      rect.x + rect.width > panelSize.width ||
      rect.y + rect.height > panelSize.height
    )
      return false;
    ids.add(id);
  }
  return true;
}
export function parseLayout(raw: unknown): Layout | null {
  return Value.Check(layoutSchema, raw) && validLayout(raw) ? raw : null;
}
export const panelIdSchema = Type.String({ pattern: "^panel_[a-f0-9]{24}$" });
export const revisionSchema = Type.Integer({
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
});
export const initialLayoutId = "bench";
export const layoutIdSchema = Type.String({
  pattern: "^(bench|layout_[a-f0-9]{32})$",
});
export const layoutNameSchema = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 64,
    pattern: "\\S",
  }),
);
export function isLayoutId(value: unknown): value is string {
  return Value.Check(layoutIdSchema, value);
}
const contactSchema = Type.Union([
  Type.Object({ kind: Type.Literal("never") }, strict),
  Type.Object(
    {
      kind: Type.Union([Type.Literal("online"), Type.Literal("offline")]),
      at: revisionSchema,
      firmware: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 64 })),
        Type.Null(),
      ]),
    },
    strict,
  ),
]);
const panelSchema = Type.Object(
  {
    id: panelIdSchema,
    name: id,
    revision: revisionSchema,
    applied: revisionSchema,
    assignment: Type.Union([
      Type.Null(),
      Type.Object({ layoutId: layoutIdSchema, draft: revisionSchema }, strict),
    ]),
    contact: contactSchema,
    identifyUntil: revisionSchema,
  },
  strict,
);
const layoutSummary = Type.Object(
  {
    layoutId: layoutIdSchema,
    name: layoutNameSchema,
    revision: revisionSchema,
  },
  strict,
);
const workspaceSchema = Type.Object(
  {
    layouts: Type.Array(layoutSummary),
    draft: Type.Object(
      {
        ...layoutSummary.properties,
        widgets: layoutSchema,
        versions: Type.Array(revisionSchema),
      },
      strict,
    ),
    panels: Type.Array(panelSchema),
  },
  strict,
);
export type PanelWorkspace = Static<typeof workspaceSchema>;
export type Panel = Static<typeof panelSchema>;
export function parsePanelWorkspace(value: unknown) {
  return Value.Check(workspaceSchema, value) && validLayout(value.draft.widgets)
    ? value
    : null;
}
const sample = Type.Object(
  { at: Type.Integer(), value: Type.Number() },
  strict,
);

const fact = Type.Union([
  Type.Object({ kind: Type.Literal("text") }, strict),
  Type.Object({ kind: Type.Literal("timer") }, strict),
  Type.Object(
    { kind: Type.Literal("value"), points: Type.Array(sample) },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("state"),
      state: Type.Union([
        Type.Literal("ready"),
        Type.Literal("busy"),
        Type.Literal("offline"),
        Type.Literal("fault"),
        Type.Literal("paused"),
        Type.Literal("restricted"),
        Type.Literal("missing"),
        Type.Literal("stale"),
        Type.Literal("connected"),
      ]),
    },
    strict,
  ),
]);
const feedSchema = Type.Object(
  {
    panelId: panelIdSchema,
    identifyUntil: revisionSchema,
    name: id,
    revision: revisionSchema,
    widgets: layoutSchema,
    facts: Type.Array(fact),
  },
  strict,
);
export type PanelFeed = Static<typeof feedSchema>;
export type PanelFact = Static<typeof fact>;
export function panelFact(
  device: KitchenDeviceView,
  kind: Exclude<Kind, "timer" | "text">,
  points: readonly { at: number; value: number }[] | undefined,
): PanelFact {
  if (device.connection.state !== "connected")
    return { kind: "state", state: "offline" };
  if (device.enrollment === "restricted")
    return { kind: "state", state: "restricted" };
  if (device.paused) return { kind: "state", state: "paused" };
  if (
    device.needsAttention ||
    device.health === "fault" ||
    device.readiness.kind === "blocked"
  )
    return { kind: "state", state: "fault" };
  if (kind === "status") {
    const state =
      device.readiness.kind === "not_applicable"
        ? "connected"
        : device.readiness.kind;
    return { kind: "state", state };
  }
  if (!points) return { kind: "state", state: "missing" };
  return {
    kind: "value",
    points: points
      .slice(kind === "trend" ? -60 : -1)
      .map(({ at, value }) => ({ at, value })),
  };
}

export function parsePanelFeed(value: unknown) {
  return Value.Check(feedSchema, value) &&
    validLayout(value.widgets) &&
    value.facts.length === value.widgets.length
    ? value
    : null;
}

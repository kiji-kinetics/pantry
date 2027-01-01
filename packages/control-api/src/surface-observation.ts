import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { portalPageViewSectionSchema } from "./portal-page-view.ts";

export const SURFACE_OBSERVATION_MAX_BYTES = 24 * 1024;

export const KITCHEN_SURFACE = "workflow-simulator";

const label = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
export const surfaceName = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 60,
    pattern: "^[a-z0-9-]+$",
  }),
);
const kindName = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 60,
    pattern: "^[a-z][a-z0-9_]*$",
  }),
);
const identifier = textLimit(Type.String({ minLength: 1, maxLength: 200 }));

export const surfaceAreaSchema = Type.Union([
  Type.Literal("Workspace"),
  Type.Literal("commerce"),
  Type.Literal("cafe"),
  Type.Literal("kitchen"),
  Type.Literal("Agents"),
  Type.Literal("Settings"),
]);

const surfaceRecordSchema = Type.Object({
  kind: kindName,
  id: identifier,
  label,
});

export const surfaceSourceSchema = Type.Object({
  kind: kindName,
  id: identifier,
  revision: Type.Union([
    textLimit(Type.String({ minLength: 1, maxLength: 120 })),
    Type.Null(),
  ]),
});

const surfacePlaceSchema = Type.Object({
  tab: Type.Union([surfaceName, Type.Null()]),
  filter: Type.Union([label, Type.Null()]),
  selected: Type.Array(identifier, { maxItems: 50 }),
  unsaved: Type.Boolean(),
});

const surfaceInstanceSchema = Type.Object({
  browserInstanceId: identifier,
  surfaceSessionId: identifier,
  epoch: NonNegativeInteger,
});

const surfaceStateSchema = Type.Record(Type.String(), Type.Unknown());

export const surfaceObservationSchema = Type.Object({
  kind: Type.Literal("surface-observation"),
  schemaVersion: Type.Literal(2),
  surface: surfaceName,
  area: surfaceAreaSchema,
  instance: Type.Union([surfaceInstanceSchema, Type.Null()]),
  title: label,
  path: textLimit(Type.String({ minLength: 1, maxLength: 400, pattern: "^/" })),
  record: Type.Union([surfaceRecordSchema, Type.Null()]),
  place: Type.Optional(surfacePlaceSchema),
  capturedAt: NonNegativeInteger,
  view: Type.Array(portalPageViewSectionSchema, { maxItems: 12 }),
  state: Type.Union([surfaceStateSchema, Type.Null()]),
  commands: Type.Array(kindName, { maxItems: 40 }),
  sources: Type.Array(surfaceSourceSchema, { maxItems: 200 }),
});

const chatOriginSchema = Type.Object({
  area: surfaceAreaSchema,
  page: surfaceName,
  title: label,
  record: Type.Union([surfaceRecordSchema, Type.Null()]),
  startedAt: NonNegativeInteger,
});

export type SurfaceArea = Static<typeof surfaceAreaSchema>;

const SURFACE_AREA_TITLES: Readonly<Record<SurfaceArea, string>> = {
  Workspace: "Workspace",
  commerce: "Commerce",
  cafe: "Café",
  kitchen: "Kitchen",
  Agents: "Agents",
  Settings: "Settings",
};

export function surfaceAreaTitle(area: SurfaceArea): string {
  return SURFACE_AREA_TITLES[area];
}
export type SurfaceRecord = Static<typeof surfaceRecordSchema>;
export type SurfacePlace = Static<typeof surfacePlaceSchema>;
export type SurfaceSource = Static<typeof surfaceSourceSchema>;
export type SurfaceObservationV2 = Static<typeof surfaceObservationSchema>;
export type ChatOrigin = Static<typeof chatOriginSchema>;

const decodeSurfaceObservation = recordParser(surfaceObservationSchema);
const decodeChatOrigin = recordParser(chatOriginSchema);
const ENCODER = new TextEncoder();

export function parseSurfaceObservation(
  raw: unknown,
): SurfaceObservationV2 | null {
  const decoded = decodeSurfaceObservation(raw);
  if (!decoded.ok) return null;
  return surfaceObservationBytes(decoded.value) <= SURFACE_OBSERVATION_MAX_BYTES
    ? decoded.value
    : null;
}

export function surfaceObservationBytes(
  observation: SurfaceObservationV2,
): number {
  return ENCODER.encode(JSON.stringify(observation)).byteLength;
}

const SURFACE_AREAS: ReadonlySet<unknown> = new Set<SurfaceArea>([
  "Workspace",
  "commerce",
  "cafe",
  "kitchen",
  "Agents",
  "Settings",
]);

export function parseSurfaceArea(raw: unknown): SurfaceArea | null {
  return isSurfaceArea(raw) ? raw : null;
}

function isSurfaceArea(raw: unknown): raw is SurfaceArea {
  return SURFACE_AREAS.has(raw);
}

export function parseChatOrigin(raw: unknown): ChatOrigin | null {
  const decoded = decodeChatOrigin(raw);
  return decoded.ok ? decoded.value : null;
}

export function chatOriginFromObservation(
  observation: SurfaceObservationV2,
  startedAt: number,
): ChatOrigin {
  return {
    area: observation.area,
    page: observation.surface,
    title: observation.title,
    record: observation.record,
    startedAt,
  };
}

const SHARED_CHAT_PAGES: ReadonlySet<string> = new Set(["costs", "menus"]);

export function sharedChatMayCarry(surface: string): boolean {
  return SHARED_CHAT_PAGES.has(surface);
}

export function pageMayBeHeard(observation: SurfaceObservationV2): boolean {
  return (
    sharedChatMayCarry(observation.surface) ||
    (observation.record === null &&
      observation.place === undefined &&
      observation.view.length === 0 &&
      observation.state === null &&
      observation.sources.length === 0)
  );
}

export function pageForTheShop(
  observation: SurfaceObservationV2,
): SurfaceObservationV2 {
  if (pageMayBeHeard(observation)) return observation;
  const { place: _, ...page } = observation;
  return { ...page, record: null, view: [], state: null, sources: [] };
}

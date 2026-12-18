import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFloorMeasurements,
  getShowFloorMeasurements,
  setShowFloorMeasurements,
  subscribeShowFloorMeasurements,
  toggleShowFloorMeasurements,
} from "./floor-measurements-data.ts";

/** Synthetic L-shaped room with standard freestanding equipment and a setback. */
const L_SHAPED_ROOM_SPEC = {
  id: "asakusabashi-t101940",
  label: "L-Shaped Room",
  shortLabel: "L-Shaped Room",
  location: "Sumida-ku",
  sourceUrl: "",
  areaSqm: 25.74,
  areaTsubo: 7.79,
  width: 4.06,
  depth: 7.9,
  ceilingHeight: 2.6,
  cutawayWallHeight: 1.15,
  clearMainSpan: { width: 3.14, depth: 5.94, areaSqm: 18.65 },
  zones: [
    {
      id: "wet-kitchen",
      label: "Wet kitchen",
      kind: "wet",
      x0: -2.03,
      z0: -3.15,
      x1: -0.94,
      z1: -1.99,
    },
    {
      id: "main-floor",
      label: "Main floor",
      kind: "main",
      x0: -2.03,
      z0: -1.99,
      x1: 1.11,
      z1: 3.95,
    },
  ],
  voids: [{ x0: 1.11, z0: -1.99, x1: 2.03, z1: 3.95 }],
  walls: [
    {
      id: "wall-west-south",
      x0: -2.03,
      z0: -1.57,
      x1: -2.03,
      z1: 3.95,
      thickness: 0.15,
      height: 1.15,
      exterior: true,
    },
    {
      id: "wall-east-main",
      x0: 1.11,
      z0: -1.99,
      x1: 1.11,
      z1: 3.95,
      thickness: 0.16,
      height: 1.15,
      exterior: true,
    },
    {
      id: "wall-counter-partition",
      x0: -2.03,
      z0: 1.6,
      x1: 0.02,
      z1: 1.6,
      thickness: 0.12,
      height: 1.15,
      exterior: false,
    },
  ],
  columns: [
    {
      id: "pilaster-east-chase",
      label: "East chase",
      x0: 0.97,
      z0: -1.55,
      x1: 1.11,
      z1: 1.52,
      height: 1.15,
    },
  ],
  doors: [
    {
      id: "door-front-entry",
      label: "Entrance",
      hingeX: -1.57,
      hingeZ: 3.95,
      leafX: -1.57,
      leafZ: 4.85,
      width: 0.9,
      height: 2.15,
      swingRad: -1.5708,
    },
  ],
  windows: [
    {
      id: "window-south-storefront",
      label: "Storefront",
      x0: -0.67,
      z0: 3.95,
      x1: 0.65,
      z1: 3.95,
      sillHeight: 0.12,
      headHeight: 2.15,
      panels: 2,
      storefront: true,
    },
  ],
  fixtures: [
    {
      id: "fixture-kitchen-sink",
      label: "Kitchen sink",
      kind: "sink-counter",
      x0: -1.94,
      z0: -3.07,
      x1: -1.1,
      z1: -2.52,
      height: 0.85,
      facing: "south",
    },
  ],
};

const SAMPLE_APPLIANCES = [
  { id: "stage", x: -1.35, z: -0.9, rotY: Math.PI / 2 },
  { id: "bake", x: 0.48, z: -0.85, rotY: -Math.PI / 2 },
  { id: "pack", x: -1.2, z: 2.35, rotY: 0 },
  { id: "decor-bench", x: 0.62, z: 2.8, rotY: -Math.PI / 2 },
  { id: "decor-vitrine", x: -0.35, z: 2.35, rotY: 0 },
];

test("computes wall, opening, fixture, bench and aisle dimensions in millimetres", () => {
  const dims = computeFloorMeasurements({
    spec: L_SHAPED_ROOM_SPEC,
    appliances: SAMPLE_APPLIANCES,
  });

  assert.equal(
    dims.find((d) => d.id === "wall:wall-west-south")?.label,
    "5520mm",
  );
  assert.equal(
    dims.find((d) => d.id === "wall:wall-east-main")?.label,
    "5940mm",
  );
  assert.equal(
    dims.find((d) => d.id === "wall:wall-counter-partition")?.label,
    "2050mm",
  );
  assert.equal(
    dims.find((d) => d.id === "door:door-front-entry")?.label,
    "900mm",
  );
  assert.equal(
    dims.find((d) => d.id === "window:window-south-storefront")?.label,
    "1320mm",
  );
  assert.equal(
    dims.find((d) => d.id === "fixture:fixture-kitchen-sink:w")?.label,
    "840mm",
  );
  assert.equal(
    dims.find((d) => d.id === "fixture:fixture-kitchen-sink:d")?.label,
    "550mm",
  );
  assert.equal(dims.find((d) => d.id === "app:stage:w")?.label, "1200mm");
  assert.equal(dims.find((d) => d.id === "app:stage:d")?.label, "650mm");
  assert.equal(dims.find((d) => d.id === "app:decor-bench:w")?.label, "1120mm");
  assert.equal(dims.find((d) => d.id === "app:decor-bench:d")?.label, "420mm");
  assert.equal(
    dims.find((d) => d.id === "app:decor-vitrine:w")?.label,
    "1120mm",
  );
  assert.ok(
    dims.some((d) => d.kind === "clearance"),
    "emits ambient aisle clearances between facing benches",
  );

  for (const d of dims) {
    assert.ok(
      Number.isFinite(d.ax) &&
        Number.isFinite(d.az) &&
        Number.isFinite(d.p1x) &&
        Number.isFinite(d.p2z) &&
        d.mm >= 10,
      `dimension ${d.id} must be finite and positive`,
    );
  }
});

test("updates selected appliance live clearance gaps when moved", () => {
  const before = computeFloorMeasurements({
    spec: L_SHAPED_ROOM_SPEC,
    appliances: SAMPLE_APPLIANCES,
    selectedId: "stage",
  });
  const beforeWest = before.find((d) => d.id === "selected-gap:stage:west");
  const beforeEast = before.find((d) => d.id === "selected-gap:stage:east");
  assert.ok(beforeWest !== undefined, "emits live gap to west wall");
  assert.ok(beforeEast !== undefined, "emits live gap to opposing oven");

  const moved = SAMPLE_APPLIANCES.map((app) =>
    app.id === "stage" ? { ...app, x: app.x + 0.15 } : app,
  );
  const after = computeFloorMeasurements({
    spec: L_SHAPED_ROOM_SPEC,
    appliances: moved,
    selectedId: "stage",
  });
  const afterWest = after.find((d) => d.id === "selected-gap:stage:west");
  const afterEast = after.find((d) => d.id === "selected-gap:stage:east");
  assert.equal(afterWest.mm - beforeWest.mm, 150);
  assert.equal(beforeEast.mm - afterEast.mm, 150);
});

test("deduplicates outer room width when a full-span exterior wall already covers it", () => {
  const rectSpec = {
    ...L_SHAPED_ROOM_SPEC,
    id: "asakusabashi-t101940",
    width: 5.46,
    depth: 4.58,
    voids: [],
    zones: [
      {
        id: "main",
        label: "Main",
        kind: "main",
        x0: -2.73,
        z0: -2.29,
        x1: 2.73,
        z1: 2.29,
      },
    ],
    walls: [
      {
        id: "wall-north",
        x0: -2.73,
        z0: -2.29,
        x1: 2.73,
        z1: -2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-west",
        x0: -2.73,
        z0: -2.29,
        x1: -2.73,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
    ],
  };
  const dims = computeFloorMeasurements({ spec: rectSpec, appliances: [] });
  assert.equal(dims.filter((d) => d.kind === "room").length, 0);
  assert.equal(dims.find((d) => d.id === "wall:wall-north")?.label, "5460mm");
  assert.equal(dims.find((d) => d.id === "wall:wall-west")?.label, "4580mm");
});

test("toggle store updates state and notifies subscribers", () => {
  setShowFloorMeasurements(false);
  assert.equal(getShowFloorMeasurements(), false);
  let calls = 0;
  const unsub = subscribeShowFloorMeasurements(() => {
    calls += 1;
  });
  assert.equal(toggleShowFloorMeasurements(), true);
  assert.equal(getShowFloorMeasurements(), true);
  assert.equal(calls, 1);
  assert.equal(toggleShowFloorMeasurements(), false);
  assert.equal(calls, 2);
  unsub();
  setShowFloorMeasurements(true);
  assert.equal(calls, 2);
  setShowFloorMeasurements(false);
});

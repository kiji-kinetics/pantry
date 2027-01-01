import {
  doorPose,
  trayPose,
  solveOnRail,
  easeStep,
  blendWrist,
  gripInterface,
} from "./transfer.mjs";

export const cell = {
  rail: { left: -1.92, right: 1.92, height: 2.23, z: 0.575 },
  targets: {
    Oven: [0, 1.195, 0],
    Prep: [1.14, 0.94, 0],
    Rack: [-1.14, 1.02, 0],
  },
};
const { Oven, Prep, Rack } = cell.targets;
const expansionPerK = 24.5e-6;
function expansion(celsius) {
  return 1 + expansionPerK * (celsius - 20);
}

function heatedTray(front, centre, rear) {
  const joint = 0.055;
  const scales = [expansion(front), expansion(centre), expansion(rear)];
  const offset =
    -joint * (scales[1] - 1) -
    (gripInterface.tabDistance - joint) * (scales[0] - 1);
  return { scales, offset, temperatures: [front, centre, rear] };
}

export const hotTray = heatedTray(180, 180, 180);
export const unevenTray = heatedTray(120, 160, 180);

// Local damage at the bracket, in addition to the panel's thermal twist.
// The controller only senses the resulting contacts.
export const tabRolls = {
  "warped-tab": (0.25 * Math.PI) / 180,
  "bent-tab": Math.PI / 180,
};

export const cooling = {
  room: 22,
  specific_heat: 901,
  deck_area: [0.076, 0.066, 0.076],
  rim_area: [0.022, 0.008, 0.022],
  rim_fraction: [0.16, 0.09, 0.18],
  deck_link: (201 * 0.4 * 0.0023) / 0.1025,
  rim_link: [5, 2, 5],
  air_still: 12,
  air_motion: 9,
  rack_link: 2.5,
  rack_capacity: 1000,
  rack_air: 4,
  bend_per_k: (expansionPerK * 0.1025) / 0.017,
  across_link: (201 * 0.1 * 0.0023) / 0.2,
  fixture_link: [
    [22, 0, 0],
    [0, 0, 14],
  ],
  yield_cold: 0.008,
  yield_hot: 0.0028,
  relaxation_s: 24,
  hardening: 0.22,
};
function station(name, [x, top, z], width, depth) {
  const parts = [];
  parts.push({
    name,
    size: [width, 0.048, depth],
    center: [0, top - 0.024, 0],
  });
  parts.push({
    name: name + "_base",
    size: [width - 0.055, 0.026, depth - 0.06],
    center: [0, 0.17, 0],
  });
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const legX = side * (width / 2 - 0.044);
      const legZ = end * (depth / 2 - 0.046);
      parts.push({
        name: name + "_leg_" + side + "_" + end,
        size: [0.043, top - 0.103, 0.043],
        center: [legX, (top + 0.007) / 2, legZ],
      });
    }
  }
  if (name === "rack") {
    for (let i = 1; i <= 4; i++) {
      parts.push({
        name: "rack_shelf_" + i,
        size: [0.465, 0.015, 0.33],
        center: [0, top - i * 0.162, 0],
      });
    }
  }
  return { x, z, parts };
}

export const stations = {
  prep: station("prep", [Prep[0], Prep[1], -0.13], 0.85, 0.61),
  stand: station("stand", [-0.09, 0.85, -0.14], 0.84, 0.72),
  rack: station("rack", Rack, 0.53, 0.37),
};
export const wallZ = -0.85;

const [prepX, prepY] = Prep;
const [rackX, rackY] = Rack;
const shelfLift = Oven[1] + 0.014;
const rackLift = rackY + 0.014;

function landing([x, y, z], rail, release) {
  const approach = trayPose([x, y + 0.0085, z], rail, "Approach support", 1);
  const lower = trayPose([x, y + 0.0014, z], rail, "Lower tab", 1);
  const seat = trayPose([x, y + 0.0002, z], rail, "Set down", 1);
  return [
    [release - 0.85, approach, 0.07],
    [release - 0.415, lower, 0.11],
    [release - 0.16, seat],
    [release, seat],
    [release + 0.34, trayPose([x, y, z], rail, "Release tray")],
  ];
}

const open = doorPose(cell, 8, false);
const above = { ...open, y: 1.58, label: "Clear the handle" };
const high = trayPose([0.29, 1.63, 0.395], 0.56, "Clear the door");
const loader = [
  [8, open],
  [9, above, 0.18],
  [10.5, high, 0.31],
  [12.5, trayPose([prepX, 1.38, 0.4], 0.32, "Move to prep"), 0.42],
  [14, trayPose([prepX, prepY, 0.35], 0.28, "Lower jaws"), 0.25],
  [15.5, trayPose(Prep, 0.25, "Align with tab")],
  [16, trayPose(Prep, 0.25, "Grip fresh tray", 1)],
  [16.19, trayPose([prepX, prepY + 0.002, 0], 0.25, "Load pads", 1), 0.055],
  [16.46, trayPose([prepX, prepY + 0.014, 0], 0.25, "Take the load", 1), 0.085],
  [17.26, trayPose([prepX, 1.15, 0], 0.25, "Lift fresh tray", 1), 0.3],
  [18.5, trayPose([prepX, 1.2, 0.395], 0.28, "Clear prep", 1), 0.35],
  [20, trayPose([0.76, 1.63, 0.395], 0.56, "Lift above door", 1), 0.45],
  [22, trayPose([0, 1.63, 0.395], 1.1, "Cross door", 1), 0.35],
  [23.5, trayPose([0, shelfLift, 0.395], 1.1, "Align with shelf", 1), 0.32],
  [24.63, trayPose([0, shelfLift, 0], 1.1, "Insert fresh tray", 1)],
  ...landing(Oven, 1.1, 25.66),
  [27.5, trayPose([0, 1.195, 0.395], 1.1, "Withdraw jaws"), 0.35],
  [29, trayPose([0, 1.63, 0.395], 1.1, "Clear the door"), 0.32],
  [30.5, above, 0.18],
  [31.5, open],
];
const park = trayPose([Rack[0], 1.28, 0.41], -0.4, "Parked");
const unloader = [
  [0, park],
  [9.5, { ...park, label: "Wait for open door" }],
  [12, trayPose([0, Oven[1], 0.41], -0.55, "Approach oven"), 0.44],
  [13.5, trayPose(Oven, -0.55, "Align with tab")],
  [14, trayPose(Oven, -0.55, "Grip baked tray", 1)],
  [14.17, trayPose([0, Oven[1] + 0.002, 0], -0.55, "Load pads", 1), 0.055],
  [14.5, trayPose([0, shelfLift, 0], -0.55, "Lift baked tray", 1)],
  [16, trayPose([0, shelfLift, 0.41], -0.55, "Withdraw baked tray", 1), 0.44],
  [18.5, trayPose([rackX, shelfLift, 0.41], -0.4, "Move to rack", 1), 0.44],
  [20, trayPose([rackX, rackLift, 0.41], -0.4, "Align with rack", 1), 0.34],
  [21.13, trayPose([rackX, rackLift, 0], -0.4, "Insert on rack", 1)],
  ...landing(Rack, -0.4, 22.16),
  [24, trayPose([rackX, rackY, 0.41], -0.4, "Withdraw jaws"), 0.35],
  [25.5, park],
];

function ramp(x, width) {
  if (x <= 0) return 0;
  if (x >= width) return x - width / 2;
  const u = x / width;
  return width * u ** 3 * (1 - 0.5 * u);
}

function progress(path, i, t) {
  const [start, , left = 0] = path[i - 1];
  const [end, , right = 0] = path[i];
  if (t <= start - left) return 0;
  if (t >= end + right) return 1;
  if (!left && !right) return easeStep(t, start, end);
  const rest = 0.42 * (end - start);
  const rise = left ? 2 * left : rest;
  const fall = right ? 2 * right : rest;
  const length = end - start + left + right - (rise + fall) / 2;
  const x = t - start + left;
  if (x < rise) return ramp(x, rise) / length;
  return 1 - ramp(end + right - t, fall) / length;
}

function at(path, t) {
  for (let i = 1; i < path.length; i++) {
    const [, b, radius] = path[i];
    const incoming = progress(path, i, t);
    if (incoming === 1) continue;
    const a = path[i - 1][1];
    const outgoing = radius ? progress(path, i + 1, t) : 0;
    if (!outgoing) return blendWrist(a, b, incoming, b.label);
    const corner = blendWrist(
      a,
      b,
      (incoming - outgoing) / (1 - outgoing),
      b.label,
    );
    return blendWrist(corner, path[i + 1][1], outgoing, b.label);
  }
  return path.at(-1)[1];
}
function solve(pose, mountYaw) {
  return { pose, angles: solveOnRail(cell.rail, pose, mountYaw) };
}
function loadMotion(t) {
  if (t <= 8) return doorPose(cell, t, false);
  if (t >= 31.5) return doorPose(cell, t - 31.5, true);
  return at(loader, t);
}
export const duration = 39.5;
export function exchange(t) {
  const a = loadMotion(t),
    b = at(unloader, t);
  if (a.rail - b.rail < 0.35) throw Error("Overlapping carriages at " + t);
  return {
    time: t,
    loader: solve(a, 0),
    unloader: solve(b, Math.PI),
  };
}

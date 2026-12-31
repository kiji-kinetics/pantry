export const gripInterface = {
  core: 0.044,
  open: 0.076,
  tabDistance: 0.164,
  tabHeight: 0.019,
  padDepth: 0.019,
  padHeight: 0.028,
  padThickness: 0.006,
};
export const parallelClock = -3.82;
export const toolHeight = 0.29;
export const forkOffset = 0.335;
export const leverEnd = 0.055;
export const ovenLever = { rest: 0.58, extension: 0.1, length: 0.22 };
const turn = -Math.PI;
const { tabDistance, tabHeight } = gripInterface;
// Inverted FR10. Keep the flange vertical and solve the shoulder and elbow
// in their common plane after removing the wrist and shoulder offsets.
export function solveArm(
  { x, y, z, yaw, rail, slide = 0 },
  mountHeight,
  trackZ,
  flangeClock,
) {
  const dx = x - forkOffset * Math.sin(yaw) - rail;
  const dz = z - forkOffset * Math.cos(yaw) - trackZ - slide;
  const horizontal = Math.sqrt(dx * dx + dz * dz - 0.159 ** 2);
  const base = Math.atan2(-dz, -dx) - Math.atan2(0.159, horizontal);
  const u = horizontal - 0.114;
  const v = mountHeight - 0.18 - y - toolHeight;
  const elbow = Math.acos(
    (u * u + v * v - 0.7 ** 2 - 0.586 ** 2) / (2 * 0.7 * 0.586),
  );
  const shoulder =
    -Math.atan2(v, u) -
    Math.atan2(0.586 * Math.sin(elbow), 0.7 + 0.586 * Math.cos(elbow));
  return [
    base,
    shoulder,
    elbow,
    -Math.PI / 2 - shoulder - elbow,
    Math.PI / 2,
    Math.PI / 2 - base - yaw + flangeClock,
  ];
}

export function easeStep(t, from, to) {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return u * u * u * (10 + u * (-15 + 6 * u));
}
export function blendWrist(a, b, u, label) {
  const pose = { label };
  for (const k of [
    "y",
    "yaw",
    "rail",
    "door",
    "slide",
    "grip",
    "latch",
    "drop",
  ])
    pose[k] = a[k] + u * (b[k] - a[k]);
  const x0 = a.x - forkOffset * Math.sin(a.yaw),
    x1 = b.x - forkOffset * Math.sin(b.yaw);
  const z0 = a.z - forkOffset * Math.cos(a.yaw),
    z1 = b.z - forkOffset * Math.cos(b.yaw);
  pose.x = x0 + (x1 - x0) * u + forkOffset * Math.sin(pose.yaw);
  pose.z = z0 + (z1 - z0) * u + forkOffset * Math.cos(pose.yaw);
  return pose;
}
const bakeStart = 42;
const bakeEnd = 45;
export const duration = 80;
const gripApproach = 0.065;

export function trayPose(target, offset, label, grip = 0) {
  const [x, y, z] = target;
  return {
    x,
    y,
    z,
    rail: x + offset,
    yaw: turn,
    door: 100,
    latch: 0,
    grip,
    label,
    slide: 0,
    drop: 0,
  };
}

// The handle swivels to keep its tab level as the latch turns.
// Dimensions are relative to the oven shelf centre, in metres.
function handlePoint([x, y, z], angle, latch) {
  const tilt = ovenLever.rest + latch;
  const radial = 0.486 - ovenLever.length * Math.sin(tilt) + leverEnd;
  const normal = 0.012 + 0.0295 + ovenLever.extension;
  return {
    x: x + 0.25 - radial * Math.cos(angle) + normal * Math.sin(angle),
    y: y - 0.039 + ovenLever.length * Math.cos(tilt),
    z: z + 0.198 + radial * Math.sin(angle) + normal * Math.cos(angle),
  };
}

export function doorPose(cell, t, closing) {
  const u = closing ? 8 - t : t;
  const door = 100 * easeStep(u, 2, 6);
  const latch = 0.35 * (easeStep(u, 1, 2) - easeStep(u, 6, 7));
  const grip = easeStep(u, 0.5, 1) - easeStep(u, 7, 7.5);
  const retreat =
    gripApproach * (1 - easeStep(u, 0, 0.5) + easeStep(u, 7.5, 8));
  const angle = (door * Math.PI) / 180;
  const point = handlePoint(cell.targets.Oven, angle, latch);
  const yaw = turn - Math.PI / 2 + angle;
  const x = point.x + (tabDistance - retreat) * Math.sin(yaw);
  const z = point.z + (tabDistance - retreat) * Math.cos(yaw);
  const rail = x - forkOffset * Math.sin(yaw) + 0.48;
  let label = closing ? "Close oven" : "Open oven";
  if (t < 1) label = "Grip latch";
  else if (t < 2) label = "Turn latch";
  else if (t >= 6) label = "Release latch";
  return {
    x,
    y: point.y - tabHeight,
    z,
    yaw,
    rail,
    door,
    latch,
    grip,
    label,
    slide: 0,
    drop: 0,
  };
}

function transferPose(cell, t) {
  const { Prep, Oven, Rack } = cell.targets;
  const { y: high, z: front } = cell.transit;
  if (t <= 8) return doorPose(cell, t, false);
  if (t >= 34 && t <= bakeStart) return doorPose(cell, t - 34, true);
  if (t < bakeEnd && t > bakeStart) {
    const pose = doorPose(cell, 0, false);
    pose.label = "Bake · time compressed";
    return pose;
  }
  if (t >= bakeEnd && t <= 53) return doorPose(cell, t - bakeEnd, false);
  if (t >= 72) return doorPose(cell, t - 72, true);
  const handle = doorPose(cell, 8, false);
  const aboveHandle = { ...handle, y: high - 0.05, label: "Clear latch" };
  const clearDoor = trayPose(
    [Oven[0] + 0.29, high, front],
    0.56,
    "Clear handle",
  );
  // Keep the elbow on the prep side of the moving door throughout insertion.
  const ovenOffset = cell.offsets.Oven;
  const overOven = trayPose([Oven[0], high, front], ovenOffset, "Clear door");
  const approach = trayPose(
    [Oven[0], Oven[1], front],
    ovenOffset,
    "Approach oven",
  );
  const waypoints = [
    [8, handle],
    [9.4, clearDoor],
    [
      12,
      trayPose([Prep[0], Prep[1] + 0.37, front - 0.01], 0.28, "Move to prep"),
    ],
    [13.5, trayPose([Prep[0], Prep[1], front - 0.14], 0.28, "Lower gripper")],
    [16.5, trayPose(Prep, cell.offsets.Prep, "Align with tab")],
    [17.0, trayPose(Prep, cell.offsets.Prep, "Grip six pies", 1)],
    [
      18.0,
      trayPose(
        [Prep[0], Prep[1] + 0.21, Prep[2]],
        cell.offsets.Prep,
        "Lift tray",
        1,
      ),
    ],
    [23, trayPose([Prep[0], Prep[1] + 0.26, front], 0.28, "Clear bench", 1)],
    [25, trayPose([Rack[0] - 0.15, high, front], 0.56, "Lift over door", 1)],
    [26.5, trayPose([Oven[0], high, front], ovenOffset, "Cross door", 1)],
    [
      27.8,
      trayPose(
        [Oven[0], Oven[1] + 0.014, front],
        ovenOffset,
        "Align shelf 3",
        1,
      ),
    ],
    [
      29,
      trayPose(
        [Oven[0], Oven[1] + 0.014, Oven[2]],
        ovenOffset,
        "Insert tray",
        1,
      ),
    ],
    [29.4, trayPose(Oven, ovenOffset, "Set down", 1)],
    [29.8, trayPose(Oven, ovenOffset, "Release tray")],
    [31.2, approach],
    [32.2, overOven],
    [33.32, aboveHandle],
    [34, handle],
    [53, handle],
    [53.6, aboveHandle],
    [54.7, overOven],
    [55.5, approach],
    [57, trayPose(Oven, ovenOffset, "Approach baked pies")],
    [57.5, trayPose(Oven, ovenOffset, "Grip tray", 1)],
    [
      58,
      trayPose([Oven[0], Oven[1] + 0.014, Oven[2]], ovenOffset, "Lift tray", 1),
    ],
    [
      59.5,
      trayPose(
        [Oven[0], Oven[1] + 0.014, front],
        ovenOffset,
        "Withdraw tray",
        1,
      ),
    ],
    [61, trayPose([Oven[0], high, front], ovenOffset, "Lift over door", 1)],
    [63, trayPose([Rack[0], high, front], 0.56, "Move to rack", 1)],
    [64.5, trayPose([Rack[0], Rack[1] + 0.012, front], 0.43, "Align rack", 1)],
    [
      66,
      trayPose(
        [Rack[0], Rack[1] + 0.012, Rack[2]],
        cell.offsets.Rack,
        "Insert on rack",
        1,
      ),
    ],
    [66.5, trayPose(Rack, cell.offsets.Rack, "Set down", 1)],
    [67, trayPose(Rack, cell.offsets.Rack, "Release tray")],
    [68.5, trayPose([Rack[0], Rack[1], front], 0.43, "Withdraw gripper")],
    [70, clearDoor],
    [72, handle],
  ];
  const index = waypoints.findIndex(([end]) => end >= t);
  const [from, a] = waypoints[index - 1],
    [to, b] = waypoints[index];
  return blendWrist(a, b, easeStep(t, from, to), b.label);
}

// Scripted motion only. This checks geometric reach and trolley travel.
export function sampleCycle(cell, t) {
  if (!Number.isFinite(t) || t < 0 || t > duration)
    throw new RangeError("Time outside transfer cycle");
  const pose = transferPose(cell, t);
  const angles = solveOnRail(cell.rail, pose, 0);
  const { Prep, Oven, Rack } = cell.targets;
  let tray = [pose.x, pose.y, pose.z];
  if (t < 17) tray = Prep;
  else if (t >= 29.4 && t < 57.5) tray = Oven;
  else if (t >= 66.5) tray = Rack;
  return { pose, angles, tray, browning: easeStep(t, bakeStart, bakeEnd) };
}

export function solveOnRail({ height, z, left, right }, pose, mountYaw) {
  const angles = solveArm(pose, height, z, parallelClock);
  // Keep the reverse-mounted shoulder continuous through the atan2 cut.
  if (mountYaw === Math.PI && angles[0] < 0) {
    angles[0] += 2 * Math.PI;
    angles[5] -= 2 * Math.PI;
  }
  angles[0] -= mountYaw;
  if (!angles.every(Number.isFinite))
    throw new RangeError("FR10 cannot reach " + pose.label);
  if (!(pose.rail >= left + 0.175 && pose.rail <= right - 0.175))
    throw new RangeError("Carriage outside rail at " + pose.label);
  return angles;
}

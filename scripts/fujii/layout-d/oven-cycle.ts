// Option C keeps the fork facing the oven as the tray moves to the adjacent rack.
const ovenTrayX = inlinePrep ? -2.04 : -1.22;
const ovenRailX = ovenTrayX + 0.43;
const linePickup = [
  [0, "Align with raw pies", -1.13, 0.94, -1.17, turn, -0.7, 90],
  [2, "Slide under prep tray", -1.13, 0.94, -1.71, turn, -0.7, 90],
  [2.5, "Engage fork", -1.13, 0.94, -1.71, turn, -0.7, 90],
  [3.3, "Lift raw pies", -1.13, 0.99, -1.71, turn, -0.7, 90],
  [5.8, "Clear prep bench", -1.13, 0.99, -1.12, turn, -0.7, 90],
  [7.5, "Raise to oven", -1.13, 1.206, -1.12, turn, -0.7, 90],
  [12, "Slide left to oven", ovenTrayX, 1.206, -1.12, turn, ovenRailX, 90],
];
function ovenWaypoint(row) {
  if (!inlinePrep) return row;
  const [time, label, x, y, z, yaw, rail] = row;
  const gripY = y === 1.178 ? 1.195 : y;
  return [time, label, ovenTrayX, gripY, z, yaw, rail + ovenTrayX - x, 90];
}
const cPath = [
  ...(inlinePrep ? linePickup : trayPath.filter((p) => p[0] < 13)),
  ...trayPath.filter((p) => p[0] >= 13 && p[0] <= 20.6).map(ovenWaypoint),
  ...trayPath.filter((p) => p[0] >= 26.7 && p[0] <= 34.4).map(ovenWaypoint),
  [
    35.6,
    "Raise to cooling shelf 3",
    ovenTrayX,
    1.294,
    -1.12,
    turn,
    ovenRailX,
    100,
  ],
  [38.9, "Slide across to rack", -0.46, 1.294, -1.12, turn, -0.035, 100],
  [42, "Load cooling rack", -0.46, 1.294, -1.84, turn, -0.035, 100],
  [42.6, "Set down to cool", -0.46, 1.278, -1.84, turn, -0.035, 100],
  [
    43.1,
    "Release tray",
    -0.46,
    inlinePrep ? 1.278 : 1.263,
    -1.84,
    turn,
    -0.035,
    100,
  ],
  [
    46,
    "Retract fork",
    -0.46,
    inlinePrep ? 1.278 : 1.263,
    -1.12,
    turn,
    -0.035,
    100,
  ],
  [47.5, "Clear rack", -0.46, 1.55, -1.12, turn, -0.035, 100],
  [50, "Return to oven", ovenTrayX, 1.55, -1.1, turn, ovenRailX, 100],
];
function easeStep(t, from, to) {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return u * u * u * (10 + u * (-15 + 6 * u));
}
function cTransfer(t) {
  const pose = sampleTransfer(t, cPath);
  const wristZ = pose.z - forkOffset * Math.cos(pose.yaw);
  const slide = Math.max(-0.105, Math.min(0.105, (wristZ + 0.965) * 0.34));
  if (inlinePrep) {
    pose.door = 90;
    // Slide onto each tab at its resting height, then close both jaws.
    const grip =
      easeStep(t, 2, 2.5) -
      easeStep(t, 16, 16.5) +
      easeStep(t, 30.8, 31.3) -
      easeStep(t, 42.6, 43.1);
    pose.label = pose.label
      .replace("Slide under", "Approach")
      .replace("Engage fork", "Close jaws")
      .replace("fork", "gripper");
    return { ...pose, slide, latch: 0, grip, drop: 0 };
  }
  return { ...pose, slide, latch: 0, grip: 0, drop: 0 };
}
// Both variants use the same spindle, 486 mm from the hinge. The raised
// adapter keeps its tab level as the lever rotates about the spindle.
const gripDepth = 0.133;
const leverLength = 0.375;
const leverEnd = 0.055;
const tabDistance = 0.164;
const tabHeight = 0.019;
function handlePose(t, closing) {
  const a = easeStep(t, 2.2, 6.2);
  const door = (inlinePrep ? 90 : 100) * a;
  const swing = (-door * Math.PI) / 180;
  const yaw = swing - (inlinePrep ? Math.PI / 2 : 0);
  const grip = easeStep(t, 0.85, 1.35) - easeStep(t, 6.9, 7.4);
  const latch = 0.35 * (easeStep(t, 1.35, 2.2) - easeStep(t, 6.2, 6.9));
  const retreat = 0.085 * (1 - easeStep(t, 0, 0.85) + easeStep(t, 7.4, 8.25));
  const contact = inlinePrep ? -tabDistance : gripDepth + forkOffset;
  const radial = inlinePrep
    ? 0.486 - leverLength * Math.sin(latch) + leverEnd + retreat + contact
    : 0.486 + 0.075 * Math.sin(latch);
  const normal = inlinePrep ? 0.0415 : 0.0415 + retreat + contact;
  const x =
    ovenTrayX - 0.25 + radial * Math.cos(swing) + normal * Math.sin(swing);
  const z = -1.472 - radial * Math.sin(swing) + normal * Math.cos(swing);
  const drop = inlinePrep ? 0 : 0.39;
  const y = inlinePrep
    ? 1.156 + leverLength * Math.cos(latch) - tabHeight
    : 1.156 + drop - 0.075 * Math.cos(latch);
  const rail = inlinePrep
    ? x - forkOffset * Math.sin(yaw) + 0.47
    : -0.48 - 0.64 * a;
  const slide = -0.08 + 0.17 * a;
  let label = closing ? "Pull door shut" : "Swing door open";
  if (t < 0.85 || t > 7.4) label = "Approach or clear handle";
  else if (t < 1.35 || t > 6.9)
    label = grip > 0.5 ? "Hold handle" : "Position jaws";
  else if (t < 2.2 || t > 6.2)
    label = t < 2.2 !== closing ? "Turn latch" : "Return latch";
  return { x, y, z, yaw, rail, door, slide, grip, latch, label, drop };
}
function blendWrist(a, b, u, label) {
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
const doorDuration = 12.25;
function operateDoor(time, closing, prep) {
  const t = closing ? doorDuration - time : time;
  if (t <= 8.25) return handlePose(t, closing);
  const released = handlePose(8.25, closing);
  const raised = { ...released, drop: 0, y: 1.55, label: "Clear handle" };
  const target = cTransfer(prep ? 0 : 20.6);
  const above = { ...target, y: 1.55 };
  if (t < 9.45)
    return blendWrist(
      released,
      raised,
      easeStep(t, 8.25, 9.45),
      "Clear door edge",
    );
  if (t < 11.35)
    return blendWrist(
      raised,
      above,
      easeStep(t, 9.45, 11.35),
      "Rotate tool above door",
    );
  return blendWrist(above, target, easeStep(t, 11.35, 12.25), "Position tool");
}
const loadEnd = doorDuration + 20.6;
const bakeStart = loadEnd + doorDuration;
const bakeEnd = bakeStart + 3;
const unloadStart = bakeEnd + doorDuration;
const unloadEnd = unloadStart + 50 - 26.7;
const cDuration = unloadEnd + doorDuration;
function besideOven(t) {
  if (t < doorDuration) return operateDoor(t, false, true);
  if (t < loadEnd) return cTransfer(t - doorDuration);
  if (t < bakeStart) return operateDoor(t - loadEnd, true, false);
  if (t < bakeEnd)
    return { ...handlePose(0, false), label: "Bake · time compressed" };
  if (t < unloadStart) return operateDoor(t - bakeEnd, false, false);
  if (t < unloadEnd) return cTransfer(26.7 + t - unloadStart);
  return operateDoor(t - unloadEnd, true, false);
}

// Concept telescopic clamp on the back of the fork. The jaw centre follows
// the same hinge and spindle transforms as the Maruzen door asset.
function buildHandleClamp(tool) {
  const dark = forkFinish(0x18354b, 0.46, 0.34);
  const steel = forkFinish(0xb9c7d1, 0.52, 0.31);
  const orange = forkFinish(0xd87b31, 0.28, 0.39);
  const mastZ = -0.047;
  const head = new THREE.Group();
  tool.add(head);
  forkBlock(
    tool,
    dark,
    0.069,
    0.092,
    0.06,
    0,
    -toolHeight + 0.039,
    mastZ,
    0.004,
  );
  const sections = [];
  for (let i = 0; i < 5; i++) {
    sections.push(
      forkBlock(
        tool,
        i % 2 ? steel : dark,
        0.058 - 0.006 * i,
        0.097,
        0.05 - 0.005 * i,
        0,
        0,
        mastZ,
        0.003,
      ),
    );
  }
  forkBlock(head, orange, 0.104, 0.036, 0.044, 0, 0, -0.06, 0.005);
  const jaws = [];
  for (const side of [-1, 1]) {
    const finger = new THREE.Group();
    head.add(finger);
    forkBlock(finger, steel, 0.013, 0.029, 0.069, 0, 0, -0.106, 0.003);
    forkBlock(
      finger,
      dark,
      0.008,
      0.026,
      0.032,
      -side * 0.009,
      0,
      -gripDepth,
      0.002,
    );
    jaws.push(finger);
  }
  return { head, sections, jaws };
}
function positionClamp({ head, sections, jaws }, { drop, grip }) {
  head.position.y = -toolHeight - drop;
  for (const [i, part] of sections.entries())
    part.position.y = head.position.y + 0.048 + (drop * i) / 5;
  for (const [i, finger] of jaws.entries())
    finger.position.x = (i ? 1 : -1) * (0.046 - 0.019 * grip);
}

// A common pair of replaceable inserts handles both the latch and the tray.
import { addGripTab, lockingTabSelected } from "./fujii-furniture";

function gripLever(oven) {
  const spindle = oven.getObjectByName("mbco4_handle");
  const steel = forkFinish(0xbac7ce, 0.66, 0.24);
  const navy = forkFinish(0x152e45, 0.4, 0.31);
  const lever = new THREE.Group();
  lever.name = "Raised latch lever";
  lever.position.z = 0.0295;
  spindle.add(lever);
  forkBlock(
    lever,
    steel,
    0.023,
    leverLength,
    0.017,
    0,
    leverLength / 2,
    0,
    0.004,
  );
  const bearing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.023, 0.023, 0.03, 32),
    navy,
  );
  bearing.rotation.x = Math.PI / 2;
  bearing.position.y = leverLength;
  lever.add(bearing);
  const swivel = new THREE.Group();
  swivel.name = "Level grip adapter";
  swivel.position.y = leverLength;
  lever.add(swivel);
  forkBlock(swivel, steel, 0.046, 0.018, 0.018, 0.023, 0, 0);
  const tab = addGripTab(swivel);
  tab.position.x = leverEnd;
  tab.rotation.y = Math.PI / 2;
  return swivel;
}

function fingertip(carrier, side, keyed) {
  const tip = new THREE.Group();
  tip.name = keyed ? "Grooved insert" : "Flat insert";
  carrier.add(tip);
  const face = forkFinish(keyed ? 0xd5843a : 0x337e80, 0.18, 0.34);
  const pad = forkFinish(0x1b2934, 0.04, 0.6);
  forkBlock(tip, face, 0.012, 0.036, 0.045, 0, 0, 0.0115, 0.002);
  for (const y of [-0.009, 0.009]) {
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0038, 0.0038, 0.003, 12),
      pad,
    );
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(side * 0.007, y, -0.002);
    tip.add(bolt);
  }
  if (keyed) {
    for (const y of [-0.009, 0.009])
      forkBlock(tip, pad, 0.006, 0.011, 0.019, -side * 0.009, y, 0.025, 0.001);
  } else
    forkBlock(tip, pad, 0.006, 0.028, 0.019, -side * 0.009, 0, 0.025, 0.001);
  return tip;
}

function parallelHead(tool, seat, steel, dark, orange) {
  const head = new THREE.Group();
  head.name = "Parallel gripper";
  head.position.y = tabHeight - toolHeight;
  tool.add(head);
  forkBlock(head, dark, 0.143, 0.061, 0.068, 0, 0, 0.024, 0.009);
  forkBlock(head, steel, 0.141, 0.042, 0.01, 0, 0, 0.059, 0.002);
  forkBlock(head, dark, 0.124, 0.017, 0.004, 0, 0, 0.065, 0.001);
  forkBlock(head, orange, 0.055, 0.004, 0.032, 0, 0.031, 0.021, 0.002);
  const fingers = [];
  for (const side of [-1, 1]) {
    const jaw = new THREE.Group();
    jaw.name = side < 0 ? "Left jaw" : "Right jaw";
    head.add(jaw);
    forkBlock(jaw, dark, 0.027, 0.036, 0.019, 0, 0, 0.076, 0.003);
    forkBlock(jaw, steel, 0.015, 0.026, 0.065, 0, 0, 0.112, 0.003);
    const socket = new THREE.Group();
    socket.position.z = forkOffset - tabDistance - 0.025;
    jaw.add(socket);
    fingers.push({
      side,
      jaw,
      keyed: fingertip(socket, side, true),
      flat: fingertip(socket, side, false),
    });
  }
  seat.rotation.y = Math.PI;
  return fingers;
}

const useLockingTab = lockingTabSelected(new URL(location.href).searchParams);
function setJawGap(fingers, grip, keyed) {
  const opening = 0.076 - (keyed || useLockingTab ? 0.032 : 0.026) * grip;
  for (const finger of fingers) {
    finger.jaw.position.x = finger.side * (opening / 2 + 0.012);
    finger.keyed.visible = keyed;
    finger.flat.visible = !keyed;
  }
  return Math.round(opening * 1000);
}

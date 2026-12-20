// Concept dimensions in metres. The steel stand carries the oven independently.
function storageLabel(parent, text, x, y, z, width = 0.14) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fcf6ea";
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = "#142d44";
  ctx.font = "600 78px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(text, 256, 94, 470);
  luminousFace(parent, canvas, width, width / 4).position.set(x, y, z);
}

function equipmentDrawer(parent, name, x, y, z, width, height, steel) {
  const drawer = new THREE.Group();
  drawer.name = name;
  drawer.position.set(x, y, z);
  parent.add(drawer);
  block(drawer, steel, width, height, 0.033, 0, 0, 0, 0.006);
  block(
    drawer,
    navyHandle(),
    width * 0.72,
    0.033,
    0.017,
    0,
    height / 2 - 0.047,
    0.023,
    0.004,
  );
  block(
    drawer,
    steel,
    width - 0.032,
    0.014,
    0.51,
    0,
    -height / 2 + 0.019,
    -0.27,
  );
  for (const side of [-1, 1])
    block(
      drawer,
      steel,
      0.012,
      height * 0.65,
      0.51,
      side * (width / 2 - 0.022),
      -height * 0.14,
      -0.27,
    );
  return drawer;
}

function drawerHousing(unit, width, bottom, top, back, front) {
  const dark = navyHandle();
  const height = top - bottom;
  const depth = front - back;
  const center = (top + bottom) / 2;
  block(unit, dark, width, height, 0.016, 0, center, back + 0.008);
  for (const side of [-1, 1])
    block(
      unit,
      dark,
      0.011,
      height,
      depth,
      (side * (width - 0.011)) / 2,
      center,
      (front + back) / 2,
    );
  for (const y of [bottom + 0.005, top - 0.005])
    block(unit, dark, width, 0.01, depth, 0, y, (front + back) / 2);
}

function drawerFreezer(stand, steel) {
  const unit = new THREE.Group();
  unit.name = "Drawer freezer";
  stand.add(unit);
  drawerHousing(unit, 0.6, 0.07, 0.78, -0.22, 0.33);
  block(unit, steel, 0.58, 0.103, 0.51, 0, 0.14, 0.062);
  for (const x of [-0.25, 0.25])
    for (const z of [-0.17, 0.29])
      block(unit, steel, 0.038, 0.07, 0.038, x, 0.035, z);
  block(unit, steel, 0.6, 0.117, 0.035, 0, 0.132, 0.347);
  for (let i = 0; i < 5; i++)
    block(
      unit,
      navyHandle(),
      0.38,
      0.007,
      0.004,
      -0.075,
      0.098 + i * 0.017,
      0.366,
    );
  storageLabel(unit, "−18°C", 0.207, 0.136, 0.366, 0.115);
  for (const y of [0.336, 0.625]) {
    const drawer = equipmentDrawer(
      unit,
      "Freezer " + (y > 0.5 ? "top" : "base"),
      0,
      y,
      0.35,
      0.59,
      0.28,
      steel,
    );
    storageLabel(drawer, y > 0.5 ? "冷凍パイ" : "冷凍生地", 0, 0, 0.018);
    for (const x of [-0.126, 0.126]) {
      block(
        drawer,
        finish(0xb4cbd1),
        0.235,
        0.19,
        0.44,
        x,
        -0.018,
        -0.266,
        0.012,
      );
      block(
        drawer,
        finish(0xe3e9e5),
        0.244,
        0.016,
        0.45,
        x,
        0.083,
        -0.266,
        0.006,
      );
    }
  }
}

function dryStorage(room, steel) {
  const unit = new THREE.Group();
  unit.name = "Dry storage";
  unit.position.set(-1.761, 0, -1.755);
  room.add(unit);
  drawerHousing(unit, 0.33, 0.048, 0.805, -0.32, 0.26);
  for (const [name, label, y, tint] of [
    ["Flour", "小麦粉", 0.21, 0xf3dfbc],
    ["Sugar", "砂糖", 0.516, 0xf9f6eb],
  ] as const) {
    const drawer = equipmentDrawer(
      unit,
      name,
      0,
      y,
      0.281,
      0.325,
      0.297,
      steel,
    );
    storageLabel(drawer, label, 0, 0, 0.018);
    block(drawer, finish(tint), 0.253, 0.218, 0.432, 0, -0.015, -0.26, 0.017);
    block(
      drawer,
      finish(0xf9f7f0),
      0.266,
      0.018,
      0.447,
      0,
      0.102,
      -0.26,
      0.006,
    );
    block(drawer, navyHandle(), 0.089, 0.012, 0.029, 0, 0.117, -0.26);
  }
  const tray = equipmentDrawer(
    unit,
    "Scales",
    0,
    0.733,
    0.281,
    0.325,
    0.121,
    steel,
  );
  storageLabel(tray, "はかり", 0, -0.022, 0.018, 0.1);
  for (const [z, size] of [
    [-0.155, 0.209],
    [-0.385, 0.14],
  ]) {
    block(tray, navyHandle(), size, 0.028, size, 0, -0.018, z, 0.006);
    block(
      tray,
      steel,
      size - 0.013,
      0.009,
      size - 0.048,
      0,
      0.001,
      z - 0.018,
      0.004,
    );
    block(
      tray,
      finish(0x98bbb4),
      0.06,
      0.003,
      0.02,
      0,
      -0.002,
      z + size / 2 - 0.02,
    );
  }
}

function compactDishwasher(room, steel) {
  const unit = new THREE.Group();
  unit.name = "Hoshizaki JWE-300TB";
  const { x, z, width, depth, openDepth } = contour.dishwasher;
  unit.position.set(x, 0, z);
  room.add(unit);
  const dark = navyHandle();
  for (const side of [-1, 1]) {
    for (const footZ of [-0.17, 0.17])
      block(unit, steel, 0.034, 0.06, 0.034, side * 0.18, 0.03, footZ);
    block(unit, steel, 0.024, 0.762, depth - 0.04, side * 0.213, 0.441, -0.02);
    block(unit, dark, 0.01, 0.008, 0.37, side * 0.17, 0.448, -0.008);
  }
  block(unit, steel, width, 0.372, depth, 0, 0.246, 0, 0.006);
  block(unit, dark, 0.148, 0.076, 0.004, 0.105, 0.273, 0.226);
  block(unit, steel, 0.142, 0.07, 0.006, 0.105, 0.273, 0.228);
  block(unit, steel, 0.405, 0.32, 0.018, 0, 0.592, -0.214);
  block(unit, steel, width, 0.076, depth, 0, 0.792, 0, 0.004);
  block(unit, dark, 0.392, 0.048, 0.005, 0, 0.791, 0.226, 0.003);
  storageLabel(unit, "HOSHIZAKI", -0.118, 0.792, 0.229, 0.13);
  for (const keyX of [0.035, 0.078, 0.121, 0.164])
    block(
      unit,
      finish(keyX === 0.164 ? 0x85cebe : 0xc7d9e2),
      0.024,
      0.016,
      0.005,
      keyX,
      0.79,
      0.23,
    );

  // Wall-supported stainless top with a 12 mm gap above the 830 mm machine.
  block(unit, steel, 0.46, 0.008, 0.57, 0, 0.846, -0.015, 0.002).name =
    "Stainless worktop";
  block(unit, steel, 0.452, 0.075, 0.009, 0, 0.805, -0.291);
  const door = new THREE.Group();
  door.name = "Dishwasher door";
  door.position.set(0, 0.436, 0.213);
  unit.add(door);
  const leaf = openDepth - depth + 0.012;
  block(door, steel, 0.446, leaf, 0.024, 0, leaf / 2, 0, 0.005);
  block(door, dark, 0.343, 0.036, 0.04, 0, 0.26, 0.032, 0.009);
  block(door, steel, 0.365, 0.266, 0.008, 0, 0.155, -0.016);
  const rack = new THREE.Group();
  rack.name = "Dish rack";
  unit.add(rack);
  const wire = finish(0xd5e0e4);
  for (let i = -6; i <= 6; i++) {
    block(rack, wire, 0.35, 0.005, 0.005, 0, 0.461, i * 0.0285);
    block(rack, wire, 0.005, 0.005, 0.35, i * 0.0285, 0.466, 0);
    for (const side of [-1, 1])
      block(rack, wire, 0.005, 0.074, 0.005, i * 0.0285, 0.499, side * 0.172);
  }
  for (const side of [-1, 1])
    block(rack, wire, 0.35, 0.008, 0.006, 0, 0.536, side * 0.172);
}

export function sinkStorage(sink) {
  const steel = finish(0xbac4c8, 0.58, 0.32);
  const dark = navyHandle();
  const tank = new THREE.Group();
  tank.name = "Hoshizaki BT-1F";
  tank.position.set(0, 0.006, 0.018);
  sink.add(tank);
  block(tank, steel, 0.25, 0.35, 0.4, 0, 0.275, 0, 0.005);
  for (const side of [-1, 1]) {
    for (const footZ of [-0.153, 0.153])
      block(tank, steel, 0.026, 0.1, 0.026, side * 0.08, 0.05, footZ);
    for (let i = 0; i < 6; i++)
      block(
        tank,
        dark,
        0.002,
        0.005,
        0.07,
        side * 0.125,
        0.12 + i * 0.012,
        0.13,
      );
  }
  block(tank, dark, 0.094, 0.25, 0.004, -0.055, 0.32, 0.2);
  storageLabel(tank, "BT-1F", -0.055, 0.383, 0.203, 0.073);
  const dial = part(
    tank,
    new THREE.CylinderGeometry(0.026, 0.026, 0.012, 32),
    steel,
    -0.055,
    0.274,
    0.208,
  );
  dial.rotation.x = Math.PI / 2;
  block(tank, dark, 0.013, 0.013, 0.005, -0.055, 0.42, 0.204);
  for (const [x, z] of [
    [0.063, 0.141],
    [0.012, -0.09],
    [0.012, 0.002],
    [-0.058, 0.116],
  ])
    part(
      tank,
      new THREE.CylinderGeometry(0.012, 0.012, 0.04, 24),
      brass,
      x,
      0.08,
      z,
    );
  for (const side of [-1, 1]) {
    block(sink, steel, 0.405, 0.019, 0.302, side * 0.355, 0.19, 0.117);
    block(sink, steel, 0.022, 0.176, 0.022, side * 0.17, 0.094, 0.239);
  }
  for (const [x, label, color] of [
    [-0.346, "生ごみ", 0x536e64],
    [0.346, "一般ごみ", 0x364e68],
  ] as const) {
    const bin = new THREE.Group();
    bin.name = label;
    bin.position.set(x, 0.2, 0.15);
    sink.add(bin);
    block(bin, finish(0xe4e2dc), 0.33, 0.245, 0.235, 0, 0.123, 0, 0.013);
    block(bin, finish(color), 0.34, 0.022, 0.244, 0, 0.254, 0, 0.008);
    block(bin, finish(color), 0.117, 0.024, 0.024, 0, 0.233, 0.123, 0.004);
    storageLabel(bin, label, 0, 0.134, 0.119, 0.164);
  }
}

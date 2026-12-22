// The diagonal follows the window wall. Local +X runs from the POS to coffee.
function diagonalCounter(parent, room) {
  const angle = Math.atan2(0.74, 3.15);
  const run = new THREE.Group();
  run.name = "Diagonal service";
  run.position.set(-0.34, 0, -1.46);
  run.rotation.y = Math.PI / 2 - angle;
  run.scale.x = -1;
  parent.add(run);
  run.add(room);
  room.position.set(-contour.start, 0, -contour.doughCentre);
  for (const name of ["pos", "espresso", "grinder"])
    room.getObjectByName(name).scale.x = -1;
  const steel = finish(0xc1cbce, 0.51, 0.38);
  const oak = paleOak();
  const blue = navyHandle();
  block(run, steel, 1.2, 0.04, 0.09, 1.9, 0.83, 0.305);
  block(run, blue, 1.2, 0.63, 0.025, 1.9, 0.61, 0.334);
  block(run, oak, 1.2, 0.032, 0.075, 1.9, 0.94, 0.328);
  // A short return shields the rear service area and holds takeaway supplies.
  block(parent, blue, 1.64, 1.94, 0.065, 0.16, 0.97, -1.59);
  block(parent, oak, 1.65, 0.026, 0.075, 0.16, 1.95, -1.59);
  block(parent, blue, 0.86, 0.83, 0.365, 0.517, 0.415, -1.37);
  block(parent, oak, 0.89, 0.035, 0.38, 0.517, 0.85, -1.37);
  for (let i = 0; i < 3; i++)
    block(
      parent,
      finish(0xb98c59),
      0.19,
      0.12,
      0.2,
      0.29 + i * 0.218,
      0.93,
      -1.37,
      0.005,
    );
}
function levelKitchen(parent, room) {
  const steel = finish(0xc1cbce, 0.51, 0.38);
  if (contour.across) {
    room.position.z = 0.5 - contour.doughCentre;
    const screen = navyHandle();
    block(parent, screen, 1.22, 0.65, 0.035, -1.81, 0.413, 0.82);
    block(parent, screen, 1.22, 0.6, 0.042, -1.81, 1.15, 0.82);
    block(parent, paleOak(), 1.23, 0.025, 0.055, -1.81, 1.46, 0.82);
    for (const x of [-2.37, -1.25])
      for (const z of [0.2, 0.77])
        block(parent, steel, 0.036, 0.81, 0.036, x, 0.405, z);
    block(parent, steel, 0.55, 0.04, 0.58, -1.285, 0.83, -1.91);
    for (const x of [-1.51, -1.06])
      for (const z of [-2.15, -1.67])
        block(parent, steel, 0.028, 0.82, 0.028, x, 0.41, z);
  } else diagonalCounter(parent, room);
  const stoveAtEnd = new URL(location.href).searchParams.get("stove") === "end";
  const stove = stoveAtEnd ? [2.1, 0.54] : [1.55, 0.66];
  const supports = contour.across ? [[-0.97, 0.64]] : [[-1.04, 0.55], stove];
  for (const [z, length] of supports) {
    block(parent, steel, 0.58, 0.04, length, -2.13, 0.83, z);
    block(parent, steel, 0.55, 0.025, length, -2.13, 0.17, z);
    for (const x of [-2.38, -1.88])
      for (const end of [-1, 1])
        block(
          parent,
          steel,
          0.028,
          0.82,
          0.028,
          x,
          0.41,
          z + end * (length / 2 - 0.04),
        );
  }
  const rack = new THREE.Group();
  parent.add(rack);
  if (contour.across) rack.position.set(-1.285, 0, -1.91);
  else rack.position.set(-2.13, 0, -1.04);
  rack.rotation.y = Math.PI / 2;
  for (const x of [-0.224, 0.224])
    for (const z of [-0.18, 0.18])
      block(rack, steel, 0.019, 0.55, 0.019, x, 1.12, z);
  for (let i = 0; i < 4; i++)
    studyTray(rack, 0, 0.9 + i * 0.13, 0, steel, finish(0xc67937));

  const ceiling = new THREE.Group();
  ceiling.name = "Level ceiling";
  parent.add(ceiling);
  slab(
    ceiling,
    BAKERY_FLOOR_PLANS["mukojima-fujii-102"].polygon,
    cafeCeiling,
    cafeCeiling + 0.016,
    finish(0xfffbf4),
  );
}
function diagonalSeating(pose, brass, frame) {
  const angle = Math.atan2(0.74, 3.15);
  const shift = (4.38 - contour.windowLength) / 2;
  const bench = contour.windowBench;
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  group.position.set(
    bench.x + shift * Math.sin(angle),
    0,
    bench.z - shift * Math.cos(angle),
  );
  group.rotation.y = bench.rotY;
  group.userData.fitPose = {
    position: group.position.clone(),
    yaw: group.rotation.y,
  };
  const four = new URL(location.href).searchParams.get("tables") !== "5";
  const pitch = 4.38 / 5;
  const seats = [-2, -1, 0, 1, 2].map((i) => i * pitch);
  const run = seatRun(
    { id: pose.id, x: 0, z: 0, rotY: 0 },
    brass,
    frame,
    4.38,
    pitch,
    seats,
    contour.endSlope,
  );
  addDiningChairs(run, "Window", brass);
  if (new URL(location.href).searchParams.get("chairs") === "out") {
    for (const chair of run.children)
      if (chair.name === "movable-chair") chair.position.z += 0.2;
  }
  if (four) {
    const tables = run.children.filter((c) => c.name === "banquette-table");
    const center = -1.5 * pitch;
    for (const table of tables.slice(0, 2)) table.visible = false;
    block(
      run,
      tables[0].material,
      pitch + 0.55,
      0.035,
      0.48,
      center,
      0.713,
      0.256,
      0.016,
    );
  }
  group.add(run);
  return group;
}

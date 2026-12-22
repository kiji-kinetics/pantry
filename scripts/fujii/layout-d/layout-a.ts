// Layout A is a separate fit study. All heights use the timber floor as datum.
async function fitLongKitchen(parent, room, loader) {
  const steel = finish(0xc7d0d3, 0.52, 0.36);
  // In the upper-floor run the prep bench is at the rear, coffee at the entrance.
  room.rotation.y = Math.PI / 2;
  room.scale.x = -1;
  // Keep the controls and lettering on the actual appliance models readable.
  for (const name of ["pos", "espresso", "grinder", "PIES"]) {
    const item = room.getObjectByName(name);
    if (item) item.scale.x = -1;
  }
  const back = new THREE.Group();
  back.name = "Lower kitchen";
  parent.add(back);
  const bench = new THREE.Group();
  bench.rotation.y = Math.PI / 2;
  bench.position.set(-0.19, 0, -2.92);
  back.add(bench);
  await iceAndDrawers(bench, loader, steel);
  if (contour.stations) {
    // Leave the front of the compact fridge clear in the narrow return.
    block(back, steel, 0.6, 0.04, 0.65, -2.12, 0.83, 1.045, 0.004);
    block(back, steel, 0.58, 0.025, 0.63, -2.12, 0.18, 1.045);
    for (const x of [-2.38, -1.86])
      for (const z of [0.76, 1.33])
        block(back, steel, 0.03, 0.81, 0.03, x, 0.405, z);
  }
  compactDishwasher(parent, steel);
  const railRoom = new THREE.Group();
  railRoom.rotation.y = Math.PI / 2;
  railRoom.scale.x = -1;
  railRoom.position.set(-0.19, 0, 0.17);
  railRoom.userData.drop = contour.drop;
  back.add(railRoom);
  await gantryStudy(railRoom, loader);
  const carriage = railRoom.getObjectByName("FR10 carriage");
  carriage.parent.position.x = carriage.userData.stops.Park;
  for (const [index, angle] of carriage.userData.park.entries())
    carriage
      .getObjectByName("fairino-fr10__j" + (index + 1))
      .rotation.set(0, angle, 0);
  const overhead = new THREE.Group();
  overhead.name = "A overhead";
  parent.add(overhead);
  const oak = paleOak();
  const joinery = new THREE.Group();
  joinery.name = "A upper joinery";
  overhead.add(joinery);
  block(
    room,
    navyHandle(),
    0.016,
    0.291,
    0.7,
    -0.615,
    0.146,
    contour.doughCentre,
  ).name = "Section plinth";
  suspendedCornerMenu(joinery, oak);
  const cabinets = new THREE.Group();
  cabinets.rotation.y = Math.PI / 2;
  cabinets.position.set(0, 0, -0.82 + contour.prepX);
  joinery.add(cabinets);
  doughCabinets(cabinets, oak);
  const hoodMount = new THREE.Group();
  hoodMount.rotation.y = Math.PI / 2;
  hoodMount.position.set(-0.19, 0, contour.ovenX - 1.76);
  overhead.add(hoodMount);
  ovenHood(hoodMount);
  // Soft reflected light from the window and the overhead task lights.
  fixtureLight(overhead, 1.33, 1.99, 1.24, 2.1, 4.2);
  fixtureLight(overhead, -1.22, 2.18, -0.72, 1.55, 3.6);
  fixtureLight(overhead, 0.65, 2.13, -0.58, 1.2, 3);
  const lamp = new THREE.MeshBasicMaterial({
    color: 0xfffaf1,
    toneMapped: false,
  });
  linearPendant(overhead, oak, lamp, 1.46, 1.69, -1.8, 2.2, 2.43);
  const logo = cafeLettering(parent, "Kiji", 0.81, 0.405, true);
  logo.rotation.y = Math.PI / 2;
  logo.position.set(-2.4, 1.57, 0.04);
  const tile = whiteTileGlaze();
  tileWall(parent, tile, -2.42, 2.37, -2.42, -2.22);
  tileWall(parent, tile, -2.42, -2.22, -0.66, -2.22);
  const roof = new THREE.Group();
  roof.name = "A ceiling";
  parent.add(roof);
  slab(
    roof,
    BAKERY_FLOOR_PLANS["mukojima-fujii-102"].polygon,
    cafeCeiling,
    cafeCeiling + 0.016,
    finish(0xfffbf4),
  );
}

// A faces the entrance. B and C share its straight customer-side tile line.
function entranceDisplay(room) {
  caseGlass.color.setHex(0xd5eced);
  caseGlass.opacity = 0.082;
  caseGlass.roughness = 0.11;
  const navy = navyHandle();
  const { start, knee, frontZ, rearZ, doughCentre, radius } = contour;
  const curve = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i * Math.PI) / 48;
    curve.push([
      knee + radius * Math.sin(a),
      doughCentre + radius * Math.cos(a),
    ]);
  }
  const glassEdge = [[start, frontZ], ...curve, [start, rearZ]];
  const face = [[-2.24, frontZ], ...curve, [start, rearZ]];
  slab(room, glassEdge, 0.01, 0.3, navy);
  curvedFront(room, face, 0.04, 0.26);
  const coffee = [
    [-1.02, rearZ],
    [start, rearZ],
    [start, frontZ],
    [-1.02, frontZ],
  ];
  slab(room, coffee, 0.015, 0.82, navy);
  slab(room, coffee, 0.82, 0.85, finish(0xfffaf2, 0, 0.22));
  curvedFront(
    room,
    [
      [-2.24, frontZ],
      [start, frontZ],
    ],
    0.3,
    0.52,
  );
  sinkScreen(room);
  const steel = finish(0x525759, 0.36, 0.32);
  const light = new THREE.MeshBasicMaterial({
    color: 0xffedcc,
    toneMapped: false,
  });
  for (const y of [0.32, 0.578]) {
    slab(room, glassEdge, y - 0.02, y, steel);
    displayLighting(room, y);
    fixtureLight(room, knee, y + 0.205, doughCentre, 0.16, 0.67);
    curvedBand(room, curve, light, -0.012, -0.002, y + 0.229, 0.008);
    curvedBand(room, glassEdge, navy, -0.008, 0.008, y - 0.02, 0.02);
    pastryTray(
      room,
      [knee + 0.11, frontZ - 0.14],
      [knee + 0.11, rearZ + 0.14],
      y + 0.004,
      y > 0.4 ? 1 : 0,
      3,
    );
  }
  ribbon(
    room,
    lineAt(glassEdge, 0.83),
    lineAt(glassEdge, 0.32),
    caseGlass,
    "display-glass",
  );
  slab(room, glassEdge, 0.83, 0.85, caseGlass);
  const hot = new THREE.Group();
  room.add(hot);
  stockPies(hot, [0.321, 0.579]);
  coffeeTools(room);
  room.getObjectByName("Coffee tools").position.x =
    -contour.coffeeSplit - 0.015;
}

// Local X follows the two bowls. The screen sits between the tap and the seats.
function sinkScreen(room) {
  const screen = new THREE.Group();
  screen.name = "Sink splash screen";
  screen.position.set(-1.63, 0, contour.frontZ - 0.03);
  room.add(screen);
  const width = contour.doughLength;
  const base = contour.panelTop;
  const height = cabinetBase - base;
  const trim = finish(0x466071, 0.57, 0.32);
  wallTileCoordinates(
    block(screen, navyWallTile(), width, base, 0.052, 0, base / 2, 0),
  );
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xbde7ed,
    transparent: true,
    opacity: 0.19,
    roughness: 0.08,
    clearcoat: 1,
    depthWrite: false,
  });
  block(
    screen,
    glass,
    width - 0.02,
    height - 0.02,
    0.012,
    0,
    base + height / 2,
    0,
  ).name = "Clear sink glass";
  // Suspend the drainer from the cabinet underside, clear of the glass.
  const rackTop = 1.65;
  for (const side of [-1, 1]) {
    for (const depth of [-0.11, -0.29]) {
      block(
        screen,
        trim,
        0.012,
        cabinetBase - rackTop,
        0.012,
        side * 0.52,
        (cabinetBase + rackTop) / 2,
        depth,
      );
    }
    block(
      screen,
      trim,
      0.014,
      height,
      0.018,
      (side * (width - 0.014)) / 2,
      base + height / 2,
      0,
    );
    block(
      screen,
      trim,
      width,
      0.014,
      0.021,
      0,
      base + height / 2 + (side * (height - 0.014)) / 2,
      0,
    );
  }
}

// Both faces carry the complete menu. The curved oak corner is free of text.
function suspendedCornerMenu(parent, oak) {
  const mount = new THREE.Group();
  mount.name = "Wraparound menu";
  mount.position.set(-0.04, 2.22, 1.37);
  parent.add(mount);
  const radius = 0.24;
  const tilt = THREE.MathUtils.degToRad(18);
  const height = 0.39;
  const depth = 0.045;
  const halfRise = (height / 2) * Math.cos(tilt);
  const lip = (height / 2) * Math.sin(tilt);
  const art = menuArtwork();
  const trim = navyHandle();
  for (const [yaw, width] of [
    [0, 1.08],
    [Math.PI / 2, 1.36],
  ]) {
    const face = new THREE.Group();
    face.rotation.y = yaw;
    mount.add(face);
    const center = yaw === 0 ? -width / 2 : width / 2;
    const sign = new THREE.Group();
    sign.position.set(center, 0, radius);
    sign.rotation.x = tilt;
    face.add(sign);
    block(sign, oak, width, height, depth, 0, 0, 0, 0.004);
    const screen = luminousFace(sign, art, width - 0.032, height - 0.035);
    screen.position.z = depth / 2 + 0.001;
    screen.material.transparent = false;
    screen.material.depthWrite = true;
    const drop = cafeCeiling - mount.position.y - halfRise;
    for (const side of [-1, 1]) {
      const x = center + side * width * 0.35;
      block(
        face,
        trim,
        0.017,
        drop + 0.018,
        0.017,
        x,
        halfRise + drop / 2 - 0.009,
        radius + lip,
      );
      part(
        face,
        new THREE.CylinderGeometry(0.038, 0.038, 0.014, 24),
        trim,
        x,
        halfRise + drop - 0.007,
        radius + lip,
      );
    }
  }
  const profile = [];
  for (const [y, z] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    profile.push(
      new THREE.Vector2(
        radius + y * lip + ((z * depth) / 2) * Math.cos(tilt),
        y * halfRise - ((z * depth) / 2) * Math.sin(tilt),
      ),
    );
  }
  const bend = new THREE.LatheGeometry(profile, 48, 0, Math.PI / 2);
  const wood = oak.clone();
  wood.side = THREE.DoubleSide;
  part(mount, bend, wood, 0, 0, 0);
}

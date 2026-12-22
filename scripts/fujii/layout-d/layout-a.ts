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
  const menu = new THREE.Group();
  menu.rotation.y = Math.PI / 2;
  menu.position.set(0, 0, 0.69);
  joinery.add(menu);
  suspendMenus(menu, oak);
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
  const lamp = new THREE.MeshBasicMaterial({
    color: 0xfffaf1,
    toneMapped: false,
  });
  linearPendant(overhead, oak, lamp, 1.25, 1.69, -1.8, 2.2);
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

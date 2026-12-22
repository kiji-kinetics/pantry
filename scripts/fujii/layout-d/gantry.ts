import fr10StudyUrl from "../../../../../assets/bakery-robots/fairino-fr10/robot.glb?url";

// Options A and C support tray transfer replays.
async function gantryStudy(room, loader) {
  const choice = contour.layoutA
    ? "stack"
    : new URL(location.href).searchParams.get("gantry");
  if (!["stack", "left", "oven", "line"].includes(choice)) return;
  const study = new THREE.Group();
  study.name = "Tray transfer study";
  room.add(study);
  const steel = finish(0xafbec5, 0.57, 0.32);
  const enamel = finish(0xf5ecdf, 0.19, 0.32);
  const navy = navyHandle();
  const copper = finish(0xc66539, 0.34, 0.42);
  const rackByOven = choice === "oven" || contour.inlinePrep;
  const stacked = choice === "stack";
  const rackX = contour.layoutA
    ? -1.13
    : rackByOven
      ? -0.46
      : stacked
        ? -1.26
        : -2.17;
  const rackZ = contour.layoutA ? -1.68 : rackByOven ? -1.84 : -0.43;
  const pickupX = contour.inlinePrep
    ? contour.prepBayX
    : choice === "left"
      ? -1.53
      : -1.26;
  const pickupZ = contour.layoutA ? rackZ : contour.inlinePrep ? -1.71 : -0.43;
  const rack = new THREE.Group();
  rack.name = "Four cooling trays";
  rack.position.set(rackX, 0, rackZ);
  study.add(rack);
  if (rackByOven || contour.layoutA) rack.rotation.y = Math.PI;
  const first = stacked ? 1.145 : 1.04;
  const top = first + 0.45;
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const bottom = rackByOven ? 0.006 : 0.85;
      block(
        rack,
        steel,
        0.023,
        top - bottom,
        0.023,
        side * 0.218,
        (top + bottom) / 2,
        end * 0.172,
      );
      if (rackByOven)
        block(
          rack,
          navy,
          0.036,
          0.023,
          0.036,
          side * 0.218,
          0.017,
          end * 0.172,
        );
    }
    if (rackByOven)
      block(rack, steel, 0.44, 0.024, 0.024, 0, 0.21, side * 0.172);
  }
  block(rack, steel, 0.46, 0.014, 0.37, 0, top, 0);
  for (let i = 0; i < 4; i++) {
    const y = first + 0.119 * i;
    for (const side of [-1, 1])
      block(rack, steel, 0.034, 0.012, 0.345, side * 0.199, y - 0.006, 0);
    if (i !== 2) studyTray(rack, 0, y, 0, steel, copper);
  }
  for (const side of [-1, 1])
    block(study, navy, 0.03, 0.09, 0.32, pickupX + side * 0.19, 0.895, pickupZ);
  const load = new THREE.Group();
  load.name = "Transfer tray";
  load.position.set(pickupX, 0.94, pickupZ);
  study.add(load);
  const pastry = finish(0xf5ecdf);
  studyTray(load, 0, 0, 0, steel, pastry);
  load.userData.pastry = pastry;

  // Match the existing gantry's cross-section and mounting height. Shorten the beam per layout.
  const left = contour.layoutA
    ? -2.2
    : Math.min(pickupX, rackX, contour.ovenX) - 0.25;
  const parkX = contour.layoutA ? -0.82 : -0.7;
  const right = rackByOven ? 0.21 : Math.max(parkX, rackX) + 0.25;
  const beam = new THREE.Group();
  beam.name = "Overhead rail";
  beam.position.set(
    (left + right) / 2,
    contour.layoutA ? 2.38 + room.userData.drop : 2.38,
    choice === "left" ? -0.945 : -0.875,
  );
  study.add(beam);
  const length = right - left;
  block(beam, enamel, length, 0.092, 0.192, 0, 0.184, 0);
  for (const side of [-1, 1]) {
    block(beam, navy, length, 0.018, 0.025, 0, 0.137, side * 0.072);
    block(beam, steel, length, 0.012, 0.009, 0, 0.178, side * 0.097);
    const anchor = side * (length / 2 - 0.074);
    block(beam, steel, 0.126, 0.04, 0.21, anchor, 0.25, 0);
    block(
      beam,
      copper,
      0.023,
      0.102,
      0.2,
      side * (length / 2 - 0.012),
      0.184,
      0,
    );
  }
  const carriage = new THREE.Group();
  carriage.name = "FR10 carriage";
  const trolley = new THREE.Group();
  trolley.name = "Rail trolley";
  beam.add(trolley);
  trolley.add(carriage);
  if (rackByOven) {
    block(trolley, navy, 0.35, 0.024, 0.25, 0, 0.116, 0, 0.004);
    for (const side of [-1, 1]) {
      block(trolley, steel, 0.039, 0.029, 0.5, side * 0.132, 0.094, 0, 0.004);
      for (const end of [-1, 1])
        block(
          trolley,
          copper,
          0.046,
          0.04,
          0.014,
          side * 0.132,
          0.093,
          end * 0.244,
          0.002,
        );
    }
    block(carriage, navy, 0.32, 0.019, 0.247, 0, 0.076, 0);
  } else block(carriage, navy, 0.35, 0.036, 0.26, 0, 0.11, 0, 0.007);
  block(carriage, enamel, 0.26, 0.077, 0.236, 0, 0.055, 0, 0.01);
  block(carriage, copper, 0.229, 0.017, 0.225, 0, 0.0085, 0, 0.006);
  const { scene: arm } = await loader.loadAsync(fr10StudyUrl);
  carriage.add(arm);
  arm.rotation.x = Math.PI;
  carriage.userData.fold = [Math.PI - 0.1, -1.25, 2.6, -1.35, -1.57, 0];
  carriage.userData.park = [0, -0.09, 0.15, -0.12, 0, 0];
  carriage.userData.stops = {
    Park: parkX - beam.position.x,
    Prep: pickupX - beam.position.x,
    Oven: contour.ovenX - beam.position.x,
    Rack: rackX - beam.position.x,
  };
}

function studyTray(parent, x, y, z, metal, pastry) {
  if (contour.inlinePrep) {
    const front = parent.name === "Transfer tray" ? 1 : -1;
    block(parent, metal, 0.114, 0.022, 0.006, x, y + 0.012, z + front * 0.151);
    addGripTab(parent).position.set(x, y + 0.019, z + front * 0.164);
  }
  block(parent, metal, 0.4, 0.003, 0.3, x, y + 0.0015, z);
  for (const side of [-1, 1]) {
    block(parent, metal, 0.4, 0.019, 0.004, x, y + 0.011, z + side * 0.148);
    block(parent, metal, 0.004, 0.019, 0.292, x + side * 0.198, y + 0.011, z);
  }
  for (const dx of [-0.13, 0, 0.13])
    for (const dz of [-0.07, 0.07]) {
      const tin = new THREE.Group();
      tin.name = "Pie and tin";
      tin.position.set(x + dx, y + 0.003, z + dz);
      parent.add(tin);
      part(
        tin,
        new THREE.CylinderGeometry(0.058, 0.048, 0.033, 28),
        metal,
        0,
        0.0165,
        0,
      );
      const crust = part(
        tin,
        new THREE.SphereGeometry(0.059, 24, 10),
        pastry,
        0,
        0.034,
        0,
      );
      crust.scale.y = 0.24;
    }
}

// Keep the 44 mm core. Each pocket captures one pad as the jaws close.
export function lockingTabSelected(params) {
  return (
    params.get("tab") === "locking" ||
    (!params.has("tab") && params.get("physics") === "lift")
  );
}
export function addGripTab(parent) {
  const tab = new THREE.Group();
  const locking = lockingTabSelected(new URL(location.href).searchParams);
  tab.name = locking ? "Locking pickup tab" : "Ribbed pickup tab";
  parent.add(tab);
  const steel = finish(0xc7d1d6, 0.61, 0.29);
  const copper = finish(0xd47b35, 0.38, 0.36);
  block(tab, steel, 0.044, 0.029, 0.022, 0, 0, 0, 0.002);
  for (const side of [-1, 1]) {
    if (!locking) {
      block(tab, copper, 0.003, 0.005, 0.018, side * 0.0235, 0, 0, 0.0007);
      continue;
    }
    for (const end of [-1, 1]) {
      block(
        tab,
        copper,
        0.004,
        0.0025,
        0.022,
        side * 0.024,
        end * 0.016,
        0,
        0.0002,
      );
      block(
        tab,
        copper,
        0.004,
        0.0295,
        0.00125,
        side * 0.024,
        0,
        end * 0.010375,
        0.0002,
      );
    }
  }
  block(tab, copper, 0.033, 0.002, 0.017, 0, 0.015, 0, 0.001);
  return tab;
}

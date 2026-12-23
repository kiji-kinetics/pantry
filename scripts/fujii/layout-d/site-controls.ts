const siteViews = {
  Room: [[-0.13, 13.8, 0.11], [-0.13, 0, 0.109], 32],
  Recess: [[-0.49, 1.85, 2.28], [-1.77, -0.16, 0.24], 77],
  Step: [[-2.16, 1.18, -0.4], [-1.19, -0.12, -1.64], 65],
  Entrance: [[-1.54, 1.24, -1.57], [-1.55, 0.04, 1.46], 61],
  Edge: [[-2.15, 1.19, 0.57], [-0.96, -0.12, -0.04], 71],
  Storage: [[-1.57, 1.45, -0.13], [0.2, 1, -2.62], 73],
};
function lightPitInterior(s) {
  // Aim the sun through the street glazing, below the overhead slab.
  const sun = s.lighting.sun;
  sun.position.set(8, 3.6, 2.4);
  sun.color.setHex(0xfff1dd);
  sun.intensity = 2.05;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -4.8;
  sun.shadow.camera.right = sun.shadow.camera.top = 4.8;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.006;
  sun.shadow.radius = 3;
  s.renderer.shadowMap.type = THREE.PCFShadowMap;
  s.renderer.toneMapping = THREE.AgXToneMapping;
  s.renderer.toneMappingExposure = 1.38;
  s.scene.environmentIntensity = 0.36;
  s.scene.getObjectByName("sky-rim-fill-light").intensity = 0.21;
  const fill = s.scene.getObjectByName("hemisphere-fill-light");
  fill.groundColor.setHex(0xb69880);
  fill.intensity = 0.48;
  s.lighting.exteriorShadowPlane.position.y = s.comparison.low - 0.1;
}

function seatedGuests(shell) {
  const chairs = shell
    .getObjectByName("decor:decor-bench")
    .getObjectsByProperty("name", "movable-chair");
  const guests = [];
  // A pair in the rear corner and two single guests on the window bench.
  for (const i of [1, 3, 4]) {
    const chair = chairs[i];
    const diner = customer(i * 2, true, 0);
    chair.parent.add(diner);
    diner.position.set(chair.position.x, 0, -0.196);
    guests.push(diner);
  }
  const chair = chairs[1];
  chair.position.z = chair.userData.edge + 0.32;
  const companion = customer(3, true, Math.PI);
  chair.add(companion);
  companion.position.set(0, 0.022, -0.004);
  guests.push(companion);
  return guests;
}

function fitCameraViews(s, d) {
  const floor = 0.005;
  const low = floor - d.drop;
  const edge = -2.44 + d.width - d.shift;
  const stations = s.customFloorShell.root.userData.stations;
  const register = stations ? 1.22 : 0.53;
  const center = edge + 0.35;
  const top = floor + 0.85;
  const eye = 1.55;
  const staffX = edge - 0.42;
  const customerX = edge + 1.18;
  const pos = top + 0.24;
  Object.assign(siteViews, {
    Seating: [[-0.38, 1.64, 2.47], [1.12, 0.94, -0.68], 78],
    Customer: [[customerX, floor + eye, register], [staffX, pos, register], 67],
    Staff: [[staffX, low + eye, register], [customerX, pos, register], 67],
    Section: [[center, 0.79, -3.2], [center, 0.79, register], 38],
    Aisle: [
      [edge - 0.39, low + eye, 1.3],
      [edge - 0.52, low + 0.85, -1.54],
      79,
    ],
    Display: [[0.96, 1.62, 1.91], [center, 0.92, 0.04], 63],
    Kitchen: [[-0.57, 6.45, 0.02], [-0.57, 0.51, 0.019], 49],
    Coffee: [[edge - 0.47, low + eye, 0.52], [edge + 0.31, 0.92, 1.38], 66],
    Entry: [[-0.57, 1.55, 3.05], [0.02, 1, -0.42], 71],
  });
  if (stations) {
    siteViews["Tray grip"] = [[-1.77, 0.86, -0.13], [-1.96, 0.72, -0.31], 47];
    siteViews["Door grip"] = [[-1.27, 1.14, -1.58], [-1.53, 1.07, -1.835], 34];
    siteViews.Latch = [[-0.77, 0.76, -2.12], [-1.48, 0.99, -1.62], 62];
    siteViews.Side = [[2.92, 2.12, -0.48], [-1.65, 1.12, -0.48], 34];
    siteViews.Transfer = [[-0.85, 1.76, 1.36], [-1.78, 1.04, -0.93], 69];
    siteViews.Track = [[-1.4, 5.1, -0.68], [-1.4, 0, -0.681], 43];
    siteViews.Gantry = [[0.52, 1.59, 1.87], [-1.55, 1.17, -0.98], 72];
    siteViews.Prep = [[-0.95, 1.38, 1.55], [-1.75, 1.16, -0.32], 72];
    siteViews.Oven = [[-1.03, 1.24, -2.11], [-1.85, 1.22, -1.53], 89];
    siteViews.Rack = [[-0.86, 1.43, 0.55], [-1.78, 1.22, -0.93], 74];
    siteViews.Entry = [[-0.39, 1.49, 3.1], [-0.23, 1.17, 0.15], 86];
    siteViews.Menu = [[-0.37, 1.54, 2.96], [edge + 0.16, 2.13, 1.59], 48];
    siteViews.Seated = [[1.64, 1.19, 0.93], [edge + 0.62, 2.02, 0.92], 54];
    siteViews.Sink = [
      [edge - 0.93, 1.37, 0.02],
      [edge + 0.42, 1.26, -0.83],
      68,
    ];
    siteViews.Bench = [[1.76, 1.41, 0.44], [edge + 0.45, 1.21, -0.75], 70];
    siteViews.Coffee = [
      [edge - 0.48, low + eye, 1.18],
      [edge + 0.28, 0.82, 0.21],
      70,
    ];
    siteViews.Aisle = [[-0.99, 1.83, 2.25], [-1.72, 0.45, -0.53], 81];
    siteViews.Display = [[0.04, 1.42, 2.9], [-0.42, 0.76, 0.75], 65];
  }
  const staff = buildArticulatedHumanWorker(0, 0x26394a);
  poseArticulatedHumanWorker(staff, {
    facingYawRad: Math.PI / 2,
    walking: false,
    working: false,
    carrying: false,
    phase: 0,
    sitting: false,
    dtSeconds: 0,
    lookAtYawRad: 0,
    lookAtPitchRad: -0.1,
  });
  const visitor = customer(10, false, -Math.PI / 2);
  staff.root.position.set(staffX, low, register);
  visitor.position.set(customerX, floor, register);
  s.customFloorShell.root.add(staff.root, visitor);
  s.comparison = {
    staff: staff.root,
    visitor,
    edge,
    low,
    floor,
    showPeople: true,
    guests: stations ? seatedGuests(s.customFloorShell.root) : [],
  };
  if (stations) {
    const carriage = s.stationModels
      .get("pack")
      .getObjectByName("FR10 carriage");
    const tool = transferTool(
      carriage.getObjectByName("fairino-fr10__j6"),
      true,
    );
    gripper.setJawGap(tool.fingers, 1);
    const lever = gripper.gripLever(
      s.stationModels.get("bake").getObjectByName("mbco4_handle"),
      ovenLever,
    );
    s.pitArm = {
      lever,
      carriage,
      tool,
      tray: s.scene.getObjectByName("Transfer tray"),
    };
  }
  lightPitInterior(s);
}

function surveyCamera(s, bar, name) {
  const url = new URL(location.href);
  url.searchParams.set("view", name);
  history.replaceState(history.state, "", url);
  for (const item of bar.querySelectorAll("button[data-view]"))
    item.style.background = item.dataset.view === name ? "#bdded8" : "#f0ede8";
  const current = bar.querySelector('input[name="view"]');
  if (current) current.value = name;
  s.siteView = name;
  if (s.pitArm) selectPitView(s, name, url);
  s.camera.near = name === "Section" ? 3.39 : 0.01;
  if (name === "Side") s.camera.near = 3.84;
  const [eye, target, fov] = siteViews[name];
  s.controls.target.set(...target);
  s.camera.position.set(...eye);
  const aspect = s.camera.aspect;
  const ratio = name === "Room" ? 1.06 : 1.15;
  s.camera.fov =
    (360 / Math.PI) *
    Math.atan(Math.tan((fov * Math.PI) / 360) * Math.max(1, ratio / aspect));
  s.camera.zoom = 1;
  s.camera.updateProjectionMatrix();
  s.controls.update();
  s.update(s.frame);
  s.host.requestFrame();
}
function mountSite(s, bar, params) {
  const shell = s.customFloorShell.root;
  const dimensions = shell.userData.survey;
  if (shell.userData.levelFit) return levelViews(s, bar, params);
  if (dimensions.fitted) fitCameraViews(s, dimensions);
  const title = bar.querySelector("strong");
  title.textContent = "Fujii 102 · Photo estimate";
  document.getElementById("layout-toggle").textContent = "Site views";
  if (dimensions.fitted) {
    title.textContent = shell.userData.stations
      ? "A–F · 5 tables · 10 seats"
      : "Layout A · 5 tables · 9 seats";
    document.getElementById("layout-toggle").textContent = shell.userData
      .stations
      ? "A–F layout"
      : "Layout A";
    const people = document.createElement("button");
    people.textContent = "Hide people";
    people.style.cssText =
      "background:#193b50;color:white;border:none;border-radius:5px;font:inherit;cursor:pointer";
    people.onclick = () => {
      s.comparison.showPeople = !s.comparison.showPeople;
      people.textContent = s.comparison.showPeople
        ? "Hide people"
        : "Show people";
      s.host.requestFrame();
    };
    bar.append(people);
  }
  const names = dimensions.fitted
    ? [
        ...(shell.userData.stations
          ? [
              "Tray grip",
              "Door grip",
              "Latch",
              "Side",
              "Transfer",
              "Track",
              "Gantry",
              "Prep",
              "Oven",
              "Rack",
              "Menu",
              "Seated",
              "Bench",
              "Sink",
            ]
          : []),
        "Seating",
        "Customer",
        "Staff",
        "Section",
        "Display",
        "Aisle",
        "Kitchen",
        "Coffee",
        "Entry",
        "Room",
        "Storage",
      ]
    : Object.keys(siteViews);
  for (const name of names) {
    const b = document.createElement("button");
    b.textContent = name;
    b.dataset.view = name;
    b.style.cssText =
      "padding:7px 10px;font:inherit;border:none;color:inherit;border-radius:5px;cursor:pointer";
    b.onclick = surveyCamera.bind(null, s, bar, name);
    bar.append(b);
  }
  const form = document.createElement("form");
  form.style.cssText =
    "display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:6px";
  for (const key of ["floorPlan", "site", "view", "pair"]) {
    if (!params.has(key)) continue;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = key;
    input.value = params.get(key);
    form.append(input);
  }
  for (const [key, title, min, max] of [
    ["width", "Width", 125, 185],
    ["run", "Main run", 330, 415],
    ["return", "Return width", 60, 105],
    ["drop", "Drop", 15, 40],
    ...(shell.userData.stations ? [["shift", "Counter left", 0, 5]] : []),
  ]) {
    const label = document.createElement("label");
    label.textContent = title + " (cm)";
    const input = document.createElement("input");
    input.name = key;
    input.type = "number";
    input.min = min;
    input.max = max;
    input.value = Math.round(dimensions[key] * 100);
    input.style.cssText =
      "display:block;margin-top:4px;width:84px;padding:6px;border:1px solid #c6c9c6;border-radius:4px";
    label.append(input);
    form.append(label);
  }
  const apply = document.createElement("button");
  apply.textContent = "Update";
  apply.style.cssText =
    "border:0;background:#14675b;color:white;font:inherit;border-radius:5px;padding:6px 12px";
  form.append(apply);
  bar.append(form);
  const summary = document.createElement("span");
  summary.style.cssText =
    "position:fixed;right:10px;top:58px;font:600 12px system-ui;padding:10px 12px;color:#163951;background:#fffcf7ed;box-shadow:0 2px 10px #14243322;border-radius:8px;max-width:calc(100vw - 180px)";
  summary.textContent =
    "Estimate · " +
    dimensions.width.toFixed(2) +
    " × " +
    dimensions.run.toFixed(2) +
    " m + return · " +
    Math.round(dimensions.drop * 100) +
    " cm down";
  if (dimensions.fitted)
    summary.textContent =
      "Customer 85 cm  ·  Staff " +
      Math.round(85 + 100 * dimensions.drop) +
      " cm  ·  Drop " +
      Math.round(100 * dimensions.drop) +
      " cm";
  s.siteSummary = summary;
  document.body.append(summary);
  surveyCamera(
    s,
    bar,
    names.includes(params.get("view")) ? params.get("view") : names[0],
  );
  if (params.has("pair")) pairedView(s, bar, null, null);
}
function showSite(s) {
  if (s.customFloorShell.root.userData.levelFit) positionLevelStudy(s);
  else if (s.comparison) positionLayoutA(s);
  else for (const model of s.stationModels.values()) model.visible = false;
  for (const shadow of s.stationContactShadows.values()) shadow.visible = false;
  const shell = s.customFloorShell.root;
  const canopy = shell.getObjectByName("Frontage canopy");
  if (canopy) canopy.visible = s.camera.position.y < 2.65;
}

function positionLayoutA(s) {
  const { staff, visitor, edge, low, floor, showPeople } = s.comparison;
  const shell = s.customFloorShell.root;
  const name = s.siteView;
  for (const diner of s.comparison.guests)
    diner.visible = showPeople && name !== "Section" && name !== "Seated";
  staff.visible =
    showPeople &&
    [
      "Side",
      "Transfer",
      "Track",
      "Customer",
      "Section",
      "Display",
      "Room",
      "Entry",
    ].includes(name);
  visitor.visible =
    showPeople &&
    ["Staff", "Section", "Display", "Room", "Entry"].includes(name);
  for (const [id, model] of s.stationModels)
    model.visible = ["pack", "stage", "portion", "bake"].includes(id);
  const counter = s.stationModels.get("pack");
  counter.position.set(0, floor, 0);
  counter.rotation.y = 0;
  counter.getObjectByName("fujii-counter").position.set(edge + 0.665, 0, 0.81);
  counter.getObjectByName("Lower kitchen").position.y = low - floor;
  counter.getObjectByName("A ceiling").visible = s.camera.position.y < 2.65;
  const overhead = s.camera.position.y < 2.65;
  counter.getObjectByName("A overhead").visible = overhead;
  counter.getObjectByName("A upper joinery").position.x = edge + 0.65;
  counter.getObjectByName("Section plinth").visible = name === "Section";
  counter.getObjectByName("Overhead rail").visible =
    overhead || name === "Track";
  const prep = s.stationModels.get("stage");

  const oven = s.stationModels.get("bake");
  oven.position.set(-2.005, low, -1.78);
  oven.rotation.y = Math.PI / 2;
  const drinks = s.stationModels.get("portion");

  const sink = shell.getObjectByName("fixture:prep-sink");
  sink.visible = name !== "Side";
  if (shell.userData.stations) {
    prep.position.set(-2.13, low, 0.08);
    prep.rotation.y = Math.PI / 2;
    drinks.position.set(-2.04, low, 2.13);
    drinks.rotation.y = Math.PI;
    sink.position.set(edge + 0.3, floor, -0.82);
    sink.rotation.y = -Math.PI / 2;
  } else {
    prep.position.set(edge + 0.35, floor, -0.82);
    prep.rotation.y = -Math.PI / 2;
    drinks.position.set(edge + 0.26, floor, 1.47);
    drinks.rotation.y = -Math.PI / 2;
    sink.position.set(-2.108, low, 0.968);
    sink.rotation.y = Math.PI / 2;
  }
  const basin = shell.getObjectByName("fixture:hand-basin");
  basin.position.set(-0.255, floor, -3.21);
  basin.rotation.y = -0.0624;
  const seats = shell.getObjectByName("decor:decor-bench");
  seats.position.set(0, floor, 0);
  seats.rotation.y = 0;
}
function levelViews(s, bar, params) {
  const across = s.customFloorShell.root.userData.across;
  s.stoveAtEnd = params.get("stove") === "end";
  const count = params.get("tables") === "5" ? 5 : 4;
  document.getElementById("layout-toggle").textContent = across
    ? "Across · 5 tables"
    : "Diagonal · " + count + " tables";
  bar.querySelector("strong").textContent =
    "Level floor · 10 seats · Photo estimate";
  Object.assign(siteViews, {
    Entry: [[-0.58, 1.58, 3.02], [0.02, 0.94, -0.8], 74],
    Service: [[-1.53, 1.53, -1.34], [-1.27, 0.82, 1.52], 80],
    Window: [[0.96, 1.53, 2.95], [0.44, 0.85, -0.95], 76],
    Kitchen: [[-0.96, 6, 0.08], [-0.96, 0, 0.079], 50],
  });
  if (across)
    siteViews.Service = [[-0.62, 1.58, -1.46], [0.05, 0.87, 0.65], 78];
  for (const n of across ? [] : [4, 5]) {
    const link = document.createElement("a");
    const url = new URL(location.href);
    url.searchParams.set("tables", String(n));
    link.href = url.href;
    link.textContent = n === 4 ? "3 pairs + 1 four" : "5 pairs";
    link.style.cssText =
      "padding:8px;color:#164654;background:" +
      (n === count ? "#bdded8" : "#f0ede8");
    bar.append(link);
  }
  for (const [key, on, off] of [
    ["chairs", "out", "Pull chairs out 20 cm"],
    ["stove", "end", "Try stove at end"],
  ]) {
    if (across && key === "stove") continue;
    const link = document.createElement("a");
    const url = new URL(location.href);
    const active = params.get(key) === on;
    if (active) url.searchParams.delete(key);
    else url.searchParams.set(key, on);
    link.href = url.href;
    link.textContent = active
      ? key === "chairs"
        ? "Reset chairs"
        : "Reset stove"
      : off;
    link.style.cssText = "padding:8px;color:#164654;background:#f0ede8";
    bar.append(link);
  }
  const names = ["Room", "Entry", "Service", "Window", "Kitchen"];
  for (const name of names) {
    const button = document.createElement("button");
    button.dataset.view = name;
    button.textContent = name;
    button.onclick = surveyCamera.bind(null, s, bar, name);
    bar.append(button);
  }
  surveyCamera(
    s,
    bar,
    names.includes(params.get("view")) ? params.get("view") : "Room",
  );
}
function positionLevelStudy(s) {
  if (
    !s.stationModels.has("pack") ||
    !s.stationModels.has("bake") ||
    !s.stationModels.has("stage")
  )
    return;
  const shell = s.customFloorShell.root;
  for (const [id, model] of s.stationModels)
    model.visible = ["pack", "stage", "bake"].includes(id);
  const counter = s.stationModels.get("pack");
  counter.position.set(0, 0.005, 0);
  counter.rotation.y = 0;
  const ceiling = counter.getObjectByName("Level ceiling");
  if (ceiling) ceiling.visible = s.camera.position.y < 2.65;
  const prep = s.stationModels.get("stage");
  const across = shell.userData.across;
  if (across) {
    prep.position.set(-1.81, 0.005, 0.5);
    prep.rotation.y = Math.PI;
    const glass = prep.getObjectByName("dough-glass-partition");
    if (glass) glass.visible = false;
  } else {
    prep.position.set(-2.13, 0.005, -0.146);
    prep.rotation.y = Math.PI / 2;
    prep.scale.z = 0.84;
  }
  const oven = s.stationModels.get("bake");
  oven.position.set(-2.005, 0.005, -1.78);
  oven.rotation.y = Math.PI / 2;
  const hob = prep.getObjectByName("induction-station");
  if (hob && across) {
    hob.position.set(0.31, 0, 1.47);
    hob.rotation.y = -Math.PI / 2;
  } else if (hob) {
    hob.position.set(s.stoveAtEnd ? -2.22 : -1.67, 0, 0);
    hob.scale.z = 1 / 0.84;
  }
  const dining = shell.getObjectByName("decor:decor-bench");
  const pose = dining.userData.fitPose;
  dining.position.copy(pose.position);
  dining.rotation.y = pose.yaw;
  const sink = shell.getObjectByName("fixture:prep-sink");
  if (across) {
    const yaw = Math.atan2(0.46, 1.36);
    sink.position.set(
      1.84 - 0.43 * Math.sin(yaw),
      0.005,
      -1.41 + 0.43 * Math.cos(yaw),
    );
    sink.rotation.y = -yaw;
  } else {
    const angle = Math.atan2(0.74, 3.15);
    sink.position.set(
      -0.34 - 1.9 * Math.sin(angle) - 0.05 * Math.cos(angle),
      0.005,
      -1.46 + 1.9 * Math.cos(angle) - 0.05 * Math.sin(angle),
    );
    sink.rotation.y = -Math.PI / 2 - angle;
  }
  const basin = shell.getObjectByName("fixture:hand-basin");
  basin.position.set(-0.255, 0.005, -3.21);
  basin.rotation.y = -0.0624;
}

// Static reach checks only. The door and tray do not animate between poses.
function showPitReach(s, name) {
  const { carriage, tool, tray } = s.pitArm;
  s.transferLatch = 0;
  tray.userData.pastry.color.setHex(0xf5ecdf);
  const trolley = carriage.parent;
  const beam = trolley.parent;
  const { targets, park, stops } = carriage.userData;
  const engaged = Object.hasOwn(targets, name);
  const [x, y, z] = engaged ? targets[name] : targets.Prep;
  trolley.position.x = engaged ? stops[name] : stops.Park;
  const rail = beam.position.x + trolley.position.x;
  const angles = engaged
    ? solveTransfer(
        { x, y, z, rail, yaw: turn },
        beam.position.y,
        beam.position.z,
      )
    : park;
  if (!angles.every(Number.isFinite))
    throw Error("Unreachable tray pose: " + name);
  for (const [i, angle] of angles.entries())
    carriage
      .getObjectByName("fairino-fr10__j" + (i + 1))
      .rotation.set(0, angle, 0);
  tray.position.set(x, y, z);
  gripper.setJawGap(tool.fingers, engaged ? 1 : 0);
  s.openingDegrees = name === "Oven" ? 100 : 0;
}

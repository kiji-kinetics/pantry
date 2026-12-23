import { findFloorPlanOpening } from "@kiji-kinetics/production-simulation/floor/openings";
const passage = OVEN_GAP_SERIES;
const views = {
  Tab: [[-1.006, 1.025, -1.49], [-1.13, 0.96, -1.546], 32],
  Gripper: [[-0.76, 1.21, -1.04], [-1.13, 0.997, -1.51], 36],
  Latch: [[-1.22, 1.72, -0.73], [-1.88, 1.47, -1.36], 43],
  Lift: [[-0.23, 1.16, -1.17], [-1.13, 0.875, -1.35], 63],
  Drop: [[-0.32, 1.2, -0.92], [-1.13, 0.64, -1.39], 66],
  Line: [[-1.29, 1.61, -0.1], [-1.29, 1.26, -1.78], 76],
  Pickup: [[-0.32, 1.76, -0.35], [-1.42, 1.26, -1.73], 68],
  Bench: [[-1.29, 5.6, -1.12], [-1.29, 0.5, -1.121], 35],
  Loader: [[0.24, 1.69, 0.12], [-1.02, 1.23, -1.42], 61],
  Handle: [[-0.54, 1.61, -0.52], [-1.38, 1.23, -1.32], 61],
  Transfer: [[0.26, 1.41, -1.07], [-1.21, 1.31, -1.02], 57],
  Gantry: [[0.76, 1.55, -0.96], [-1.54, 1.44, -1.015], 65],
  Rail: [[-1.25, 6, -1.04], [-1.25, 0.75, -1.041], 35],
  Floor: [[-0.45, 1.63, 3.01], [-0.2, 0.38, 0.8], 69],
  Storage: [[-1.49, 1.15, -0.55], [-1.55, 0.41, -1.59], 79],
  Doors: [[0, 28, -2.55], [0, 0.5, -2.551], 4.05],
  Clearance: [[-0.04, 4.8, -2.45], [-0.04, 0.25, -2.451], 29],
  Dishwasher: [[-0.245, 1.26, -1.67], [0.025, 0.6, -2.97], 55],
  Booster: [[-0.12, 0.375, -2.18], [0.77, 0.295, -2.2], 51],
  Waste: [[-0.42, 0.58, -2.07], [0.75, 0.42, -2.2], 67],

  Banquette: [[-0.94, 1.49, 1.24], [1.12, 0.76, 1.99], 65],
  Dining: [[0.55, 1.55, 2.08], [-1.82, 1.25, 1.08], 66],
  Cafe: [[-0.26, 1.43, 3.065], [-0.35, 1.255, -0.45], 69],
  Menu: [[-0.08, 1.55, 1.28], [-0.025, 1.99, -0.13], 64],
  Espresso: [[1.51, 1.33, -0.81], [0.89, 1.025, -0.034], 41],
  Rush: [[-0.17, 6.92, 1.61], [-0.17, 0.76, 1.609], 43],
  Queue: [[-0.53, 1.59, 3.12], [-0.3, 1.12, 0.39], 72],
  Register: [[0.2, 1.62, -0.51], [-0.43, 1.0, 1.65], 74],
  Joint: [[0.48, 3.15, -0.81], [1.15, 1.1, -1.63], 37],
  Aisle: [[-0.12, 6.2, 1.63], [-0.12, 0.54, 1.629], 45],
  Chairs: [[-0.55, 2.15, 3.08], [-0.05, 0.52, 1.35], 78],
  Plan: [[0, 16, 0.54], [0, 0.47, 0.53], 32],
  Kitchen: [[1.54, 4.5, -2.65], [-0.45, 0.55, -0.68], 61],
  Overview: [[4.2, 10.7, 7.2], [0, 0.4, 0.05], 38],
  Frontage: [[0.23, 1.63, 7.76], [-0.74, 1.19, 3.6], 49],
  Porch: [[-0.74, 6.6, 4.2], [-0.74, 0, 3.56], 36],
  Exterior: [[3.32, 1.64, 9.57], [0.02, 1.26, 2.85], 34],
  Entry: [[-0.58, 1.53, 3.09], [-0.18, 0.85, -0.57], 60],
  Counter: [[-0.39, 2.15, 2.21], [0.05, 0.67, -0.2], 59],
  Pies: [[-0.58, 3.05, -0.315], [-0.58, 0.6, -0.316], 26],
  POS: [[-0.12, 1.65, -1.21], [0.02, 0.91, -0.34], 47],
  Coffee: [[1.94, 1.87, 1.42], [1, 0.71, 0.06], 57],
  Passage: [[1.32, 4.19, 0.24], [1.32, 0.42, 0.239], 39],
  Partition: [[-0.82, 1.93, 2.12], [-1.68, 1.35, 0.035], 66],
  Hood: [[-0.43, 1.56, -0.57], [-1.19, 1.67, -1.85], 78],
  Slats: [[-0.92, 1.66, 1.57], [-1.72, 2.14, 0.025], 46],
  Cabinets: [[-1.14, 1.69, -1.35], [-1.71, 1.71, -0.19], 85],
  Dough: [[-1.43, 2.07, -1.37], [-1.69, 0.8, -0.29], 57],
  Oven: [[-1.15, 4.85, -1.45], [-1.15, 0.82, -1.451], 38],
  Wash: [[1.04, 1.57, -0.86], [0.74, 0.84, -1.98], 74],
  Sink: [[-0.39, 2.41, -1.02], [0.49, 0.82, -2.49], 58],
  Basin: [[-0.12, 1.44, -2.13], [-0.25, 0.77, -3.18], 53],
  Window: [[0.94, 5.2, 2.22], [0.94, 0.47, 1.94], 43],
  Seating: [[0.08, 4.37, 2.62], [0, 0.46, 1.51], 60],
  Ice: [[-1.97, 0.83, -0.81], [-2.19, 0.44, -1.61], 58],
  Cold: [[-1.57, 1.12, -0.76], [-1.96, 0.43, -1.7], 69],
};
function mountTables(scene, bar, params, dining) {
  const buttons = [];
  const label = document.createElement("span");
  label.textContent = "Window tables";
  bar.append(label);
  for (const count of [2, 3]) {
    const item = document.createElement("button");
    item.textContent = count + " tables";
    item.style.cssText =
      "cursor:pointer;border:0;padding:7px 10px;border-radius:5px;font:inherit";
    item.onclick = chooseTables.bind(null, scene, buttons, count, dining);
    buttons.push(item);
    bar.append(item);
  }
  chooseTables(scene, buttons, params.get("tables") === "2" ? 2 : 3, dining);
}
function chooseTables(scene, buttons, count, dining) {
  for (const n of [2, 3]) {
    const selected = n === count;
    scene.scene.getObjectByName("section-7-" + n).visible = selected;
    const button = buttons[n - 2];
    button.style.background = selected ? "#17354c" : "#f0ede8";
    button.style.color = selected ? "white" : "#17354c";
    button.setAttribute("aria-pressed", String(selected));
  }
  const url = new URL(location.href);
  dining.refresh();
  url.searchParams.set("tables", String(count));
  history.replaceState(history.state, "", url);
  scene.host.requestFrame();
}

function setWashPanel(scene, button, show) {
  scene.washScreen = show;
  button.textContent = show ? "Remove low wall" : "Fit low wall";
  const url = new URL(location.href);
  if (show) url.searchParams.delete("screen");
  else url.searchParams.set("screen", "off");
  history.replaceState(history.state, "", url);
  scene.host.requestFrame();
}
function updateCafe(scene) {
  const shell = scene.customFloorShell?.root;
  const ceiling = shell?.getObjectByName("cafe-ceiling");
  if (!ceiling) return;
  ceiling.visible = scene.camera.position.y < ceiling.userData.height;
  const canopy = shell.getObjectByName("Frontage canopy");
  if (canopy) canopy.visible = ceiling.visible;
  shell.getObjectByName("removable-wash-screen").visible = scene.washScreen;
}
function mountLayoutPanel() {
  const bar = document.createElement("section");
  bar.id = "layout-views";
  bar.popover = "auto";
  bar.setAttribute("aria-label", "Layout controls");
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "layout-toggle";
  toggle.popoverTargetElement = bar;
  toggle.textContent = "Layout controls";
  const styles = document.createElement("style");
  styles.textContent = `
    #layout-toggle, #layout-views {
      position:fixed; left:10px; margin:0; z-index:80; box-sizing:border-box;
      color:#163951; background:#fffcf7; font:600 13px system-ui;
      border:1px solid #16395120; border-radius:9px; box-shadow:0 2px 10px #1232;
    }
    #layout-toggle {
      top:58px; display:flex; align-items:center; gap:12px;
      padding:0 13px; height:36px; cursor:pointer;
    }
    #layout-toggle::after {
      content:""; width:6px; height:6px; border:solid currentColor;
      border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg);
    }
    #layout-toggle:has(+ :popover-open)::after { transform:translateY(2px) rotate(225deg) }
    #layout-views:popover-open {
      inset:108px auto auto 10px; width:min(548px, 100vw - 20px);
      max-height:min(54dvh, 100dvh - 160px); overflow:auto; overscroll-behavior:contain;
      display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:10px;
    }
    #layout-views > strong { width:100% }
    #layout-views > section { min-width:0 }
    #layout-views button { min-height:34px }
  `;
  const title = document.createElement("strong");
  title.textContent = "Fujii 102 · Layout D";
  bar.append(title);
  document.body.append(styles, toggle, bar);
  return bar;
}

function mountStudy(s) {
  const bar = mountLayoutPanel();
  const params = new URLSearchParams(location.search);
  if (s.customFloorShell?.root.userData.survey)
    return mountSite(s, bar, params);
  const crowd = new Occupancy(s, bar, params);
  const dining = new DiningChairs(s, bar, params);
  dining.crowd = crowd;
  const screen = document.createElement("button");
  screen.id = "wash-panel";
  screen.style.cssText =
    "border:0;border-radius:5px;padding:8px;background:#dcece7;color:#163951;font:inherit;cursor:pointer";
  setWashPanel(s, screen, params.get("screen") !== "off");
  screen.onclick = () => setWashPanel(s, screen, !s.washScreen);
  bar.append(screen);
  mountTables(s, bar, params, dining);
  mountIceBin(s, bar, params);
  mountFitout(s, bar, params);
  const carriage = s.scene.getObjectByName("FR10 carriage");
  const replayEnabled = ["stack", "oven", "line"].includes(
    params.get("gantry"),
  );
  if (carriage && params.get("physics") !== "lift") {
    const group = document.createElement("section");
    group.append("Static FR10 · ");
    for (const name of Object.keys(carriage.userData.stops)) {
      const stop = document.createElement("button");
      stop.textContent = name + " position";
      stop.onclick = moveCarriage.bind(null, s, carriage, name);
      group.append(stop);
    }
    bar.append(group);
    const stop = params.get("stop");
    if (Object.hasOwn(carriage.userData.stops, stop))
      moveCarriage(s, carriage, stop);
    else if (!replayEnabled) moveCarriage(s, carriage, "Prep");
  }
  const stock = new PieDisplay(s, bar);
  const rowCount = Number(params.get("rows"));
  stock.select([2, 3].includes(rowCount) ? rowCount : stock.rows.length);
  const availableViews = { ...views };
  if (!carriage) {
    delete availableViews.Gantry;
    delete availableViews.Rail;
  }
  if (!replayEnabled) delete availableViews.Transfer;
  if (!inlinePrep) {
    delete availableViews.Tab;
    delete availableViews.Gripper;
    delete availableViews.Latch;
    delete availableViews.Lift;
    delete availableViews.Drop;
    delete availableViews.Line;
    delete availableViews.Pickup;
    delete availableViews.Bench;
  }
  if (params.get("gantry") !== "oven" && !inlinePrep) {
    delete availableViews.Loader;
    delete availableViews.Handle;
  }
  for (const name of Object.keys(availableViews)) {
    const b = document.createElement("button");
    b.textContent = name;
    b.style.cssText =
      "border:0;border-radius:5px;padding:7px 9px;font:inherit;color:inherit;cursor:pointer";
    b.dataset.view = name;
    b.onclick = () => {
      if (name === "Doors") {
        const toilet = findFloorPlanOpening(
          floorPlanWorkspace.getActivePlan(),
          "door:door-toilet",
        );
        if (toilet && floorPlanWorkspace.progress(toilet) < 1)
          floorPlanWorkspace.setOpeningTarget(toilet, 1);
        selectFitout(s, bar, "pull", "Dishwasher");
      }
      dining.guide.visible = name === "Aisle";
      const url = new URL(location.href);
      url.searchParams.set("view", name);
      history.replaceState(history.state, "", url);
      for (const other of bar.querySelectorAll("button[data-view]"))
        other.style.background = "#f0ede8";
      b.style.background = "#c7e2df";
      const [eye, target, fov] = views[name];
      s.controls.target.set(...target);
      s.camera.position.set(...eye);
      s.camera.fov = fov;
      s.camera.zoom = 1;
      s.camera.updateProjectionMatrix();
      s.controls.update();
      s.update(s.frame);
      s.host.requestFrame();
    };
    bar.append(b);
  }
  for (const home of SINK_HOMES) {
    const basin = home.id === "hand-basin";
    for (const reset of [true, false]) {
      const button = document.createElement("button");
      if (reset)
        button.textContent = basin ? "Basin to wall" : "Sink to corner";
      else button.textContent = basin ? "Rotate basin" : "Rotate sink";
      button.style.cssText =
        "border:0;border-radius:5px;padding:7px;background:#dfedf4;color:#163951;cursor:pointer";
      button.onclick = () => {
        const plan = floorPlanWorkspace.getActivePlan();
        if (reset) floorPlanWorkspace.setPoses(plan, [home]);
        else
          rotateApplianceWithCollisions(plan, home.id, shiftApplianceIds(plan));
        s.host.requestFrame();
      };
      bar.append(button);
    }
  }
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = inlinePrep ? "90" : "100";
  slider.value = params.get("oven") === "open" ? "100" : "0";
  slider.style.accentColor = "#167667";
  slider.setAttribute("aria-label", "Oven opening angle");
  const state = document.createElement("output");
  const toggle = document.createElement("button");
  toggle.style.cssText =
    "border:0;padding:7px;background:#17354c;color:white;cursor:pointer;border-radius:5px";
  const change = () => {
    s.openingDegrees = Number(slider.value);
    state.textContent =
      slider.value +
      "°  ·  " +
      (passage[s.openingDegrees] / 10).toFixed(1) +
      " cm from oven door";
    toggle.textContent = s.openingDegrees ? "Close oven" : "Open oven";
    s.host.requestFrame();
  };
  toggle.onclick = () => {
    slider.value = s.openingDegrees ? "0" : "100";
    change();
  };
  slider.oninput = change;
  bar.append(slider, state, toggle);
  change();
  if (carriage && replayEnabled) {
    new TrayReplay(s, carriage, bar, params, slider, toggle, state);
  }
  if (params.has("pair")) pairedView(s, bar, slider, change);
  const chosen = Object.keys(availableViews).indexOf(params.get("view"));
  bar
    .querySelectorAll("button[data-view]")
    [chosen < 0 ? Object.keys(availableViews).indexOf("Plan") : chosen].click();
}
function inspectOven(scene) {
  const oven = scene.stationModels.get("bake");
  if (!oven || scene.frame.time > 0) return;
  const angle = scene.openingDegrees ?? 0;
  const door = oven.getObjectByName("mbco4_door");
  if (door) door.rotation.y = (-angle * Math.PI) / 180;
  const handle = oven.getObjectByName("mbco4_handle");
  const swivel = handle?.getObjectByName("Level grip adapter");
  if (handle)
    handle.rotation.z =
      scene.transferLatch ?? 0.35 * Math.sin((Math.PI * angle) / 100);
  if (swivel) swivel.rotation.z = -handle.rotation.z - swivel.parent.rotation.z;
}

class PieDisplay {
  buttons = [];
  label = document.createElement("span");
  constructor(scene, bar) {
    this.scene = scene;
    this.rows = [0, 1, 2, 3].map((i) =>
      scene.scene.getObjectByName("pie-row-" + i),
    );
    for (const count of [2, 3, 4]) {
      const button = document.createElement("button");
      button.textContent = count + " rows";
      button.onclick = this.select.bind(this, count);
      button.style.cssText =
        "border:0;border-radius:5px;padding:7px;cursor:pointer;font:inherit";
      this.buttons.push(button);
      bar.append(button);
    }
    this.label.style.cssText = "padding:0 5px;color:#814520";
    bar.append(this.label);
  }
  select(count) {
    let capacity = 0;
    for (const [i, row] of this.rows.entries()) {
      row.visible = i < count;
      if (row.visible) capacity += row.userData.capacity;
    }
    for (const [i, button] of this.buttons.entries()) {
      const active = i + 2 === count;
      button.style.background = active ? "#844723" : "#f0ede8";
      button.style.color = active ? "white" : "#17354c";
      button.setAttribute("aria-pressed", String(active));
    }
    const url = new URL(location.href);
    url.searchParams.set("rows", String(count));
    history.replaceState(history.state, "", url);
    this.label.textContent =
      "Heated · " +
      capacity +
      " pies (" +
      capacity / 2 +
      " per shelf)  |  POS · Ambient";
    this.scene.host.requestFrame();
  }
}

function mountIceBin(scene, bar, params) {
  const door = scene.scene.getObjectByName("im25_door");
  const button = document.createElement("button");
  button.style.cssText =
    "border:0;border-radius:5px;padding:7px 10px;background:#17354c;color:white;cursor:pointer";
  button.onclick = () => setIceBin(scene, door, button, door.rotation.x === 0);
  bar.append(button);
  setIceBin(scene, door, button, params.get("ice") === "open");
}
function setIceBin(scene, door, button, open) {
  door.rotation.x = open ? THREE.MathUtils.degToRad(52) : 0;
  button.textContent = open ? "Close ice bin" : "Open ice bin";
  const url = new URL(location.href);
  url.searchParams.set("ice", open ? "open" : "closed");
  history.replaceState(history.state, "", url);
  scene.host.requestFrame();
}

function pairedView(scene, bar, slider, change) {
  const origin = "http://127.0.0.1:3215";
  const style = document.createElement("style");
  style.textContent = `
  body *{visibility:hidden!important}
  body *:has(.workflow-scene-canvas){position:fixed!important;inset:0!important;transform:none!important;display:block!important;width:100vw!important;height:100vh!important;margin:0!important;padding:0!important;max-width:none!important;min-height:0!important}
  .workflow-scene-canvas{visibility:visible!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important}
  `;
  document.head.append(style);
  if (!slider) return;
  let active = "Plan";
  function fit() {
    const aspect = innerWidth / innerHeight;
    const nominal = views[active][2];
    const ratio = active === "Plan" ? 0.91 : 1.32;
    const halfAngle =
      Math.tan((nominal * Math.PI) / 360) * Math.max(1, ratio / aspect);
    scene.camera.fov = (360 * Math.atan(halfAngle)) / Math.PI;
    scene.camera.updateProjectionMatrix();
    scene.host.requestFrame();
  }
  window.addEventListener("message", (event) => {
    if (
      event.origin !== origin ||
      event.source !== parent ||
      !Object.hasOwn(views, event.data?.view)
    )
      return;
    const data = event.data;
    active = data.view;
    slider.value = data.oven ? "100" : "0";
    change();
    bar.querySelector('[data-view="' + active + '"]').click();
    fit();
  });
  window.addEventListener("resize", () => requestAnimationFrame(fit));
  scene.host.resize();
  scene.host.flushResize();
  parent.postMessage("ready", origin);
}

function chairName(chair) {
  return chair.userData.side + " " + chair.userData.index;
}
function chairFootprint(chair) {
  const depth = chair.position.z - chair.userData.edge + 0.25;
  const points = [];
  for (const [x, z] of [
    [-0.25, 0],
    [0.25, 0],
    [0.25, depth],
    [-0.25, depth],
  ]) {
    points.push(
      chair.localToWorld(new THREE.Vector3(x, 0.851, z + 0.25 - depth)),
    );
  }
  return points;
}
function chairDistance(first, second) {
  let min = Infinity;
  let ends;
  for (const [a, b] of [
    [first, second],
    [second, first],
  ]) {
    for (const p of a) {
      for (let i = 0; i < b.length; i++) {
        const edge = new THREE.Line3(b[i], b[(i + 1) % b.length]);
        const q = edge.closestPointToPoint(p, true, new THREE.Vector3());
        const distance = p.distanceTo(q);
        if (distance < min) {
          min = distance;
          ends = [p, q];
        }
      }
    }
  }
  return { min, ends };
}
class DiningChairs {
  select = document.createElement("select");
  slider = document.createElement("input");
  note = document.createElement("span");
  guide = new THREE.Group();
  ink = new THREE.MeshBasicMaterial({ color: 0x006960, depthTest: false });
  tint = new THREE.MeshBasicMaterial({
    color: 0x1b8878,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  constructor(scene, bar, params) {
    this.scene = scene;
    this.guide.name = "aisle-guide";
    scene.scene.add(this.guide);
    this.select.setAttribute("aria-label", "Move chair");
    this.select.style.cssText =
      "background:#17354c;color:white;border:none;border-radius:5px;padding:6px;font:inherit";
    this.slider.type = "range";
    this.slider.min = 25;
    this.slider.max = 80;
    this.slider.value = 60;
    this.slider.style.cssText = "width:110px;accent-color:#166960";
    this.slider.setAttribute(
      "aria-label",
      "Chair back from table in centimetres",
    );
    this.select.onchange = this.sync.bind(this);
    this.slider.oninput = this.move.bind(this);
    bar.append(this.select, this.slider);
    for (const [label, cm] of [
      ["Tuck in", 25],
      ["Seated", 60],
      ["Pull out", 75],
    ]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.style.cssText =
        "border:0;border-radius:5px;padding:7px;cursor:pointer;font:inherit;background:#e5efe9;color:#17354c";
      button.onclick = this.preset.bind(this, cm);
      bar.append(button);
    }
    this.note.title =
      "Minimum gap between 50 cm wide chair spaces. Select Aisle to see where it occurs.";
    this.note.style.cssText =
      "color:#09665b;padding:0 4px;font-variant-numeric:tabular-nums";
    bar.append(this.note);
  }
  refresh() {
    const selection = this.select.value;
    this.select.replaceChildren(new Option("All chairs", "all"));
    this.chairs = [];
    this.scene.scene.traverseVisible((node) => {
      if (node.name !== "movable-chair") return;
      this.chairs.push(node);
      this.select.add(new Option(chairName(node), chairName(node)));
    });
    if (this.chairs.some((chair) => chairName(chair) === selection))
      this.select.value = selection;
    this.sync();
  }
  selected() {
    return this.chairs.filter(
      (chair) =>
        this.select.value === "all" || chairName(chair) === this.select.value,
    );
  }
  preset(cm) {
    this.slider.value = cm;
    this.move();
  }
  move() {
    for (const chair of this.selected())
      chair.position.z =
        chair.userData.edge + Number(this.slider.value) / 100 - 0.25;
    this.sync();
  }
  sync() {
    const selected = this.selected();
    const distances = selected.map((chair) =>
      Math.round(100 * (chair.position.z - chair.userData.edge + 0.25)),
    );
    this.slider.value = distances[0];
    for (const obj of this.guide.children) obj.geometry.dispose();
    this.guide.clear();
    const footprints = this.chairs.map(chairFootprint);
    let closest = { min: Infinity };
    for (const [i, points] of footprints.entries()) {
      const fill = new THREE.BufferGeometry().setFromPoints(points);
      fill.setIndex([0, 1, 2, 0, 2, 3]);
      this.guide.add(new THREE.Mesh(fill, this.tint));
      const a = points[2],
        b = points[3];
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.009, 0.009),
        this.ink,
      );
      back.position.lerpVectors(a, b, 0.5);
      back.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      this.guide.add(back);
      for (let j = 0; j < i; j++) {
        if (this.chairs[i].userData.side === this.chairs[j].userData.side)
          continue;
        const pair = chairDistance(points, footprints[j]);
        if (pair.min < closest.min) closest = pair;
      }
    }
    const [a, b] = closest.ends;
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(closest.min, 0.012, 0.018),
      this.ink,
    );
    bridge.position.lerpVectors(a, b, 0.5);
    bridge.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    this.guide.add(bridge);
    for (const end of [a, b]) {
      const tick = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.012, 0.11),
        this.ink,
      );
      tick.position.copy(end);
      tick.rotation.y = bridge.rotation.y;
      this.guide.add(tick);
    }
    this.guide.userData.width = closest.min;
    this.crowd.update(this.chairs, footprints);
    const cm = distances.every((n) => n === distances[0])
      ? distances[0] + " cm out"
      : "Mixed";
    this.note.textContent =
      cm + " · " + (closest.min * 100).toFixed(1) + " cm between chairs";
    this.scene.host.requestFrame();
  }
}

const queueSpots = [
  [REGISTER_X, 0.5],
  [-0.27, 1.1],
  [-0.42, 1.75],
];
const coats = [
  0x8e5144, 0x426955, 0x4d688b, 0xd3a963, 0x426476, 0xb67c65, 0x817584,
  0x977051, 0x29495a, 0x8e9d7d, 0x904739, 0x3b685e, 0xc28b42,
];
function customer(index, sitting, yaw) {
  const figure = buildArticulatedCustomerVisitor(index + 4, coats[index]);
  poseArticulatedHumanWorker(figure, {
    facingYawRad: yaw,
    walking: false,
    working: false,
    carrying: false,
    phase: index * 1.4,
    sitting,
    dtSeconds: 0,
    lookAtYawRad: Math.sin(index * 3.8) * 0.14,
    lookAtPitchRad: sitting ? 0.14 : 0.04,
  });
  figure.root.name = sitting ? "diner" : "queue-customer";
  return figure.root;
}
function gapBesideQueue(point, space) {
  let gap = Infinity;
  for (let i = 0; i < space.length; i++) {
    const edge = new THREE.Line3(space[i], space[(i + 1) % space.length]);
    gap = Math.min(
      gap,
      edge
        .closestPointToPoint(point, true, new THREE.Vector3())
        .distanceTo(point),
    );
  }
  return gap - 0.25;
}
class Occupancy {
  buttons = [];
  figures = [];
  queue = [];
  label = document.createElement("strong");
  constructor(scene, bar, params) {
    this.scene = scene;
    const value = params.get("queue");
    this.count = ["0", "2", "3"].includes(value)
      ? Number(value)
      : value === "empty" || params.has("pair")
        ? -1
        : 3;
    const controls = document.createElement("section");
    controls.style.cssText =
      "display:flex;align-items:center;gap:5px;flex-wrap:wrap";
    controls.className = "occupancy";
    this.label.style.marginRight = "9px";
    for (const [n, label] of [
      [-1, "Empty"],
      [0, "Seated only"],
      [2, "2 in queue"],
      [3, "3 in queue"],
    ]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.style.cssText =
        "border:0;border-radius:6px;font:inherit;cursor:pointer;padding:7px 9px";
      button.onclick = this.choose.bind(this, n);
      this.buttons.push({ button, n });
      controls.append(button);
    }
    controls.append(this.label);
    bar.append(controls);
  }
  choose(n) {
    this.count = n;
    const url = new URL(location.href);
    url.searchParams.set("queue", n < 0 ? "empty" : String(n));
    history.replaceState(history.state, "", url);
    this.update(this.chairs, this.chairs.map(chairFootprint));
    this.scene.host.requestFrame();
  }
  update(chairs, footprints) {
    this.chairs = chairs;
    for (const { button, n } of this.buttons) {
      const selected = this.count === n;
      button.setAttribute("aria-pressed", String(selected));
      button.style.background = selected ? "#14685e" : "#e5eeec";
      button.style.color = selected ? "white" : "#163951";
    }
    if (this.count >= 0 && !this.figures.length) {
      for (let k = 0; k < 10; k++)
        this.figures.push(customer(k, true, k % 2 === 0 ? 0 : Math.PI));
      for (const [i, [x, z]] of queueSpots.entries()) {
        const figure = customer(i + 10, false, [Math.PI, 2.7, 2.91][i]);
        figure.position.set(x, 0, z);
        this.scene.scene.add(figure);
        this.queue.push(figure);
      }
    }
    for (const figure of this.figures) figure.visible = false;
    let seated = 0;
    if (this.count >= 0) {
      for (const [i, seat] of chairs.entries()) {
        const bench = this.figures[2 * i],
          guest = this.figures[2 * i + 1];
        seat.parent.add(bench);
        bench.position.set(seat.position.x, 0, -0.196);
        bench.visible = true;
        seated++;
        seat.add(guest);
        guest.position.set(0, 0.022, -0.004);
        guest.visible = seat.position.z - seat.userData.edge > 0.15;
        if (guest.visible) seated++;
      }
    }
    const gaps = [];
    for (const [i, person] of this.queue.entries()) {
      person.visible = i < this.count;
      if (!person.visible) continue;
      const point = person.position.clone();
      point.y = 0.851;
      const gap = { Left: Infinity, Window: Infinity };
      for (const [k, area] of footprints.entries()) {
        const side = chairs[k].userData.side;
        gap[side] = Math.min(gap[side], gapBesideQueue(point, area));
      }
      gaps.push(gap);
    }
    this.label.textContent =
      seated + " seated · " + Math.max(this.count, 0) + " at POS";
    if (gaps.length) {
      const space = Math.min(...gaps.map((g) => Math.max(g.Left, g.Window)));
      this.label.textContent +=
        " · " + Math.round(100 * Math.max(0, space)) + " cm beside queue";
    }
    this.label.title =
      "Approximate wider-side gap at the tightest queue position. Each standing customer occupies a 50 cm circle.";
    this.scene.scene.userData.queueGaps = gaps;
  }
}

function ivoryTerrazzo(original) {
  const canvas = document.createElement("canvas");
  canvas.width = original.image.width;
  canvas.height = original.image.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(original.image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
    const contrast = value - 241;
    data[i] = 234 + contrast * 0.52;
    data[i + 1] = 217 + contrast * 0.57;
    data[i + 2] = 192 + contrast * 0.59;
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = original.colorSpace;
  map.wrapS = original.wrapS;
  map.wrapT = original.wrapT;
  map.anisotropy = original.anisotropy;
  map.repeat.copy(original.repeat);
  return map;
}

function selectFitout(scene, bar, key, value) {
  const url = new URL(location.href);
  url.searchParams.set(key, value);
  history.replaceState(history.state, "", url);
  for (const button of bar.querySelectorAll('[data-setting="' + key + '"]')) {
    const active = button.value === value;
    button.setAttribute("aria-pressed", String(active));
    button.style.background = active ? "#17354c" : "#edf2ef";
    button.style.color = active ? "white" : "#163951";
  }
  if (key === "floor") {
    const mat =
      scene.customFloorShell.root.getObjectByName("zone:main-floor").material;
    const warm = value === "ivory";
    mat.map = warm ? scene.ivoryMap : scene.originalMap;
    mat.clearcoat = warm ? 0.06 : scene.originalCoat;
    mat.roughnessMap = warm ? null : scene.originalRoughnessMap;
    mat.roughness = warm ? 0.76 : scene.originalRoughness;
    mat.needsUpdate = true;
  } else {
    for (const name of [
      "Freezer top",
      "Freezer base",
      "Flour",
      "Sugar",
      "Scales",
    ]) {
      const drawer = scene.scene.getObjectByName(name);
      drawer.userData.closedZ ??= drawer.position.z;
      drawer.position.z = drawer.userData.closedZ + (name === value ? 0.39 : 0);
    }
    scene.scene.getObjectByName("Dishwasher door").rotation.x =
      value === "Dishwasher" ? Math.PI / 2 : 0;
    scene.scene.getObjectByName("Dish rack").position.z =
      value === "Dishwasher" ? 0.349 : 0;
  }
  scene.host.requestFrame();
}

function mountFitout(scene, bar, params) {
  const mat =
    scene.customFloorShell.root.getObjectByName("zone:main-floor").material;
  scene.originalMap = mat.map;
  scene.ivoryMap = ivoryTerrazzo(mat.map);
  scene.originalCoat = mat.clearcoat;
  scene.originalRoughnessMap = mat.roughnessMap;
  scene.originalRoughness = mat.roughness;
  for (const [key, label, options] of [
    ["floor", "Floor", ["original", "ivory"]],
    [
      "pull",
      "Open",
      [
        "Closed",
        "Freezer top",
        "Freezer base",
        "Flour",
        "Sugar",
        "Scales",
        "Dishwasher",
      ],
    ],
  ]) {
    const group = document.createElement("section");
    group.style.cssText =
      "display:flex;align-items:center;flex-wrap:wrap;gap:4px";
    group.append(label);
    bar.append(group);
    for (const value of options) {
      const button = document.createElement("button");
      button.value = value;
      button.dataset.setting = key;
      button.textContent = value[0].toUpperCase() + value.slice(1);
      button.style.cssText =
        "border:0;border-radius:5px;padding:6px;cursor:pointer;font:inherit";
      button.onclick = selectFitout.bind(null, scene, bar, key, value);
      group.append(button);
    }
    const selected = params.get(key);
    selectFitout(
      scene,
      bar,
      key,
      options.includes(selected) ? selected : options[0],
    );
  }
}

function moveCarriage(scene, carriage, name) {
  carriage.parent.position.x = carriage.userData.stops[name];
  carriage.position.z = 0;
  const pose =
    name === "Park" ? carriage.userData.park : carriage.userData.fold;
  for (const [index, angle] of pose.entries())
    carriage
      .getObjectByName("fairino-fr10__j" + (index + 1))
      .rotation.set(0, angle, 0);
  const url = new URL(location.href);
  url.searchParams.set("stop", name);
  history.replaceState(history.state, "", url);
  scene.host.requestFrame();
}

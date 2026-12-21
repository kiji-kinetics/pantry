const passage = OVEN_GAP_SERIES;
const views = {
  Flush: [[1.08, 1.1, 0.43], [0.29, 0.84, -0.09], 42],
  Join: [[0.02, 4.2, -0.4], [0.02, 0.85, -0.401], 35],
  Bevel: [[1.62, 2.68, -0.58], [0.33, 0.77, 0.11], 36],
  Support: [[1.51, 1.39, 0.71], [0.36, 0.61, -0.094], 47],
  Storage: [[1.61, 1.14, 2.03], [0.28, 0.64, 2.03], 59],
  Bench: [[1.51, 2.37, 1.66], [0.15, 0.82, 1.57], 65],
  Joint: [[1.11, 1.54, 0.63], [0.29, 0.85, 0.65], 42],
  Gate: [[-1.51, 1.65, 1.22], [0.12, 0.76, 0.28], 55],
  Staff: [[1.95, 1.85, 0.25], [0.09, 0.73, 0.38], 54],

  Plan: [[0.34, 16, 0.14], [0.34, 0.45, 0.01], 31],
  Corner: [[-1.32, 2.67, 0.81], [-0.43, 0.71, -0.62], 42],
  Counter: [[-1.23, 4.1, -1.09], [-1.23, 0.45, -1.1], 39],
  Overview: [[4.5, 11.7, 9.4], [0.22, 0.45, 0.03], 35],
  Post: [[-1.08, 0.66, 0.37], [-0.1, 0.28, -0.13], 43],
  OvenBase: [[-1.26, 0.83, 2.02], [-0.09, 0.4, 2.55], 55],
  Lights: [[-2.05, 1.36, 0.97], [-0.1, 0.55, 1.08], 65],
  Seated: [[-2.06, 1.18, 1.7], [0.12, 1.04, 1.83], 52],
  Banquette: [[-1.57, 3.8, -0.51], [-1.57, 0.68, -0.5], 39],
  Seating: [[0.02, 3.34, 2.94], [-1.56, 0.65, 0.45], 55],
  Entry: [[-0.61, 1.55, 3.15], [-0.61, 0.91, -0.775], 49],
  Checkout: [[-0.79, 1.58, 1.74], [-1.32, 0.84, -1.1], 49],
  Kitchen: [[2.6, 6.85, 2.98], [0.26, 0.58, 0.0], 50],
  Basin: [[1.74, 2.93, -0.445], [1.74, 0.69, -0.448], 39],
  Wash: [[1.48, 4.8, -0.66], [1.48, 0.64, -0.67], 40],
  Oven: [[1.32, 1.94, 1.54], [0.29, 1, 2.71], 58],
  Clearance: [[0.74, 5.64, 2.5], [0.74, 0.63, 2.48], 41],
  Bar: [[6.56, 1.72, 3.29], [2.07, 1.06, 2.1], 38],
  Stools: [[4.43, 1.46, 4.8], [2.16, 0.86, 2.2], 43],
  Tables: [[0.28, 3.5, 2.93], [-1.73, 0.55, 1.13], 51],
  Wall: [[-1.13, 4.33, 2.18], [-0.92, 1.28, -0.38], 49],
};
function mountStudy(s) {
  const bar = document.createElement("section");
  bar.id = "fujii-f3-views";
  bar.style.cssText =
    "position:fixed;inset:58px 10px auto;display:flex;align-items:center;gap:4px;flex-wrap:wrap;width:fit-content;background:#fffcf7;border-radius:9px;box-shadow:0 1px 12px #1232;padding:6px;z-index:80;color:#163951;font:600 13px system-ui";
  bar.append("Fujii 102 · F3  ");
  document.body.append(bar);
  fitTerrace(s);
  const params = new URLSearchParams(location.search);
  const mode = new BenchMode(s, bar);
  const open = params.get("gate") === "open";
  const gate = new StaffGate(s, bar, open);
  mode.gate = gate;
  gate.prep = mode.prep;
  mode.select(open || params.get("mode") === "service");
  for (const name of Object.keys(views)) {
    const b = document.createElement("button");
    b.textContent = name;
    b.style.cssText =
      "border:0;border-radius:5px;padding:7px 9px;font:inherit;color:inherit;cursor:pointer";
    b.dataset.view = name;
    b.onclick = () => {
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
  slider.max = "100";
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
  const chosen = Object.keys(views).indexOf(params.get("view"));
  bar
    .querySelectorAll("button[data-view]")
    [chosen < 0 ? Object.keys(views).indexOf("Bench") : chosen].click();
}
function inspectOven(scene) {
  const oven = scene.stationModels.get("bake");
  if (!oven || scene.frame.time > 0) return;
  const angle = scene.openingDegrees ?? 0;
  const door = oven.getObjectByName("mbco4_door");
  if (door) door.rotation.y = (-angle * Math.PI) / 180;
  const handle = oven.getObjectByName("mbco4_handle");
  if (handle) handle.rotation.z = 0.35 * Math.sin((Math.PI * angle) / 100);
}

function easedGateTravel(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
class StaffGate {
  button = document.createElement("button");
  slider = document.createElement("input");
  label = document.createElement("span");
  frame = 0;
  opening = true;
  constructor(scene, bar, open) {
    this.scene = scene;
    this.progress = open ? 1 : 0;
    this.opening = !open;
    this.slider.type = "range";
    this.slider.setAttribute("aria-label", "Staff gate position");
    this.slider.style.cssText = "width:110px;accent-color:#166960";
    this.button.style.cssText =
      "background:#106459;color:white;border:0;border-radius:5px;padding:7px 10px;cursor:pointer";
    this.label.style.minWidth = "108px";
    this.slider.oninput = this.scrub.bind(this);
    this.button.onclick = this.toggle.bind(this);
    this.advance = this.tick.bind(this);
    bar.append(this.button, this.slider, this.label);
  }
  show() {
    const lid = this.scene.scene.getObjectByName("staff-gate-lid");
    const panel = this.scene.scene.getObjectByName("staff-gate-panel");
    if (!lid || !panel) return;
    const lift = easedGateTravel(this.progress / 0.48);
    const swing = easedGateTravel((this.progress - 0.48) / 0.52);
    lid.rotation.z = (lift * Math.PI) / 2;
    lid.position.x =
      lid.userData.closedX + lid.userData.recess * Math.sin(lid.rotation.z);
    panel.rotation.y = (-swing * Math.PI) / 2;
    this.slider.value = String(Math.round(this.progress * 100));
    this.label.textContent = "Top " + Math.round(lift * 90) + "°";
    if (lift === 1)
      this.label.textContent = "Gate " + Math.round(swing * 90) + "°";
    if (swing === 1)
      this.label.textContent =
        (panel.userData.openWidth * 100).toFixed(1) + " cm clear";
    this.button.textContent = this.opening ? "Open gate" : "Close gate";
    if (this.frame) this.button.textContent = "Pause gate";
    this.prep.disabled = this.frame !== 0 || this.progress !== 0;
    this.prep.style.opacity = this.prep.disabled ? ".45" : "1";
    this.prep.title = this.prep.disabled ? "Close the gate to use the hob" : "";
    if (this.slider.disabled) this.label.textContent = "Service to unlock";
    this.scene.host.requestFrame();
  }
  scrub() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.progress = Number(this.slider.value) / 100;
    this.opening = this.progress < 1;
    this.show();
  }
  toggle() {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else {
      this.start = this.progress;
      this.time = performance.now();
      this.frame = requestAnimationFrame(this.advance);
    }
    this.show();
  }
  tick(now) {
    const delta = (now - this.time) / 2450;
    this.progress = Math.max(
      0,
      Math.min(1, this.start + (this.opening ? delta : -delta)),
    );
    if (this.progress === 1 || this.progress === 0) {
      this.frame = 0;
      this.opening = this.progress === 0;
    } else this.frame = requestAnimationFrame(this.advance);
    this.show();
  }
}

class BenchMode {
  prep = document.createElement("button");
  service = document.createElement("button");
  constructor(scene, bar) {
    this.scene = scene;
    this.prep.textContent = "Prep";
    this.service.textContent = "Service";
    this.prep.onclick = this.select.bind(this, false);
    this.service.onclick = this.select.bind(this, true);
    bar.append(this.prep, this.service);
  }
  select(service) {
    for (const button of [this.prep, this.service]) {
      const selected = (button === this.service) === service;
      button.setAttribute("aria-pressed", String(selected));
      button.style.cssText =
        "border:0;border-radius:5px;padding:7px 10px;font:inherit;cursor:pointer";
      button.style.background = selected ? "#17354c" : "#f0ede8";
      button.style.color = selected ? "white" : "#17354c";
    }
    const hob = this.scene.scene.getObjectByName("induction-station");
    const pan = this.scene.scene.getObjectByName("prep-pan");
    pan.getObjectByName("stage_butter_liquid").visible = !service;
    pan.getObjectByName("stage_hob_glow").visible = !service;
    this.gate.slider.disabled = !service;
    this.gate.button.disabled = !service;
    this.gate.button.style.opacity = service ? "1" : ".45";
    this.gate.show();
    hob.position.x = service ? hob.userData.storedX : hob.userData.prepX;
    pan.position.x = hob.position.x;
    hob.position.y = service ? 0.5 - 0.85 : 0;
    pan.position.y = service ? 0.115 - pan.children[0].position.y : 0;
    const url = new URL(location.href);
    url.searchParams.set("mode", service ? "service" : "prep");
    history.replaceState(history.state, "", url);
    this.scene.host.requestFrame();
  }
}

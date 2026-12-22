// Pose origin is the centre of a level tray on the fork, in Layout D metres.
// Each interval ends at a rest point. Oven actuation and bake time are illustrative.
const turn = -Math.PI;
const trayPath = [
  // seconds, action, x, y, z, yaw, carriage x, door degrees
  [0, "Ready", -1.26, 0.923, -0.8, 0, -0.92, 100],
  [2, "Slide under prep tray", -1.26, 0.923, -0.43, 0, -0.86, 100],
  [2.5, "Engage fork", -1.26, 0.94, -0.43, 0, -0.86, 100],
  [3.3, "Lift from prep", -1.26, 0.99, -0.43, 0, -0.86, 100],
  [5.8, "Clear prep rack", -1.26, 0.99, -1.015, 0, -0.78, 100],
  [7.5, "Raise to oven", -1.14, 1.206, -1.04, 0, -0.65, 100],
  [12, "Turn toward oven", -1.14, 1.206, -1.04, turn, -0.65, 100],
  [13, "Align with shelf 3", -1.22, 1.206, -1.09, turn, -0.79, 100],
  [15.6, "Load oven", -1.22, 1.206, -1.67, turn, -0.87, 100],
  [16, "Set on shelf 3", -1.22, 1.195, -1.67, turn, -0.87, 100],
  [16.5, "Release tray", -1.22, 1.178, -1.67, turn, -0.87, 100],
  [19, "Withdraw fork", -1.22, 1.178, -1.1, turn, -0.79, 100],
  [20.6, "Clear door", -1.22, 1.55, -1.1, turn, -0.79, 100],
  [22.3, "Close oven", -1.22, 1.55, -1.1, turn, -0.79, 0],
  [25, "Bake · time compressed", -1.22, 1.55, -1.1, turn, -0.79, 0],
  [26.7, "Open oven", -1.22, 1.55, -1.1, turn, -0.79, 100],
  [28.3, "Align fork", -1.22, 1.178, -1.1, turn, -0.79, 100],
  [30.8, "Slide under baked tray", -1.22, 1.178, -1.67, turn, -0.87, 100],
  [31.3, "Engage fork", -1.22, 1.195, -1.67, turn, -0.87, 100],
  [31.8, "Lift from shelf 3", -1.22, 1.206, -1.67, turn, -0.87, 100],
  [34.4, "Unload oven", -1.22, 1.206, -1.09, turn, -0.79, 100],
  [35.5, "Clear oven", -1.14, 1.206, -1.04, turn, -0.65, 100],
  [40, "Turn toward cooling rack", -1.14, 1.206, -1.04, 0, -0.65, 100],
  [41.6, "Align with cooling shelf", -1.26, 1.401, -1.015, 0, -0.78, 100],
  [44.2, "Insert into cooling rack", -1.26, 1.401, -0.43, 0, -0.86, 100],
  [44.7, "Set down to cool", -1.26, 1.383, -0.43, 0, -0.86, 100],
  [45.2, "Release tray", -1.26, 1.368, -0.43, 0, -0.86, 100],
  [47.1, "Withdraw fork", -1.26, 1.368, -0.8, 0, -0.92, 100],
  [48.1, "Cooling", -1.26, 1.368, -0.8, 0, -0.92, 100],
];
const cycleDuration = trayPath.at(-1)[0];
const toolHeight = 0.29;
const forkOffset = 0.335;
const inlinePrep = new URL(location.href).searchParams.get("gantry") === "line";
const flangeClock = inlinePrep ? -3.82 : -2.85;
function sampleTransfer(seconds, path = trayPath) {
  let i = 1;
  while (i < path.length - 1 && seconds > path[i][0]) i++;
  const a = path[i - 1],
    b = path[i];
  const t = (seconds - a[0]) / (b[0] - a[0]);
  const eased = t * t * t * (10 + t * (-15 + 6 * t));
  const values = [];
  for (let j = 2; j < b.length; j++) values.push(a[j] + (b[j] - a[j]) * eased);
  const [x, y, z, yaw, rail, door] = values;
  return { x, y, z, yaw, rail, door, label: b[1] };
}

// Inverted FR10. Keep the flange vertical and solve the shoulder and elbow
// in their common plane after removing the wrist and shoulder offsets.
function solveTransfer({ x, y, z, yaw, rail, slide = 0 }) {
  const dx = x - forkOffset * Math.sin(yaw) - rail;
  const dz = z - forkOffset * Math.cos(yaw) + 0.875 - slide;
  const horizontal = Math.sqrt(dx * dx + dz * dz - 0.159 ** 2);
  const base = Math.atan2(-dz, -dx) - Math.atan2(0.159, horizontal);
  const u = horizontal - 0.114;
  const v = 2.38 - 0.18 - y - toolHeight;
  const elbow = Math.acos(
    (u * u + v * v - 0.7 ** 2 - 0.586 ** 2) / (2 * 0.7 * 0.586),
  );
  const shoulder =
    -Math.atan2(v, u) -
    Math.atan2(0.586 * Math.sin(elbow), 0.7 + 0.586 * Math.cos(elbow));
  return [
    base,
    shoulder,
    elbow,
    -Math.PI / 2 - shoulder - elbow,
    Math.PI / 2,
    Math.PI / 2 - base - yaw + flangeClock,
  ];
}

import {
  block as forkBlock,
  finish as forkFinish,
} from "./spatial/furniture-parts";
function transferTool(wrist) {
  const mount = new THREE.Group();
  mount.rotation.x = Math.PI;
  wrist.add(mount);
  const tool = new THREE.Group();
  mount.add(tool);
  tool.rotation.y = flangeClock;
  const steel = forkFinish(0xaebdc4, 0.65, 0.29);
  const dark = forkFinish(0x22394c, 0.4, 0.32);
  const orange = forkFinish(0xd8723f, 0.25, 0.42);
  forkBlock(tool, orange, 0.092, 0.025, 0.087, 0, -0.126, 0, 0.009);
  forkBlock(tool, dark, 0.061, 0.15, 0.054, 0, -0.212, 0, 0.006);
  const seat = new THREE.Group();
  seat.position.set(0, -toolHeight, forkOffset);
  tool.add(seat);
  if (inlinePrep)
    return {
      mount,
      seat,
      tool,
      fingers: parallelHead(tool, seat, steel, dark, orange),
    };
  forkBlock(tool, steel, 0.25, 0.032, 0.038, 0, -toolHeight + 0.008, 0, 0.006);
  for (const side of [-1, 1]) {
    forkBlock(
      tool,
      steel,
      0.032,
      0.008,
      0.46,
      side * 0.103,
      -toolHeight - 0.004,
      0.23,
      0.002,
    );
    forkBlock(
      tool,
      orange,
      0.035,
      0.024,
      0.012,
      side * 0.103,
      -toolHeight + 0.004,
      forkOffset - 0.157,
      0.002,
    );
  }
  return { mount, seat, tool };
}
class TrayReplay {
  time = 0;
  frame = 0;
  last = 0;
  panel = document.createElement("section");
  play = document.createElement("button");
  seek = document.createElement("input");
  label = document.createElement("output");
  raw = new THREE.Color(0xf5ecdf);
  baked = new THREE.Color(0xce7634);
  constructor(scene, carriage, bar, params, slider, toggle, state) {
    this.scene = scene;
    this.carriage = carriage;
    this.joints = Array.from({ length: 6 }, (_, i) =>
      carriage.getObjectByName("fairino-fr10__j" + (i + 1)),
    );
    this.tray = scene.scene.getObjectByName("Transfer tray");
    this.study = this.tray.parent;
    this.endTool = transferTool(this.joints[5]);
    this.beside = inlinePrep || params.get("gantry") === "oven";
    this.duration = this.beside ? cDuration : cycleDuration;
    if (inlinePrep) {
      gripLever(scene.stationModels.get("bake"));
      this.keyed = params.get("tips") !== "flat";
      this.tipButton = document.createElement("button");
      this.tipButton.onclick = this.swapTips.bind(this);
      this.tipButton.style.cssText =
        "padding:7px;border:0;border-radius:6px;background:#163951;color:white;font:inherit;cursor:pointer";
      this.tipStatus = document.createElement("output");
      this.tipStatus.style.cssText = "color:#163951;font:600 13px system-ui";
      const section = document.createElement("section");
      section.style.cssText =
        "display:flex;align-items:center;gap:8px;width:100%";
      section.append(this.tipButton, this.tipStatus);
      bar.prepend(section);
    } else if (this.beside) this.clamp = buildHandleClamp(this.endTool.tool);
    this.manual = [slider, toggle, state];
    this.panel.id = "transfer-controls";
    this.panel.style.cssText =
      "position:fixed;z-index:78;right:12px;top:58px;max-width:calc(100vw - 185px);width:340px;display:grid;grid-template-columns:auto 1fr;gap:7px 12px;align-items:center;padding:10px;border:1px solid #16395120;border-radius:10px;background:#fffdf7ef;box-shadow:0 3px 16px #14243322;color:#163951;font:600 13px system-ui";
    this.play.style.cssText =
      "border:0;border-radius:6px;padding:8px 12px;background:#106c61;color:white;cursor:pointer;font:inherit";
    this.play.onclick = this.toggle.bind(this);
    this.seek.type = "range";
    this.seek.max = String(this.duration);
    this.seek.step = "0.01";
    this.seek.setAttribute("aria-label", "Tray transfer time");
    this.seek.style.cssText =
      "grid-column:1/-1;width:100%;margin:0;accent-color:#106c61";
    this.seek.oninput = this.scrub.bind(this);
    this.panel.append(this.play, this.label, this.seek);
    document.body.append(this.panel);
    for (const button of bar.querySelectorAll("button")) {
      if (button.textContent.endsWith(" position"))
        button.addEventListener("click", this.staticPose.bind(this));
    }
    this.tick = this.tick.bind(this);
    if (inlinePrep) this.positionFingers(0);
    if (inlinePrep && params.get("physics") === "lift") {
      this.duration = 4.5;
      this.seek.max = "4.5";
      this.lift = new LiftStudy(this, params);
      this.lift.load(this, params);
      return;
    }
    if (Object.hasOwn(carriage.userData.stops, params.get("stop")))
      this.staticPose();
    else {
      const start = Number(params.get("at"));
      this.draw(
        Number.isFinite(start)
          ? Math.max(0, Math.min(start, this.duration))
          : 0,
      );
      if (params.get("replay") === "play") this.toggle();
    }
  }
  positionFingers(grip) {
    const gap = setJawGap(this.endTool.fingers, grip, this.keyed);
    this.tipButton.textContent = this.keyed
      ? "Fit flat tips"
      : "Fit grooved tips";
    this.tipStatus.textContent =
      (this.keyed ? "Grooved" : "Flat") + " · " + gap + " mm opening";
  }
  swapTips() {
    this.pause();
    this.keyed = !this.keyed;
    const url = new URL(location.href);
    url.searchParams.set("tips", this.keyed ? "grooved" : "flat");
    url.searchParams.delete("replay");
    url.searchParams.set("at", String(this.time));
    history.replaceState(history.state, "", url);
    this.draw(this.time);
  }
  staticPose() {
    this.pause();
    this.drawTray(0);
    this.endTool.mount.visible = false;
    this.scene.transferLatch = undefined;
    this.scene.openingDegrees = Number(this.manual[0].value);
    this.scene.host.requestFrame();
    for (const item of this.manual) item.hidden = false;
    this.label.textContent = "Static pose";
    this.time = 0;
    this.seek.value = "0";
    this.play.textContent = "Play transfer";
  }
  drawTray(t) {
    const tray = this.tray;
    const pickup = this.beside ? doorDuration + 2.5 : 2.5;
    const loaded = this.beside ? doorDuration + 16 : 16;
    const unload = this.beside ? unloadStart + 4.6 : 31.3;
    const cool = this.beside ? unloadStart + 15.9 : 44.7;
    const held = (t >= pickup && t < loaded) || (t >= unload && t < cool);
    const parent = held ? this.endTool.seat : this.study;
    if (tray.parent !== parent) parent.add(tray);
    tray.rotation.y = 0;
    if (held) tray.position.set(0, 0, 0);
    else if (t < pickup) {
      const initial = inlinePrep ? cPath[2] : trayPath[2];
      tray.position.set(initial[2], initial[3], initial[4]);
    } else if (t < unload) {
      tray.position.set(ovenTrayX, 1.195, -1.67);
      if (!inlinePrep) tray.rotation.y = turn;
    } else if (this.beside) {
      tray.position.set(-0.46, 1.278, -1.84);
      if (!inlinePrep) tray.rotation.y = turn;
    } else tray.position.set(-1.26, 1.383, -0.43);
    tray.userData.pastry.color.lerpColors(
      this.raw,
      this.baked,
      THREE.MathUtils.smoothstep(
        t,
        this.beside ? bakeStart : 22.3,
        this.beside ? bakeEnd : 25,
      ),
    );
  }
  draw(t) {
    if (!this.endTool.mount.visible) {
      const url = new URL(location.href);
      url.searchParams.delete("stop");
      history.replaceState(history.state, "", url);
    }
    this.time = t;
    const pose = this.lift
      ? this.lift.sample(t, this)
      : this.beside
        ? besideOven(t)
        : sampleTransfer(t);
    if (this.beside) {
      this.carriage.position.z = pose.slide;
      this.scene.transferLatch = pose.latch;
      if (inlinePrep) {
        if (!this.lift) this.positionFingers(pose.grip);
      } else positionClamp(this.clamp, pose);
    }
    const angles = solveTransfer(pose);
    this.carriage.parent.position.x =
      pose.rail - this.carriage.parent.parent.position.x;
    for (let i = 0; i < 6; i++) this.joints[i].rotation.set(0, angles[i], 0);
    this.endTool.mount.visible = true;
    if (!this.lift) this.drawTray(t);
    this.scene.openingDegrees = pose.door;
    for (const item of this.manual) item.hidden = true;
    this.seek.value = String(t);
    this.label.textContent = pose.label;
    this.play.textContent = this.frame
      ? "Pause"
      : t === this.duration
        ? "Replay"
        : t
          ? "Resume"
          : this.lift
            ? "Play lift"
            : "Play transfer";
    this.scene.host.requestFrame();
  }
  pause() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
  scrub() {
    this.pause();
    this.draw(Number(this.seek.value));
  }
  toggle() {
    if (this.frame) {
      this.pause();
      this.draw(this.time);
      return;
    }
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
    this.draw(this.time === this.duration ? 0 : this.time);
  }
  tick(now) {
    if (!this.panel.isConnected || this.scene.life === "disposed") {
      this.pause();
      this.panel.remove();
      return;
    }
    if (this.scene.frame.time > 0) {
      this.pause();
      this.label.textContent = "Reset shift to preview";
      this.play.textContent = "Resume";
      return;
    }
    const next = Math.min(
      this.duration,
      this.time + Math.max(0, now - this.last) / (this.lift ? 3000 : 1000),
    );
    this.last = now;
    if (next === this.duration) this.pause();
    else this.frame = requestAnimationFrame(this.tick);
    this.draw(next);
  }
}

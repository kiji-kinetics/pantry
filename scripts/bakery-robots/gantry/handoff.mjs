import { properties } from "./properties.mjs";
import { makePie } from "../../../areas/kitchen/ui/features/production-run/overhead/pie.mjs";
import { RailScene } from "./rail-scene.mjs";
import { exchange, duration as railDuration } from "./exchange.mjs";
import * as THREE from "three";
import { TwoArmScene } from "../../../areas/kitchen/ui/features/production-run/two-arm/two-arm-scene.ts";
import { setMjPose } from "../../../areas/kitchen/ui/features/production-run/shared/spanner-station-scene.ts";

const play = document.querySelector("#play");
const seek = document.querySelector("input");
const speed = document.querySelector("select");
const clock = document.querySelector("output");
const fresh = document.querySelector("#fresh");
const baked = document.querySelector("#baked");

class HandoffScene extends TwoArmScene {
  constructor(container, setup) {
    super(container, setup);
    this.host.renderer.toneMappingExposure = 0.84;
    this.pies = [];
    for (const cooked of [false, true]) {
      for (let i = 0; i < 3; i++) this.pies.push(makePie(cooked));
    }
    this.setCameraPreset("overview");
    this.worldRoot.add(...this.pies);
  }
  setCameraPreset(view) {
    const aspect = this.host.camera.aspect;
    const distance = Math.max(1, 1.28 / aspect);
    const target = new THREE.Vector3(-0.35, 0.94, 0.76);
    if (view === "overview" || view === "overhead") {
      const eye =
        view === "overview"
          ? new THREE.Vector3(2.15, 2.55, 1.85)
          : new THREE.Vector3(0, 4.55, 0.025);
      this.host.moveCamera(
        eye.multiplyScalar(distance).add(target),
        target,
        350,
      );
    } else super.setCameraPreset(view);
  }
  show(frame) {
    super.show(frame);
    for (const [i, pie] of this.pies.entries()) setMjPose(pie, frame.pies[i]);
  }
}

const phases = {
  settle: "Ready",
  approach: "Approach prep",
  seat: "Align with tray",
  grasp: "Close jaws",
  hold: "Hold tray",
  lift: "Lift tray",
  stage: "Stage fresh tray",
  align_oven: "Align with oven",
  insert_oven: "Insert fresh tray",
  place: "Set down",
  release: "Release tray",
  clear_rear: "Clear rim",
  lift_clear: "Clear tray",
  out: "Withdraw",
  return_stage: "Return",
  settled: "Parked",
  done: "Parked",
  to_clear: "Approach oven",
  to_mouth: "Align with oven",
  enter_oven: "Reach into oven",
  extract: "Withdraw baked tray",
  clear_mouth: "Clear oven",
  over_rack: "Move to rack",
  retract: "Withdraw",
};
function action(phase) {
  return phases[phase.replace(/^c[12]_/, "")];
}
const params = new URLSearchParams(location.search);
const propertyKey = params.get("site");
const site = Object.hasOwn(properties, propertyKey)
  ? properties[propertyKey]
  : null;
const fixed = !site && params.has("fixed");
const locationLinks = document.querySelectorAll(
  "#locations a:not([href*=compare])",
);
for (const link of locationLinks) {
  if (
    new URL(link.href).searchParams.get("site") === (site ? propertyKey : null)
  )
    link.setAttribute("aria-current", "page");
}
if (site) {
  document.body.classList.add("property");
  document.title = site.name + " · Kiji Gantry";
  document.querySelector("header small").textContent =
    "KIJI GANTRY   /   " + site.district.toUpperCase();
  const facts = document.querySelector("#facts");
  facts.hidden = false;
  facts.textContent =
    site.area +
    "  ·  " +
    site.height.toFixed(3) +
    " m ceiling" +
    (propertyKey === "averu" ? " (assumed)" : "") +
    "  ·  Estimated plan";
  const nav = document.querySelector("nav");
  nav.replaceChildren();
  for (const [key, title] of [
    ["overview", "Cutaway"],
    ["overhead", "Top"],
    ["street", "Street"],
    ["entry", "Entry"],
    ["kitchen", "Gantry"],
  ]) {
    const button = document.createElement("button");
    button.textContent = title;
    button.dataset.view = key;
    button.setAttribute("aria-pressed", String(key === "overview"));
    nav.append(button);
  }
  document.querySelector("#options").hidden = false;
  document.querySelector("#options p").textContent = site.note;
}

if (fixed) document.querySelector('[data-view="latch"]').remove();
const container = document.querySelector("#view");
async function prepare() {
  if (!fixed)
    return {
      scene: new RailScene(container, site),
      duration: railDuration,
      chapters: [
        ["Start", 0],
        ["Latch", 1],
        ["Open", 6],
        ["Exchange", 17.4],
        ["Load", 24],
        ["Close", 35.5],
        ["Finish", railDuration],
      ],
    };
  const response = await fetch(
    new URL("../../../output/gantry/handoff.json", import.meta.url),
  );
  const { setup, frames } = await response.json();
  return {
    scene: new HandoffScene(container, setup),
    duration: frames.at(-1).time,
    frames,
    chapters: [
      ["Start", 0],
      ["Lift", 6.4],
      ["Withdraw", 11.8],
      ["Shelf clear", 15.12],
      ["Insert", 19.4],
      ["Finish", 29.6],
    ],
  };
}
const { scene, duration, frames, chapters } = await prepare();
seek.max = duration * 50;
document.querySelector("h1").textContent =
  site?.name ?? (fixed ? "Oven exchange" : "Overhead exchange");
for (const [name, at] of chapters) {
  const button = document.createElement("button");
  button.textContent = name;
  button.dataset.at = at;
  document.querySelector("#chapters").append(button);
}
let time = 0;
let last = null;
let pending = 0;
function draw(seconds) {
  time = Math.min(duration, seconds);
  const index = Math.round(time * 50);
  const frame = fixed ? frames[index] : exchange(time);
  scene.setFrame(frame);
  seek.value = index;
  clock.textContent = frame.time.toFixed(1) + " / " + duration + " s";
  if (!fixed) {
    const state = scene.replay.frames[Math.round(time * scene.replay.hz)];
    fresh.textContent =
      frame.loader.pose.label + " · Tilt " + state.loader.tilt.toFixed(2) + "°";
    baked.textContent =
      frame.unloader.pose.label +
      " · Tilt " +
      state.unloader.tilt.toFixed(2) +
      "°";
    return;
  }
  fresh.textContent =
    frame.cobot1Phase === "c1_align_oven" && !frame.clear
      ? "Wait for clear shelf"
      : action(frame.cobot1Phase);
  baked.textContent = action(frame.cobot2Phase);
}
function pause() {
  cancelAnimationFrame(pending);
  last = null;
  play.textContent = time === duration ? "Replay" : "Play";
}
function tick(now) {
  if (last === null) return;
  draw(time + (Math.max(0, now - last) * Number(speed.value)) / 1000);
  if (time >= duration) return pause();
  last = now;
  pending = requestAnimationFrame(tick);
}
function toggle() {
  if (last !== null) return pause();
  if (time >= duration) draw(0);
  last = performance.now();
  play.textContent = "Pause";
  pending = requestAnimationFrame(tick);
}
function scrub() {
  draw((Number(seek.value) / Number(seek.max)) * duration);
  pause();
}
function chapter(event) {
  draw(Number(event.currentTarget.dataset.at));
  pause();
}
function rememberView() {
  if (!site) return;
  for (const link of locationLinks) {
    const url = new URL(link.href);
    if (!url.searchParams.has("site")) continue;
    url.searchParams.set("view", scene.view);
    if (scene.empty) url.searchParams.set("shell", "1");
    else url.searchParams.delete("shell");
    link.href = url.href;
    if (url.searchParams.get("site") === propertyKey)
      history.replaceState(null, "", url);
  }
}
function camera(event) {
  for (const button of document.querySelectorAll("[data-view]"))
    button.setAttribute("aria-pressed", String(button === event.currentTarget));
  scene.setCameraPreset(event.currentTarget.dataset.view);
  rememberView();
}
function selectFit(event) {
  const empty = event.currentTarget.id === "empty";
  pause();
  document.querySelector("#fit").setAttribute("aria-pressed", String(!empty));
  document.querySelector("#empty").setAttribute("aria-pressed", String(empty));
  document.querySelector("footer").hidden = empty;
  document.querySelector("aside").hidden = empty;
  document.querySelector('[data-view="kitchen"]').disabled = empty;
  if (empty && scene.view === "kitchen")
    document.querySelector('[data-view="overview"]').click();
  scene.setEmpty(empty);
  rememberView();
}
try {
  await scene.load();
} catch (error) {
  fresh.textContent = error.message;
  throw error;
}
if (site) {
  document.querySelector("#empty").onclick = selectFit;
  document.querySelector("#fit").onclick = selectFit;
}
play.disabled = false;
play.onclick = toggle;
seek.oninput = scrub;
for (const button of document.querySelectorAll("[data-view]"))
  button.onclick = camera;
for (const button of document.querySelectorAll("[data-at]"))
  button.onclick = chapter;
draw(fixed ? 13.8 : 17.4);
if (site && params.has("shell")) document.querySelector("#empty").click();
if (site)
  for (const b of document.querySelectorAll("[data-view]")) {
    if (b.dataset.view === params.get("view")) b.click();
  }
if (params.has("play") && !scene.empty) {
  draw(0);
  toggle();
}
if (site && params.has("blender")) {
  pause();
  scene.setCameraPreset("street");
  const { exportBakery } = await import("./export-blender.mjs");
  await exportBakery(scene, propertyKey);
  draw(time);
}

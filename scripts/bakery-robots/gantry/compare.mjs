import * as THREE from "three";
import { RailScene } from "./rail-scene.mjs";
import { properties } from "./properties.mjs";
import { exchange } from "./exchange.mjs";
import { displayRoom } from "./property-room.mjs";

const stations = [
  ["Dough bench", "Dough & mixer"],
  ["Freezer and ingredients", "Hob & freezer"],
  ["Cooling rack", "Cooling rack"],
  ["Prep", "Prep bench"],
  ["Oven base", "Oven & rail"],
  ["Wash station", "Sinks & washer"],
  ["Proposed counter", "Pies & coffee"],
  ["Window seating", "Four seats"],
  ["Self-service bread", "Bread shelf"],
];
function labelStations(container, scene, camera) {
  for (const label of container.querySelectorAll(".station")) label.remove();
  if (view !== "plan" || container.clientWidth < 330) return;
  const { room } = scene.room;
  const point = new THREE.Vector3();
  room.updateWorldMatrix(true, true);
  camera.updateMatrixWorld();
  const sorted = [];
  for (const [name, text] of stations) {
    const object = room.getObjectByName(name);
    object.getWorldPosition(point).project(camera);
    sorted.push({ text, y: ((1 - point.y) * container.clientHeight) / 2 });
  }
  sorted.sort(byHeight);
  let last = -60;
  const edge = new THREE.Vector3(
    scene.site === properties.seki ? 1.78 : 1.97,
    0,
    0,
  ).project(camera);
  const start = ((1 + edge.x) * container.clientWidth) / 2;
  if (container.clientWidth - start < 105) return;
  for (const { text, y } of sorted) {
    const label = document.createElement("span");
    label.className = "station";
    label.textContent = text;
    last = Math.max(
      y,
      last + Math.max(30, Math.min(48, container.clientHeight * 0.03)),
    );
    label.style.top = last + "px";
    label.style.left = start + "px";
    container.append(label);
  }
}
function byHeight(a, b) {
  return a.y - b.y;
}
const status = document.querySelector("#status");
const buttons = document.querySelectorAll("[data-view]");
const scenes = [];
let view = "plan";
async function createPanel(key) {
  const container = document.getElementById(key);
  const scene = new RailScene(container, properties[key]);
  await scene.load();
  scene.setFrame(exchange(17.4));
  const { host } = scene;
  host.stopCameraMove();
  host.orbit.enabled = false;
  host.useCamera(new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 80));
  host.orbit.maxPolarAngle = Math.PI;
  const map = new THREE.Group();
  host.scene.add(map);
  map.add(scene.room.room);
  return { container, scene, map };
}
function layout({ container, scene, map }) {
  const { site, host, room } = scene;
  const seki = site === properties.seki;
  const aspect = container.clientWidth / container.clientHeight;
  const plan = view === "plan";
  const street = view === "street";
  const camera = host.camera;
  map.rotation.y = seki ? -Math.PI / 2 : Math.PI / 2;
  displayRoom(
    room,
    site,
    street ? "street" : plan ? "overhead" : "overview",
    false,
  );
  scene.beam.visible = !plan;
  const center = new THREE.Vector3(seki ? -0.33 : 0, 0.92, seki ? 0.84 : 0);
  let height = Math.max(13.75, 6.28 / aspect);
  let eye = new THREE.Vector3(0, 20, 0.001);
  if (view === "windows") {
    eye.set(-3.8, 15, 10.1);
    height = Math.max(14.65, 9.7 / aspect);
  }
  if (street) {
    center.set(seki ? -0.8 : -0.16, 1.04, seki ? 5.7 : 1.7);
    eye.set(seki ? -0.85 : -10, 1.28, 14);
    height = Math.max(6.5, (seki ? 7.65 : 11.7) / aspect);
  }
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.right = (height * aspect) / 2;
  camera.left = -camera.right;
  camera.position.copy(eye.add(center));
  camera.updateProjectionMatrix();
  host.orbit.target.copy(center);
  host.orbit.update();
  labelStations(container, scene, camera);
  host.requestFrame();
}
function redraw() {
  for (const panel of scenes) layout(panel);
  for (const b of buttons)
    b.setAttribute("aria-pressed", String(b.dataset.view === view));
  status.textContent =
    view === "street"
      ? "Proposed shopfronts · Verify glazing on site"
      : view === "plan"
        ? "Same scale · Street at bottom · Blue edges show windows"
        : "Window frames and glazing · Proposed fit-out";
}
function selectView(event) {
  view = event.currentTarget.dataset.view;
  history.replaceState(null, "", "?view=" + view);
  redraw();
}
for (const b of buttons) {
  if (b.dataset.view === new URLSearchParams(location.search).get("view"))
    view = b.dataset.view;
  b.onclick = selectView;
}
scenes.push(
  ...(await Promise.all([createPanel("seki"), createPanel("averu")])),
);
new ResizeObserver(redraw).observe(document.querySelector("main"));
redraw();

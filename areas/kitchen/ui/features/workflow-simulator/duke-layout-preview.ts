import * as THREE from "three";
import {
  applianceFootprint,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import { BAKERY_FLOOR_PLANS } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import { inductionHobUrl } from "../production-run/appliance-sample-three";
import { block, finish } from "./spatial/furniture-parts";
import { disposeObject } from "../scene/dispose";

const plan = "nihonbashi-duke-scala";
const room = BAKERY_FLOOR_PLANS[plan];
const key = "duke-preview-plumbing";
type Position = { x: number; z: number; rotY: number };
type Item = {
  name: string;
  root: THREE.Object3D;
  width: number;
  depth: number;
  reverse: boolean;
} & ({ kind: "station"; id: ApplianceId } | { kind: "fixture"; id: string });
type Box = [number, number, number, number, number];
const stations = [
  ["bake", "Oven bench"],
  ["stage", "Prep fridge"],
  ["portion", "Portion bench"],
  ["cool", "Tray rack"],
  ["pack", "Coffee bench"],
] as const;

const milkWidth = 0.6;
const milkDepth = 0.65;
const milkTop = 0.85;

function milkStation() {
  const group = new THREE.Group();
  group.name = "milk-fridge";
  const trim = finish(0x28363c, 0.25);
  const steel = finish(0xbecacc, 0.5, 0.32);
  const brushed = finish(0xcdd6d6, 0.42, 0.38);
  block(group, trim, 0.54, 0.09, 0.55, 0, 0.045, -0.015);
  block(group, steel, 0.59, 0.71, 0.59, 0, 0.445, -0.025, 0.008);
  block(group, steel, milkWidth, 0.05, milkDepth, 0, milkTop - 0.025, 0, 0.006);
  block(group, trim, 0.56, 0.53, 0.012, 0, 0.513, 0.275);
  for (const side of [-1, 1]) {
    const track = side === 1 ? 0.306 : 0.285;
    block(
      group,
      brushed,
      0.281,
      0.516,
      0.018,
      side * 0.135,
      0.513,
      track,
      0.004,
    );
    block(group, trim, 0.016, 0.135, 0.005, side * 0.244, 0.649, track + 0.01);
  }
  for (let row = 0; row < 6; row++) {
    block(group, trim, 0.35, 0.007, 0.006, -0.08, 0.122 + row * 0.018, 0.271);
  }
  block(group, trim, 0.115, 0.052, 0.008, 0.186, 0.18, 0.273);
  block(group, finish(0x78cbcb), 0.051, 0.018, 0.005, 0.17, 0.18, 0.28);
  group.position.set(-0.68, 0, 0.16);
  group.rotation.y = -Math.PI / 2;
  return group;
}

async function mountInductionHob(parent: THREE.Group, redraw: () => void) {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { scene } = await new GLTFLoader().loadAsync(
    inductionHobUrl("maruzen"),
  );
  if (!parent.parent) {
    disposeObject(scene);
    return;
  }
  scene.name = "milk-induction";
  scene.position.set(-0.095, milkTop, 0.02);
  parent.add(scene);
  redraw();
}

function dishwasher() {
  const group = new THREE.Group();
  const metal = finish(0xadbcc6, 0.45, 0.33),
    black = finish(0x192831),
    front = finish(0xd5dfe1, 0.52, 0.34);
  group.name = "dishwasher";
  block(group, black, 0.55, 0.09, 0.55, 0, 0.045, 0);
  block(group, metal, 0.59, 0.72, 0.58, 0, 0.45, -0.035, 0.01);
  block(group, front, 0.6, 0.04, 0.65, 0, 0.83, 0, 0.007);
  block(group, front, 0.58, 0.54, 0.038, 0, 0.46, 0.272, 0.007);
  block(group, black, 0.58, 0.066, 0.03, 0, 0.765, 0.27, 0.005);
  block(group, finish(0x64cece), 0.12, 0.035, 0.01, 0.14, 0.765, 0.288);
  block(group, metal, 0.49, 0.034, 0.04, 0, 0.682, 0.309, 0.006);
  group.position.set(-0.68, 0, -0.46);
  group.rotation.y = -Math.PI / 2;
  return group;
}
function pose(item: Item) {
  return {
    x: item.root.position.x,
    z: item.root.position.z,
    rotY: item.root.rotation.y,
  };
}
function place(item: Item, p: Position) {
  item.root.position.set(p.x, 0, p.z);
  item.root.rotation.y = p.rotY;
  item.root.updateMatrixWorld(true);
}
function envelope(item: Item): Box {
  const p = pose(item);
  return [
    p.x,
    p.z,
    item.width,
    item.depth,
    p.rotY + (item.reverse ? Math.PI : 0),
  ];
}
function doorClearance(front: number) {
  if (front < 550) return " · Door blocked by " + (550 - front) + " mm";
  return (
    " · Open door " + (front >= 2000 ? "≥" : "") + (front - 550) + " mm left"
  );
}
function frontSpace(n: number) {
  return n >= 2000 ? "≥2,000 mm" : n + " mm";
}
function readPositions() {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {};
  }
}
function fixedBoxes() {
  const boxes: { name: string; box: Box }[] = [];
  for (const wall of room.walls) {
    const w = Math.abs(wall.x0 - wall.x1),
      d = Math.abs(wall.z0 - wall.z1);
    boxes.push({
      name: wall.id.startsWith("counter") ? "Counter" : "Wall",
      box: [
        (wall.x0 + wall.x1) / 2,
        (wall.z0 + wall.z1) / 2,
        w + wall.thickness,
        d + wall.thickness,
        0,
      ],
    });
  }
  boxes.push(
    { name: "WC", box: [1.775, -2.405, 1.6, 1.7, 0] },
    { name: "Side entrance", box: [-2.215, 1.25, 0.54, 0.82, 0] },
    { name: "WC approach", box: [0.555, -2.35, 0.75, 0.8, 0] },
  );
  return boxes;
}

/**
 * The equipment choice of the bar: a previous and a next button round the name.
 * It is not a dropdown, because each Portal dropdown is the shared `Select`,
 * and this bar is plain DOM over the canvas.
 */
class EquipmentPicker {
  readonly element = document.createElement("div");
  readonly buttons = [
    document.createElement("button"),
    document.createElement("button"),
  ] as const;
  private readonly label = document.createElement("span");
  private readonly options: { id: string; name: string }[] = [];
  selectedIndex = 0;
  onchange: () => void = () => {};
  constructor() {
    const [previous, next] = this.buttons;
    previous.textContent = "\u2039";
    previous.ariaLabel = "Previous equipment";
    previous.onclick = () => this.step(-1);
    next.textContent = "\u203a";
    next.ariaLabel = "Next equipment";
    next.onclick = () => this.step(1);
    this.element.setAttribute("role", "group");
    this.element.ariaLabel = "Kitchen equipment";
    this.element.style.cssText =
      "display:flex;flex:1;min-width:170px;align-items:center;gap:5px";
    this.label.ariaLive = "polite";
    this.label.style.cssText =
      "flex:1;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    this.element.append(previous, this.label, next);
  }
  add(name: string, id: string) {
    this.options.push({ id, name });
    this.show();
  }
  rename(id: string, name: string) {
    const option = this.options.find((o) => o.id === id);
    if (option) option.name = name;
    this.show();
  }
  set value(id: string) {
    const index = this.options.findIndex((o) => o.id === id);
    if (index >= 0) this.selectedIndex = index;
    this.show();
  }
  private step(by: number) {
    const count = this.options.length;
    if (count === 0) return;
    this.selectedIndex = (this.selectedIndex + by + count) % count;
    this.show();
    this.onchange();
  }
  private show() {
    this.label.textContent = this.options[this.selectedIndex]?.name ?? "";
  }
}

export class DukeLayoutPreview {
  private readonly items: Item[] = [];
  private readonly bar = document.createElement("div");
  private readonly picker = new EquipmentPicker();
  private readonly report = document.createElement("div");
  private readonly outline = new THREE.Box3Helper(new THREE.Box3(), 0x009daf);
  private readonly abort = new AbortController();
  private readonly history: { item: Item; before: Position }[] = [];
  private readonly washer = dishwasher();
  private readonly milk = milkStation();
  private readonly door = new THREE.Mesh(
    new THREE.BoxGeometry(0.59, 0.025, 0.55),
    new THREE.MeshBasicMaterial({
      color: 0x009daf,
      opacity: 0.38,
      transparent: true,
      depthWrite: false,
    }),
  );
  private readonly undo = document.createElement("button");
  private drag: {
    item: Item;
    before: Position;
    point: THREE.Vector3;
    pointer: number;
    height: number;
  } | null = null;
  private version = 0;
  constructor(
    private canvas: HTMLCanvasElement,
    private camera: THREE.Camera,
    scene: THREE.Scene,
    models: ReadonlyMap<string, THREE.Group>,
    private redraw: () => void,
  ) {
    for (const [id, name] of stations) {
      const root = models.get(id);
      if (!root) continue;
      const fp = applianceFootprint(plan, id);
      this.items.push({
        name,
        root,
        kind: "station",
        id,
        width: fp.halfWidth * 2,
        depth: fp.halfDepth * 2,
        reverse: id === "pack",
      });
    }
    for (const f of room.fixtures) {
      const root = scene.getObjectByName("fixture:" + f.id);
      if (!root || f.kind === "toilet") continue;
      const side = f.facing === "west" || f.facing === "east";
      const w = f.x1 - f.x0,
        d = f.z1 - f.z0;
      this.items.push({
        name: f.label,
        kind: "fixture",
        id: f.id,
        root,
        width: side ? d : w,
        depth: side ? w : d,
        reverse: false,
      });
    }
    scene.add(this.washer, this.outline, this.door, this.milk);
    void mountInductionHob(this.milk, this.redraw).catch(() => {
      this.picker.rename("milk", "Milk fridge · Hob unavailable");
    });
    this.items.push({
      name: "Dishwasher",
      id: "dishwasher",
      kind: "fixture",
      root: this.washer,
      width: 0.6,
      depth: 0.65,
      reverse: false,
    });
    this.items.push({
      name: "Milk fridge + induction",
      id: "milk",
      kind: "fixture",
      root: this.milk,
      width: milkWidth,
      depth: milkDepth,
      reverse: false,
    });
    const saved = readPositions();
    const defaults: Record<string, Position> = {
      "fixture-ice": { x: -2.21, z: 0.61, rotY: Math.PI / 2 },
      "fixture-sink": { x: -0.68, z: -1.28, rotY: -Math.PI / 2 },
    };
    for (const item of this.items) {
      const p = saved?.[item.id] ?? defaults[item.id];
      if (
        item.kind === "fixture" &&
        p &&
        [p.x, p.z, p.rotY].every(Number.isFinite)
      )
        place(item, p);
      this.picker.add(item.name, item.id);
    }
    this.picker.value = "milk";
    this.picker.onchange = this.check;
    const rotate = document.createElement("button");
    rotate.textContent = "Rotate";
    rotate.onclick = this.rotate;
    this.undo.textContent = "Undo";
    this.undo.onclick = this.revert;
    this.undo.disabled = true;
    const check = document.createElement("button");
    check.textContent = "MuJoCo";
    check.onclick = this.check;
    this.bar.style.cssText =
      "position:absolute;bottom:62px;left:50%;transform:translateX(-50%);z-index:10;background:#fffffff5;color:#183448;padding:8px;border-radius:12px;box-shadow:0 2px 12px #14334522;font:13px system-ui;display:flex;flex-wrap:wrap;gap:5px;max-width:460px;width:calc(100% - 20px);align-items:center";
    for (const el of [...this.picker.buttons, rotate, this.undo, check]) {
      el.style.cssText =
        "padding:6px 8px;border:1px solid #c6d4dc;border-radius:7px;cursor:pointer;background:white;color:#183448;font:inherit";
    }
    this.bar.append(this.picker.element, rotate, this.undo, check);
    check.style.background = "#17465c";
    check.style.color = "white";
    this.report.style.cssText = "width:100%;font-size:12px;text-align:center";
    this.bar.append(this.report);
    canvas.parentElement?.append(this.bar);
    const options = { capture: true, signal: this.abort.signal };
    window.addEventListener("keydown", this.nudge, options);
    window.addEventListener("pointerdown", this.down, options);
    window.addEventListener("pointermove", this.move, options);
    window.addEventListener("pointerup", this.up, options);
    window.addEventListener("pointercancel", this.cancel, options);
    this.check();
  }
  private selected() {
    return this.items[this.picker.selectedIndex]!;
  }
  private ray(event: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        (2 * (event.clientX - r.left)) / r.width - 1,
        1 - (2 * (event.clientY - r.top)) / r.height,
      ),
      this.camera,
    );
    return ray;
  }
  private down = (event: PointerEvent) => {
    if (
      event.target !== this.canvas ||
      event.button !== 0 ||
      this.drag ||
      event.altKey
    )
      return;
    const ray = this.ray(event);
    const hits = ray.intersectObjects(
      this.items.map((i) => i.root),
      true,
    );
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node) {
        const item = this.items.find((i) => i.root === node);
        if (item) {
          event.stopImmediatePropagation();
          this.canvas.setPointerCapture(event.pointerId);
          this.picker.value = item.id;
          this.drag = {
            item,
            before: pose(item),
            point: hit.point,
            pointer: event.pointerId,
            height: hit.point.y,
          };
          this.version++;
          this.report.textContent =
            "Drag to move · Release to check clearances";
          this.highlight();
          return;
        }
        node = node.parent;
      }
    }
  };
  private move = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    event.stopImmediatePropagation();
    const point = this.ray(event).ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -drag.height),
      new THREE.Vector3(),
    );
    if (!point) return;
    const x = drag.before.x + point.x - drag.point.x,
      z = drag.before.z + point.z - drag.point.z;
    this.fit(drag.item, {
      x: Math.round(x * 100) / 100,
      z: Math.round(z * 100) / 100,
      rotY: drag.before.rotY,
    });
    this.highlight();
  };
  private fit(item: Item, p: Position) {
    const c = Math.abs(Math.cos(p.rotY)),
      s = Math.abs(Math.sin(p.rotY));
    const dx = (item.width * c + item.depth * s) / 2,
      dz = (item.depth * c + item.width * s) / 2;
    place(item, {
      x: THREE.MathUtils.clamp(p.x, -2.515 + dx, 0.93 - dx),
      z: THREE.MathUtils.clamp(p.z, -3.195 + dz, 1.68 - dz),
      rotY: p.rotY,
    });
  }
  private cancel = (event: PointerEvent) => {
    if (this.drag?.pointer !== event.pointerId) return;
    place(this.drag.item, this.drag.before);
    this.drag = null;
    this.check();
  };
  private up = (event: PointerEvent) => {
    if (this.drag?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    const { item, before } = this.drag;
    this.drag = null;
    const p = pose(item);
    if (p.x !== before.x || p.z !== before.z) this.commit(item, before);
    else this.check();
  };
  private nudge = (event: KeyboardEvent) => {
    if (
      this.drag ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLSelectElement ||
      event.target instanceof HTMLTextAreaElement
    )
      return;
    const x =
      Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const z =
      Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!x && !z) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const item = this.selected(),
      before = pose(item),
      step = event.shiftKey ? 0.1 : 0.01;
    this.fit(item, {
      x: before.x + x * step,
      z: before.z + z * step,
      rotY: before.rotY,
    });
    this.commit(item, before);
  };
  private rotate = () => {
    const item = this.selected(),
      before = pose(item);
    this.fit(item, { ...before, rotY: before.rotY + Math.PI / 2 });
    this.commit(item, before);
  };
  private revert = () => {
    const last = this.history.pop();
    if (!last) return;
    this.picker.value = last.item.id;
    place(last.item, last.before);
    this.commit(last.item, null);
  };
  private commit(item: Item, before: Position | null) {
    if (before) this.history.push({ item, before });
    this.undo.disabled = !this.history.length;
    if (item.kind === "station") {
      floorPlanWorkspace.setPoses(plan, [{ id: item.id, ...pose(item) }]);
      return;
    }
    localStorage.setItem(
      key,
      JSON.stringify(
        Object.fromEntries(
          this.items
            .filter((i) => i.kind === "fixture")
            .map((i) => [i.id, pose(i)]),
        ),
      ),
    );
    this.check();
  }
  private highlight() {
    const [x, z, w, d, a] = envelope(this.selected());
    const c = Math.abs(Math.cos(a)),
      s = Math.abs(Math.sin(a));
    this.outline.box.setFromCenterAndSize(
      new THREE.Vector3(x, 0.46, z),
      new THREE.Vector3(w * c + d * s, 0.91, w * s + d * c),
    );
    this.door.visible = this.selected().id === "dishwasher";
    this.door.position.set(x + Math.sin(a) * 0.6, 0.18, z + Math.cos(a) * 0.6);
    this.door.rotation.y = a;
    this.redraw();
  }
  check = async () => {
    const version = ++this.version;
    this.highlight();
    const boxes = fixedBoxes();
    const names = [
      ...this.items.map((i) => i.name),
      ...boxes.map((b) => b.name),
    ];
    this.report.textContent = "MuJoCo · Checking floor clearances…";
    try {
      const response = await fetch("http://127.0.0.1:5297/clearances", {
        method: "POST",
        body: JSON.stringify([
          ...this.items.map(envelope),
          ...boxes.map((b) => b.box),
        ]),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (version !== this.version) return;
      const idx = this.picker.selectedIndex;
      const r = result[idx];
      const conflicts = [];
      for (let i = 0; i < this.items.length; i++) {
        const row = result[i];
        if (
          (row.gap < -0.01 && row.neighbor > i) ||
          (row.gap < -0.01 && result[row.neighbor].neighbor !== i)
        )
          conflicts.push(names[i] + " / " + names[row.neighbor]);
      }
      const door =
        this.selected().id === "dishwasher" ? doorClearance(r.front) : "";
      this.report.style.color =
        conflicts.length ||
        (this.selected().id === "dishwasher" && r.front < 550)
          ? "#a23b20"
          : "#19495a";
      this.report.textContent =
        "Front " +
        frontSpace(r.front) +
        (r.blocker === null ? "" : " to " + names[r.blocker]) +
        door +
        " · " +
        (conflicts.length
          ? "Overlap: " + conflicts.join(", ")
          : "No footprint overlaps");
      this.report.title =
        "Estimated floor boxes only. Dishwasher door allowance 550 mm. No people, overhead fixtures or robot motion.";
    } catch {
      if (version === this.version)
        this.report.textContent = "MuJoCo unavailable · No clearance result";
    }
  };
  dispose() {
    this.abort.abort();
    this.version++;
    this.bar.remove();
    this.outline.removeFromParent();
    this.outline.dispose();
    this.door.removeFromParent();
    disposeObject(this.door);
    this.milk.removeFromParent();
    disposeObject(this.milk);
    this.washer.removeFromParent();
    disposeObject(this.washer);
  }
}

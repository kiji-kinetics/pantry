import { createRoot } from "react-dom/client";
import {
  parsePersistentCell,
  parsePersistentPhysicsMotion,
  parsePersistentPhysicsScene,
  type PersistentPhysicsMotion,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { JobRecordingPlayer } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";
import { ComposedCellScene } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/spatial/composed-cell-scene";
import { samplePhysics } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/spatial/physics-model";
import { isRecord } from "@kiji-kinetics/std";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { fixtureJson, recordingSource } from "./recording-fixture";

const root = document.getElementById("root");
if (root === null) throw new Error("The page has no root.");
const view = document.createElement("div");
view.id = "composed-cell-view";
view.style.cssText = "height:420px;max-width:720px;margin:24px auto 0;";
document.body.insertBefore(view, root);

const fixture = await fixtureJson("/composed/custom-cell.json");
if (!isRecord(fixture) || !Array.isArray(fixture.operations))
  throw new Error("The fixture holds no composed cell.");
const cell = parsePersistentCell(fixture.definition);
if (cell === null || cell.fixture !== "persistent-composed/1")
  throw new Error("The fixture's cell is not a composed workcell.");
const reported = parsePersistentPhysicsScene(
  cell,
  fixture.presentation,
  fixture.robotGlbSha256,
);
const motions = new Map<string, PersistentPhysicsMotion>();
for (const operation of fixture.operations as unknown[]) {
  if (!isRecord(operation) || !Array.isArray(operation.samples)) continue;
  motions.set(
    String(operation.name),
    parsePersistentPhysicsMotion(reported, operation.samples),
  );
}

const scene = new ComposedCellScene(
  view,
  cell.workcell,
  cell.ingredients.massKg,
);
const loaded = scene.load();

function motionOf(name: string): PersistentPhysicsMotion {
  const motion = motions.get(name);
  if (motion === undefined) throw new Error(`No operation ${name}.`);
  return motion;
}

Object.assign(window, {
  composedCell: {
    ready: () => loaded.then(() => true),
    partPose: (name: string) => scene.partPose(name),
    doorAngle: () => scene.doorAngle(),
    show(name: string, seconds: number) {
      scene.setFrame({ motion: motionOf(name), seconds });
    },
    sample: (name: string, seconds: number) =>
      samplePhysics(motionOf(name), seconds),
    seconds(name: string) {
      const motion = motionOf(name);
      return (motion.endStep - motion.samples[0].step) * 0.002;
    },
    reported: () =>
      reported.geometry
        .filter((part) => part.body === "world")
        .map((part) => ({ name: part.name, pose: part.pose })),
  },
});

createRoot(root).render(
  <main style={{ maxWidth: 720, margin: "24px auto", padding: "0 16px" }}>
    <JobRecordingPlayer source={recordingSource} />
  </main>,
);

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

// A workcell that the engine composed at runtime (Plan 107, Phase 5), drawn
// by the Portal with no engine: `?recording=<origin>`. The origin serves
//  - /composed/custom-cell.json: the cell of the journey
//    runtime-mjspec-workcell (a floor with a column, an articulated oven
//    door and two carriers) with the samples of its operations;
//  - /document.json, /scenes.json and /artifacts/<digest>: the stored run of
//    a reach check, which the product's recording player shows below.
// The browser journey runtime-mjspec-workcell-browser runs here and reads
// `window.composedCell`. No production build names this page.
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
// The scene that the engine reports gives the samples their checks; the
// Portal's scene takes the layout alone.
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
    /** Resolves when the robot model is in the scene. */
    ready: () => loaded.then(() => true),
    /** The pose of a part as the scene draws it now, in the physics frame. */
    partPose: (name: string) => scene.partPose(name),
    doorAngle: () => scene.doorAngle(),
    /** Shows an operation at a time from its start, in seconds. */
    show(name: string, seconds: number) {
      scene.setFrame({ motion: motionOf(name), seconds });
    },
    /** The recorded sample of an operation at that time. */
    sample: (name: string, seconds: number) =>
      samplePhysics(motionOf(name), seconds),
    seconds(name: string) {
      const motion = motionOf(name);
      return (motion.endStep - motion.samples[0].step) * 0.002;
    },
    /** The fixed parts that the engine reports, with their poses. */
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

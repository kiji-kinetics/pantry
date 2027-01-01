import { furnish } from "./shop-kit.mjs";
import { buildRoom, displayRoom, roomView } from "./property-room.mjs";
import * as THREE from "three";
import { OverheadScene } from "../../../areas/kitchen/ui/features/production-run/overhead/scene.mjs";
import { duration } from "./exchange.mjs";

async function loadContactReplay(signal) {
  const url = new URL("../../../output/gantry/overhead.json", import.meta.url);
  const response = await fetch(url, { signal });
  if (!response.ok || !response.headers.get("content-type")?.includes("json"))
    throw new Error(
      "Export overhead.json from the native overhead-exchange journey.",
    );
  const replay = await response.json();
  if (
    replay.frames?.length !== duration * replay.hz + 1 ||
    !replay.report?.physicsHz ||
    !Number.isFinite(replay.frames[0].unloader.trim) ||
    !Number.isFinite(replay.frames[0].loader.trim)
  )
    throw new Error(
      "Regenerate overhead.json with the native overhead-exchange journey.",
    );
  return replay;
}

export class RailScene extends OverheadScene {
  constructor(container, site) {
    super(container, null, site);
    if (site) {
      this.worldRoot.visible = false;
      this.room = buildRoom(this.host.scene, site);
      this.room.room.add(this.root);
      this.root.position.set(site.rail[0], 0, site.rail[1]);
      this.root.rotation.y = site.yaw;

      for (const light of this.host.scene.children) {
        if (light.isDirectionalLight && light.castShadow) {
          Object.assign(light.shadow.camera, {
            left: -8,
            right: 8,
            top: 8,
            bottom: -8,
            far: 26,
          });
          light.position.multiplyScalar(2);
          light.shadow.camera.updateProjectionMatrix();
        }
      }
      this.host.resize();
    }
    this.setCameraPreset("overview");
  }
  setEmpty(empty) {
    this.empty = empty;
    this.root.visible = !empty;
    displayRoom(this.room, this.site, this.view, empty);
    this.host.requestFrame();
  }
  setCameraPreset(view) {
    this.view = view;
    if (this.site) {
      const camera = this.host.camera;
      camera.fov = view === "entry" ? 67 : 35;
      camera.updateProjectionMatrix();
      displayRoom(this.room, this.site, view, this.empty);
      this.beam.visible = view !== "overhead";
      if (view === "kitchen") {
        const eye = this.root.localToWorld(new THREE.Vector3(0.12, 2.76, 5.28));
        const center = this.root.localToWorld(new THREE.Vector3(0, 1.31, 0.32));
        this.host.moveCamera(eye, center, 380);
      } else {
        const { eye, center } = roomView(
          this.site,
          view,
          this.host.camera.aspect,
        );
        this.host.moveCamera(eye, center, 420);
      }
      return;
    }
    super.setCameraPreset(view);
  }
  async loadParts(signal) {
    const [parts, replay] = await Promise.all([
      super.loadParts(signal),
      loadContactReplay(signal),
      this.site && furnish(this.room.fit, this.site),
    ]);
    this.replay = replay;
    return parts;
  }
}

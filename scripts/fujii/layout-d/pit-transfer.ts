import { cell as stationCell } from "../../../../../scripts/fujii/layout-d/cell.mjs";
import {
  duration as pitEnd,
  sampleCycle,
} from "../../../../../scripts/bakery-robots/gantry/transfer.mjs";
function selectPitView(s, name, url) {
  const arm = s.pitArm;
  const gripView = name === "Tray grip" || name === "Door grip";
  if (gripView || ["Side", "Transfer", "Track", "Latch"].includes(name)) {
    if (!arm.player) {
      arm.player = new PitTransfer(s);
      arm.player.draw(
        THREE.MathUtils.clamp(
          Number(url.searchParams.get("at")) || 0,
          0,
          pitEnd,
        ),
      );
      if (url.searchParams.get("replay") === "play") arm.player.toggle();
    }
    if (gripView) {
      arm.player.pause();
      arm.player.draw(name === "Tray grip" ? 17 : 1);
    }
    s.siteSummary.hidden = true;
    return;
  }
  if (arm.player) {
    arm.player.pause();
    arm.player.panel.remove();
    arm.player = null;
  }
  s.siteSummary.hidden = false;
  showPitReach(s, name);
}

class PitTransfer extends TransferPlayer {
  constructor(scene) {
    super(scene, pitEnd);
    this.panel.style.top = "auto";
    this.panel.style.bottom = "max(23%, 145px)";
  }
  draw(t) {
    this.time = t;
    const s = this.scene;
    const { tray, carriage, tool } = s.pitArm;
    const beam = carriage.parent.parent;
    const {
      pose,
      angles,
      tray: position,
      browning,
    } = sampleCycle(stationCell, t);
    carriage.parent.position.x = pose.rail - beam.position.x;
    for (const [i, angle] of angles.entries())
      carriage
        .getObjectByName("fairino-fr10__j" + (i + 1))
        .rotation.set(0, angle, 0);
    const opening = gripper.setJawGap(tool.fingers, pose.grip);
    s.openingDegrees = pose.door;
    s.transferLatch = pose.latch;
    tray.position.set(...position);
    tray.userData.pastry.color.lerpColors(this.raw, this.baked, browning);
    const action = t === pitEnd ? "Cooling · door closed" : pose.label;
    this.report(Math.floor(t) + " s · " + action + " · " + opening + " mm", t);
  }
}

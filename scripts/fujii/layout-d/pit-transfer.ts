// Time is in seconds. The tray centre is expressed in the mirrored rail frame,
// with Y measured above the recessed kitchen floor.
const pitBakeStart = 42;
const pitBakeEnd = 45;
const pitEnd = 80;
const gripApproach = 0.065;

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

function pitPoint(target, offset, label, grip = 0) {
  const [x, y, z] = target;
  return {
    x,
    y,
    z,
    rail: x + offset,
    yaw: turn,
    door: 100,
    latch: 0,
    grip,
    label,
    slide: 0,
    drop: 0,
  };
}

// Use the actual swivel transform. Its local X points away from the hinge.
// The wrist stays behind the fingers along the rotating tab axis.
function pitDoor(s, t, closing) {
  const u = closing ? 8 - t : t;
  const door = 100 * easeStep(u, 2, 6);
  const latch = 0.35 * (easeStep(u, 1, 2) - easeStep(u, 6, 7));
  const grip = easeStep(u, 0.5, 1) - easeStep(u, 7, 7.5);
  const retreat =
    gripApproach * (1 - easeStep(u, 0, 0.5) + easeStep(u, 7.5, 8));
  s.openingDegrees = door;
  s.transferLatch = latch;
  inspectOven(s);
  const { tray, lever } = s.pitArm;
  const point = lever.localToWorld(new THREE.Vector3(leverEnd, 0, 0));
  tray.parent.worldToLocal(point);
  const yaw = turn - Math.PI / 2 + THREE.MathUtils.degToRad(door);
  const x = point.x + (tabDistance - retreat) * Math.sin(yaw);
  const z = point.z + (tabDistance - retreat) * Math.cos(yaw);
  const rail = x - forkOffset * Math.sin(yaw) + 0.48;
  let label = closing ? "Close oven" : "Open oven";
  if (t < 1) label = "Grip latch";
  else if (t < 2) label = "Turn latch";
  else if (t >= 6) label = "Release latch";
  return {
    x,
    y: point.y - tabHeight,
    z,
    yaw,
    rail,
    door,
    latch,
    grip,
    label,
    slide: 0,
    drop: 0,
  };
}

function pitMotion(s, t) {
  const { Prep, Oven, Rack } = s.pitArm.carriage.userData.targets;
  if (t <= 8) return pitDoor(s, t, false);
  if (t >= 34 && t <= pitBakeStart) return pitDoor(s, t - 34, true);
  if (t < pitBakeEnd && t > pitBakeStart) {
    const pose = pitDoor(s, 0, false);
    pose.label = "Bake · time compressed";
    return pose;
  }
  if (t >= pitBakeEnd && t <= 53) return pitDoor(s, t - pitBakeEnd, false);
  if (t >= 72) return pitDoor(s, t - 72, true);
  const handle = pitDoor(s, 8, false);
  const aboveHandle = { ...handle, y: 1.58, label: "Clear latch" };
  const clearDoor = pitPoint([-1.57, 1.63, -1.28], 0.56, "Clear handle");
  // Keep the elbow on the prep side of the moving door throughout insertion.
  const ovenOffset = s.pitArm.carriage.userData.ovenOffset;
  const overOven = pitPoint([Oven[0], 1.63, -1.28], ovenOffset, "Clear door");
  const approach = pitPoint(
    [Oven[0], Oven[1], -1.28],
    ovenOffset,
    "Approach oven",
  );
  const waypoints = [
    [8, handle],
    [9.4, clearDoor],
    [12, pitPoint([Prep[0], 1.31, -1.29], 0.28, "Move to prep")],
    [13.5, pitPoint([Prep[0], Prep[1], -1.42], 0.28, "Lower gripper")],
    [16.5, pitPoint(Prep, 0.25, "Align with tab")],
    [17.0, pitPoint(Prep, 0.25, "Grip six pies", 1)],
    [18.0, pitPoint([Prep[0], 1.15, Prep[2]], 0.25, "Lift tray", 1)],
    [23, pitPoint([Prep[0], 1.2, -1.28], 0.28, "Clear bench", 1)],
    [25, pitPoint([-1.28, 1.63, -1.28], 0.56, "Lift over door", 1)],
    [26.5, pitPoint([Oven[0], 1.63, -1.28], ovenOffset, "Cross door", 1)],
    [
      27.8,
      pitPoint(
        [Oven[0], Oven[1] + 0.014, -1.28],
        ovenOffset,
        "Align shelf 3",
        1,
      ),
    ],
    [
      29,
      pitPoint(
        [Oven[0], Oven[1] + 0.014, Oven[2]],
        ovenOffset,
        "Insert tray",
        1,
      ),
    ],
    [29.4, pitPoint(Oven, ovenOffset, "Set down", 1)],
    [29.8, pitPoint(Oven, ovenOffset, "Release tray")],
    [31.2, approach],
    [32.2, overOven],
    [33.32, aboveHandle],
    [34, handle],
    [53, handle],
    [53.6, aboveHandle],
    [54.7, overOven],
    [55.5, approach],
    [57, pitPoint(Oven, ovenOffset, "Approach baked pies")],
    [57.5, pitPoint(Oven, ovenOffset, "Grip tray", 1)],
    [
      58,
      pitPoint([Oven[0], Oven[1] + 0.014, Oven[2]], ovenOffset, "Lift tray", 1),
    ],
    [
      59.5,
      pitPoint(
        [Oven[0], Oven[1] + 0.014, -1.28],
        ovenOffset,
        "Withdraw tray",
        1,
      ),
    ],
    [61, pitPoint([Oven[0], 1.63, -1.28], ovenOffset, "Lift over door", 1)],
    [63, pitPoint([Rack[0], 1.63, -1.28], 0.56, "Move to rack", 1)],
    [64.5, pitPoint([Rack[0], Rack[1] + 0.012, -1.28], 0.43, "Align rack", 1)],
    [
      66,
      pitPoint([Rack[0], Rack[1] + 0.012, Rack[2]], 0.32, "Insert on rack", 1),
    ],
    [66.5, pitPoint(Rack, 0.32, "Set down", 1)],
    [67, pitPoint(Rack, 0.32, "Release tray")],
    [68.5, pitPoint([Rack[0], Rack[1], -1.28], 0.43, "Withdraw gripper")],
    [70, clearDoor],
    [72, handle],
  ];
  const index = waypoints.findIndex(([end]) => end >= t);
  const [from, a] = waypoints[index - 1],
    [to, b] = waypoints[index];
  return blendWrist(a, b, easeStep(t, from, to), b.label);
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
    const pose = pitMotion(s, t);
    const angles = solveTransfer(pose, beam.position.y, beam.position.z);
    if (!angles.every(Number.isFinite))
      throw Error("Pit target outside reach at " + t);
    carriage.parent.position.x = pose.rail - beam.position.x;
    for (const [i, angle] of angles.entries())
      carriage
        .getObjectByName("fairino-fr10__j" + (i + 1))
        .rotation.set(0, angle, 0);
    const opening = setJawGap(tool.fingers, pose.grip);
    s.openingDegrees = pose.door;
    s.transferLatch = pose.latch;
    const { Prep, Oven, Rack } = carriage.userData.targets;
    if (t < 17.0) tray.position.set(...Prep);
    else if (t >= 29.4 && t < 57.5) tray.position.set(...Oven);
    else if (t >= 66.5) tray.position.set(...Rack);
    else tray.position.set(pose.x, pose.y, pose.z);
    tray.userData.pastry.color.lerpColors(
      this.raw,
      this.baked,
      easeStep(t, pitBakeStart, pitBakeEnd),
    );
    const action = t === pitEnd ? "Cooling · door closed" : pose.label;
    this.report(Math.floor(t) + " s · " + action + " · " + opening + " mm", t);
  }
}

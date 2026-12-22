export function buildBanquette(pose, brass, frame) {
  if (contour.diagonal) return diagonalSeating(pose, brass, frame);
  if (contour.across)
    pose = { id: pose.id, x: -1.94, z: 1.62, rotY: Math.PI / 2 };
  const leftLength = contour.across ? 1.44 : contour.benchLength;
  const leftSeats = seatRun(
    pose,
    brass,
    frame,
    leftLength,
    leftLength / 2,
    [-leftLength / 4, leftLength / 4],
    0,
  );
  leftSeats.name = "section-8";
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  group.position.copy(leftSeats.position);
  group.rotation.copy(leftSeats.rotation);
  if (contour.across)
    group.userData.fitPose = {
      position: group.position.clone(),
      yaw: group.rotation.y,
    };
  group.updateMatrixWorld();
  addDiningChairs(leftSeats, "Left", brass);
  group.attach(leftSeats);
  for (const count of contour.across ? [3] : [2, 3]) {
    const pitch = contour.windowLength / count;
    const positions =
      count === 2 ? [-pitch / 2, pitch / 2] : [-pitch, 0, pitch];
    const right = seatRun(
      { ...contour.windowBench, id: pose.id },
      brass,
      frame,
      contour.windowLength,
      pitch,
      positions,
      contour.endSlope,
    );
    right.name = "section-7-" + count;
    right.visible = count === 3;
    addDiningChairs(right, "Window", brass);
    group.attach(right);
  }
  return group;
}

function addDiningChairs(run, side, brass) {
  const upholstery = finish(0x193652, 0, 0.68);
  const piping = finish(0x10273f);
  const tables = run.children.filter(
    (child) => child.name === "banquette-table",
  );
  for (const [index, table] of tables.entries()) {
    const oak = table.material;
    const chair = new THREE.Group();
    chair.name = "movable-chair";
    chair.userData.side = side;
    chair.userData.index = side === "Left" ? tables.length - index : index + 1;
    chair.userData.edge =
      table.position.z + table.geometry.parameters.depth / 2;
    chair.position.set(table.position.x, 0, chair.userData.edge + 0.35);
    if (
      contour.across &&
      new URL(location.href).searchParams.get("chairs") === "out"
    )
      chair.position.z += 0.2;
    run.add(chair);
    for (const sign of [-1, 1]) {
      for (const end of [-1, 1]) {
        const leg = block(
          chair,
          oak,
          0.027,
          0.404,
          0.027,
          sign * 0.168,
          0.207,
          end * 0.165,
          0.007,
        );
        leg.rotation.z = sign * 0.08;
        leg.rotation.x = -end * 0.09;
        block(
          chair,
          brass,
          0.029,
          0.028,
          0.029,
          sign * 0.183,
          0.023,
          end * 0.182,
          0.006,
        );
      }
      block(
        chair,
        oak,
        0.024,
        0.32,
        0.025,
        sign * 0.169,
        0.582,
        0.189,
        0.004,
      ).rotation.x = 0.11;
    }
    block(chair, oak, 0.42, 0.044, 0.405, 0, 0.408, -0.008, 0.021);
    block(chair, piping, 0.432, 0.032, 0.421, 0, 0.433, -0.01, 0.016);
    block(chair, upholstery, 0.44, 0.066, 0.43, 0, 0.464, -0.011, 0.032);
    for (const [depth, height, mat] of [
      [0.225, 0.202, oak],
      [0.199, 0.183, upholstery],
    ]) {
      const back = block(
        chair,
        mat,
        0.444,
        height,
        0.035,
        0,
        0.716,
        depth,
        0.016,
      );
      const pos = back.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, pos.getZ(i) - 1.16 * x * x + 0.074 * pos.getY(i));
      }
      back.geometry.computeVertexNormals();
    }
  }
}

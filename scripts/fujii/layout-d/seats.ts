export function buildBanquette(pose, brass, frame, wetEdge) {
  if (contour.layoutA) return pitSeating(pose, brass, frame, wetEdge);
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

function addDiningChairs(run, side, brass, chairCount = Infinity) {
  const upholstery = finish(0x193652, 0, 0.68);
  const piping = finish(0x10273f);
  const tables = run.children.filter(
    (child) => child.name === "banquette-table",
  );
  for (const [index, table] of tables.slice(0, chairCount).entries()) {
    const oak = table.material;
    const chair = new THREE.Group();
    chair.name = "movable-chair";
    chair.userData.side = side;
    chair.userData.index = side === "Left" ? tables.length - index : index + 1;
    chair.userData.edge =
      table.position.z + table.geometry.parameters.depth / 2;
    chair.position.set(table.position.x, 0, chair.userData.edge + 0.35);
    if (contour.layoutA) chair.position.z -= 0.18;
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

// Scribe each bench end to the adjoining wall or shared seam.
function fitRearSeam(run, end, seamYaw, x, z) {
  const normal = new THREE.Vector3(Math.cos(seamYaw), 0, -Math.sin(seamYaw));
  const corner = new THREE.Vector3(x, 0, z);
  const alignment = Math.cos(run.rotation.y - seamYaw);
  const point = new THREE.Vector3();
  run.updateMatrix();
  for (const part of run.children) {
    if (!(part.geometry instanceof RoundedBoxGeometry)) continue;
    part.updateMatrix();
    const vertices = part.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(part.matrix);
      if (end * point.x < 0.41) continue;
      const distance = point.applyMatrix4(run.matrix).sub(corner).dot(normal);
      vertices.setX(i, vertices.getX(i) + (end * 0.001 - distance) / alignment);
    }
    part.geometry.computeVertexNormals();
  }
}

// Positions follow the five numbered tables on the site sketch.
function pitSeating(pose, brass, frame, wetEdge) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  const glaze = navyWallTile();
  const screenStart = wetEdge + 0.7;
  const rearYaw = Math.atan2(0.08, 1.08 - screenStart);
  const cornerYaw = -Math.atan2(0.46, 1.36);
  const windowYaw = contour.windowBench.rotY;
  const rear = seatRun(
    { id: pose.id, x: 0.439, z: -1.005, rotY: rearYaw },
    brass,
    frame,
    1.01,
    1.01,
    [0],
    0,
  );
  const corner = seatRun(
    { id: pose.id, x: 1.574, z: -0.855, rotY: cornerYaw },
    brass,
    frame,
    1.01,
    1.01,
    [0],
    0,
  );
  const pitch = contour.windowLength / 3;
  const windowRun = seatRun(
    { id: pose.id, x: 1.195, z: 1.883, rotY: windowYaw },
    brass,
    frame,
    contour.windowLength,
    pitch,
    [-pitch, 0, pitch],
    contour.endSlope,
  );
  group.add(rear, corner, windowRun);
  addDiningChairs(rear, "Rear", brass);
  addDiningChairs(corner, "Rear", brass);
  addDiningChairs(windowRun, "Window", brass, contour.stations ? 3 : 2);
  for (const run of [rear, corner, windowRun]) {
    const width = run === windowRun ? contour.windowLength : 1.01;
    wallTileCoordinates(block(run, glaze, width, 0.31, 0.016, 0, 0.23, 0.002));
  }
  const seamYaw = (rearYaw + cornerYaw) / 2;
  fitRearSeam(rear, -1, 0, screenStart, 0);
  fitRearSeam(rear, 1, seamYaw, 1.08, -1.59);
  fitRearSeam(corner, -1, seamYaw, 1.08, -1.59);
  fitRearSeam(corner, 1, windowYaw + Math.PI / 2, 2.42, -1.13);
  const height = contour.stations
    ? contour.panelTop
    : 0.85 + (2 * contour.panelHeight) / 5;
  const plaster = finish(0xfffcf5);
  const length = Math.hypot(1.08 - screenStart, 0.08);
  const partition = new THREE.Group();
  group.add(partition);
  partition.position.set((screenStart + 1.08) / 2, 0, -1.55);
  partition.rotation.y = rearYaw;
  wallTileCoordinates(
    block(partition, glaze, length, height, 0.065, 0, height / 2, 0),
  );
  block(
    partition,
    plaster,
    length,
    cafeCeiling - height,
    0.065,
    0,
    (height + cafeCeiling) / 2,
    0,
  );
  for (const run of [corner, windowRun]) {
    const width = run === corner ? 1.41 : contour.windowLength;
    wallTileCoordinates(
      block(run, glaze, width, height, 0.035, 0, height / 2, -0.503),
    );
  }
  wallTileCoordinates(
    block(
      windowRun,
      glaze,
      0.04,
      height,
      0.49,
      -contour.windowLength / 2,
      height / 2,
      -0.248,
    ),
  );
  // The end tile touches the sink at z = -1.43 and overlaps the angled partition.
  wallTileCoordinates(
    block(
      group,
      glaze,
      0.7,
      height,
      0.08,
      screenStart - 0.35,
      height / 2,
      -1.47,
    ),
  );
  if (contour.stations) {
    // Return the partition to the glass jamb. Keep the short side open above the sink.
    const jamb = block(
      group,
      plaster,
      0.067,
      cafeCeiling - height,
      0.1,
      screenStart - 0.032,
      (height + cafeCeiling) / 2,
      -1.478,
    );
    jamb.name = "Sink corner return";
  }
  return group;
}

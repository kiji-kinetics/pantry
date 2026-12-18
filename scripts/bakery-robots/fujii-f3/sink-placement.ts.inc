// The sink must follow both sloping walls at the service entrance.
function planRect(x, z, w, d, yaw) {
  return { x, z, w, d, c: Math.cos(yaw), s: Math.sin(yaw) };
}
function applianceRect(plan, pose) {
  const { halfWidth, halfDepth } = applianceFootprint(plan, pose.id);
  return planRect(pose.x, pose.z, halfWidth, halfDepth, pose.rotY);
}
function radiusOn(rect, x, z) {
  return (
    rect.w * Math.abs(rect.c * x - rect.s * z) +
    rect.d * Math.abs(rect.s * x + rect.c * z)
  );
}
function separateSink(sink, other) {
  let depth = Infinity,
    dx = 0,
    dz = 0;
  for (const [x, z] of [
    [sink.c, -sink.s],
    [sink.s, sink.c],
    [other.c, -other.s],
    [other.s, other.c],
  ]) {
    const projection = (sink.x - other.x) * x + (sink.z - other.z) * z;
    const overlap =
      radiusOn(sink, x, z) +
      radiusOn(other, x, z) +
      0.02 -
      Math.abs(projection);
    if (overlap < 0.00001) return false;
    if (overlap < depth) {
      depth = overlap;
      const sign = projection < 0 ? -1 : 1;
      dx = x * sign * depth;
      dz = z * sign * depth;
    }
  }
  sink.x += dx;
  sink.z += dz;
  return true;
}
function sinkObstacles(plan, id, peers) {
  const obstacles = [];
  for (const wall of BAKERY_FLOOR_PLANS[plan].walls) {
    const x = wall.x1 - wall.x0,
      z = wall.z1 - wall.z0;
    obstacles.push(
      planRect(
        wall.x0 + x / 2,
        wall.z0 + z / 2,
        Math.hypot(x, z) / 2,
        wall.thickness / 2,
        -Math.atan2(z, x),
      ),
    );
  }
  for (const b of getRoomStaticObstacles(plan, false)) {
    obstacles.push(
      planRect(
        (b.x0 + b.x1) / 2,
        (b.z0 + b.z1) / 2,
        (b.x1 - b.x0) / 2,
        (b.z1 - b.z0) / 2,
        0,
      ),
    );
  }
  for (const peer of peers) {
    if (peer !== id)
      obstacles.push(
        applianceRect(plan, floorPlanWorkspace.getPose(plan, peer)),
      );
  }
  return obstacles;
}
function placeSink(plan, id, x, z, rotY, peers, gestureId) {
  const current = floorPlanWorkspace.getPose(plan, id);
  const obstacles = sinkObstacles(plan, id, peers);
  const steps = Math.max(
    1,
    Math.ceil(Math.hypot(x - current.x, z - current.z) / 0.025),
    Math.ceil(Math.abs(rotY - current.rotY) / 0.05),
  );
  let pose = current,
    contactedBoundary = false;
  for (let i = 1; i <= steps; i++) {
    const angle = current.rotY + ((rotY - current.rotY) * i) / steps;
    const rect = applianceRect(plan, {
      id,
      x: pose.x + (x - current.x) / steps,
      z: pose.z + (z - current.z) / steps,
      rotY: angle,
    });
    let settled = false;
    for (let pass = 0; pass < 16; pass++) {
      let changed = false;
      for (const obstacle of obstacles)
        if (separateSink(rect, obstacle)) changed = true;
      if (!changed) {
        settled = true;
        break;
      }
      contactedBoundary = true;
    }
    if (!settled || Math.hypot(rect.x - pose.x, rect.z - pose.z) > 0.12) break;
    pose = { id, x: rect.x, z: rect.z, rotY: angle };
  }
  if (pose === current)
    return { kind: "blocked", pose: current, reason: "no-clearance" };
  const result = { kind: "placed", pose, contactedBoundary };
  commitApplianceMove(plan, result, { gestureId });
  return result;
}

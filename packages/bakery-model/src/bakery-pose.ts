/**
 * Poses of the Z-up cell frame: a position and a unit quaternion
 * (w, x, y, z), as MuJoCo and the physics recordings hold them.
 */
export type Pose7 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
type Quat = readonly [number, number, number, number];
type Vec3 = readonly [number, number, number];

function quatMultiply(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

function rotate(q: Quat, v: Vec3): Vec3 {
  const turned = quatMultiply(quatMultiply(q, [0, v[0], v[1], v[2]]), [
    q[0],
    -q[1],
    -q[2],
    -q[3],
  ]);
  return [turned[1], turned[2], turned[3]];
}

function quatOf(pose: Pose7): Quat {
  return [pose[3], pose[4], pose[5], pose[6]];
}

/** The rotation by `radians` about the vertical axis. */
export function yawQuat(radians: number): Quat {
  return [Math.cos(radians / 2), 0, 0, Math.sin(radians / 2)];
}

/**
 * The pose `inner` of the frame `outer`, in the frame that holds `outer`.
 * A quaternion and its negative are one rotation: the result has w ≥ 0.
 */
export function composePose(outer: Pose7, inner: Pose7): Pose7 {
  const q = quatOf(outer);
  const moved = rotate(q, [inner[0], inner[1], inner[2]]);
  const product = quatMultiply(q, quatOf(inner));
  const sign = product[0] < 0 ? -1 : 1;
  const turned: Quat = [
    sign * product[0],
    sign * product[1],
    sign * product[2],
    sign * product[3],
  ];
  return [
    outer[0] + moved[0],
    outer[1] + moved[1],
    outer[2] + moved[2],
    turned[0],
    turned[1],
    turned[2],
    turned[3],
  ];
}

/** The pose `inner` in the frame `outer`; both are in one frame. */
export function relativePose(outer: Pose7, inner: Pose7): Pose7 {
  const inverse: Quat = [outer[3], -outer[4], -outer[5], -outer[6]];
  const moved = rotate(inverse, [
    inner[0] - outer[0],
    inner[1] - outer[1],
    inner[2] - outer[2],
  ]);
  const turned = quatMultiply(inverse, quatOf(inner));
  return [
    moved[0],
    moved[1],
    moved[2],
    turned[0],
    turned[1],
    turned[2],
    turned[3],
  ];
}

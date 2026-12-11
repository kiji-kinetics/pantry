/**
 * Kinematics of the FAIRINO FR10 arm, in Z-up station coordinates.
 *
 * All forward kinematics use the normalized quaternion product and expanded
 * rotation matching MuJoCo 3.13.0 / `assets/bakery-mujoco/fairino-fr10/robot.xml`
 * to under 1 nm, paired with closed-form 6-DOF inverse kinematics (`fr10WristIk`
 * for horizontal yaw-controlled poses and `fr10PoseIk` for full 6-DOF poses).
 */

export type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];
export type JointVector = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];
export type Pose7 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export type Fr10Link = Readonly<{ pos: Vec3; quat: Quat }>;

/** The FR10 link chain from `assets/bakery-mujoco/fairino-fr10/robot.xml`, on a base. */
export function fr10Links(base: Vec3): readonly Fr10Link[] {
  return [
    { pos: base, quat: [1, 0, 0, 0] },
    { pos: [0, 0, 0.18], quat: [0.7071055, 0.70710806, 0, 0] },
    { pos: [-0.7, 0, 0], quat: [1, 0, 0, 0] },
    { pos: [-0.586, 0, 0], quat: [1, 0, 0, 0] },
    { pos: [0, 0, 0.159], quat: [0.7071055, 0.70710806, 0, 0] },
    { pos: [0, 0, 0.114], quat: [0.7071055, -0.70710806, 0, 0] },
  ];
}

/** Normalized quaternion product matching MuJoCo. */
function quatMultiplyNormalized(a: Quat, b: Quat): Quat {
  const [w1, x1, y1, z1] = a;
  const [w2, x2, y2, z2] = b;
  const w = w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2;
  const x = w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2;
  const y = w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2;
  const z = w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2;
  const norm = Math.hypot(w, x, y, z) || 1;
  return [w / norm, x / norm, y / norm, z / norm];
}

/** The expanded rotation of the espresso arm. */
function quatRotateExpanded(q: Quat, v: Vec3): Vec3 {
  const [w, x, y, z] = q;
  const [vx, vy, vz] = v;
  const uvx = y * vz - z * vy;
  const uvy = z * vx - x * vz;
  const uvz = x * vy - y * vx;
  const uuvx = y * uvz - z * uvy;
  const uuvy = z * uvx - x * uvz;
  const uuvz = x * uvy - y * uvx;
  return [
    vx + 2 * (w * uvx + uuvx),
    vy + 2 * (w * uvy + uuvy),
    vz + 2 * (w * uvz + uuvz),
  ];
}

const PARALLEL_GRIPPER_MOUNT: Fr10Link = {
  pos: [0, 0, 0.106],
  quat: [0, 0.7071067811865476, 0, 0.7071067811865476],
};

/**
 * Exact analytical forward kinematics to the parallel gripper and its tool
 * point, matching MuJoCo 3.13.0 (`< 1 nm` error).
 */
export function fr10ToolKinematics(
  links: readonly Fr10Link[],
): (
  joints: JointVector,
) => Readonly<{ joints: JointVector; gripper: Pose7; tool: Vec3 }> {
  return (joints) => {
    let p: Vec3 = [0, 0, 0];
    let q: Quat = [1, 0, 0, 0];
    for (let i = 0; i < 6; i++) {
      const link = links[i]!;
      const angle = joints[i]!;
      const dp = quatRotateExpanded(q, link.pos);
      p = [p[0] + dp[0], p[1] + dp[1], p[2] + dp[2]];
      q = quatMultiplyNormalized(q, link.quat);
      const half = angle * 0.5;
      q = quatMultiplyNormalized(q, [Math.cos(half), 0, 0, Math.sin(half)]);
    }
    const dg = quatRotateExpanded(q, PARALLEL_GRIPPER_MOUNT.pos);
    const gPos: Vec3 = [p[0] + dg[0], p[1] + dg[1], p[2] + dg[2]];
    const gQuat = quatMultiplyNormalized(q, PARALLEL_GRIPPER_MOUNT.quat);
    const dt = quatRotateExpanded(gQuat, [0.13, 0, 0]);
    const tool: Vec3 = [gPos[0] + dt[0], gPos[1] + dt[1], gPos[2] + dt[2]];
    return {
      joints,
      gripper: [
        gPos[0],
        gPos[1],
        gPos[2],
        gQuat[0],
        gQuat[1],
        gQuat[2],
        gQuat[3],
      ],
      tool,
    };
  };
}

/**
 * Closed-form 6-DOF inverse kinematics of the espresso arm: the parallel
 * gripper stays horizontal and points at horizontal yaw `psi` (radians).
 */
export function fr10WristIk(
  base: Vec3,
): (targetTool: Vec3, psi?: number) => JointVector {
  return (targetTool, psi = Math.PI * 0.44) => {
    const a2 = 0.7;
    const a3 = 0.586;
    const d4 = 0.159;
    const p5x = targetTool[0] - 0.236 * Math.cos(psi);
    const p5y = targetTool[1] - 0.236 * Math.sin(psi);
    const p5z = targetTool[2] + 0.114;

    const dx = p5x - base[0];
    const dy = p5y - base[1];
    const dz = p5z - base[2];

    const u = Math.sqrt(Math.max(0.04, dx * dx + dy * dy - d4 * d4));
    const j1 = Math.atan2(dy, dx) + Math.atan2(d4, u);

    const z = dz - 0.18;
    // THREE.MathUtils.clamp, as the scene called it.
    const cosJ3 = Math.max(
      -0.999,
      Math.min(0.999, (u * u + z * z - a2 * a2 - a3 * a3) / (2 * a2 * a3)),
    );
    const j3 = -Math.acos(cosJ3);
    let j2 =
      Math.atan2(-z, -u) -
      Math.atan2(a3 * Math.sin(j3), a2 + a3 * Math.cos(j3));
    if (j2 > 0) j2 -= Math.PI * 2;
    const j4 = -Math.PI * 2 - j2 - j3;
    const j5 = j1 - psi - Math.PI / 2;
    const j6 = Math.PI / 2;
    return [j1, j2, j3, j4, j5, j6];
  };
}

function wrapJointRange(angle: number, min: number, max: number): number {
  let out = angle;
  while (out > max) out -= Math.PI * 2;
  while (out < min) out += Math.PI * 2;
  return out;
}

/**
 * Closed-form 6-DOF inverse kinematics for FAIRINO FR10 matching `robot.xml`
 * and `PARALLEL_GRIPPER_MOUNT` for any 3D TCP pose `(targetTool, yaw, pitch, roll)`.
 * `tipOffsetM` is the pad center offset along gripper `+X` (0.082 m for the padded gripper).
 */
export function fr10PoseIk(
  base: Vec3,
  tipOffsetM = 0.082,
): (
  targetTool: Vec3,
  yaw?: number,
  pitch?: number,
  roll?: number,
) => JointVector {
  return (targetTool, yaw = -Math.PI / 2, pitch = 0, roll = 0) => {
    const d1 = 0.18;
    const a2 = 0.7;
    const a3 = 0.586;
    const d4 = 0.159;
    const d5 = 0.114;
    const d6 = 0.106;

    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);

    // Gripper orientation columns: R_grip = Rz(yaw) * Ry(pitch) * Rx(roll)
    // With PARALLEL_GRIPPER_MOUNT (x->z6, y->-y6, z->x6):
    const z6x = cy * cp;
    const z6y = sy * cp;
    const z6z = -sp;

    const y6x = -(cy * sp * sr - sy * cr);
    const y6y = -(sy * sp * sr + cy * cr);
    const y6z = -(cp * sr);

    const x6x = cy * sp * cr + sy * sr;
    const x6y = sy * sp * cr - cy * sr;
    const x6z = cp * cr;

    const toolLen = d6 + tipOffsetM;
    const p6x = targetTool[0] - toolLen * z6x;
    const p6y = targetTool[1] - toolLen * z6y;
    const p6z = targetTool[2] - toolLen * z6z;

    const dx = p6x - base[0];
    const dy = p6y - base[1];
    const r = Math.hypot(dx, dy);
    const ratio = Math.max(-0.999, Math.min(0.999, d4 / Math.max(r, 1e-6)));
    const j1Raw = Math.atan2(dy, dx) + Math.asin(ratio);
    const j1 = Math.atan2(Math.sin(j1Raw), Math.cos(j1Raw));

    const s1 = Math.sin(j1);
    const c1 = Math.cos(j1);
    const z4x = s1;
    const z4y = -c1;

    const cosJ5 = Math.max(-1, Math.min(1, z6x * z4x + z6y * z4y));
    const j5 = -Math.acos(cosJ5);
    const s5 = Math.sin(j5);
    const j6 =
      Math.abs(s5) > 1e-6
        ? Math.atan2(
            -(z4x * y6x + z4y * y6y) / s5,
            (z4x * x6x + z4y * x6y) / s5,
          )
        : 0;

    const s6 = Math.sin(j6);
    const c6 = Math.cos(j6);
    const z5x = -s6 * x6x - c6 * y6x;
    const z5y = -s6 * x6y - c6 * y6y;
    const z5z = -s6 * x6z - c6 * y6z;

    const p4x = p6x - d5 * z5x - d4 * z4x;
    const p4y = p6y - d5 * z5y - d4 * z4y;
    const p4z = p6z - d5 * z5z;

    const vx = p4x - base[0];
    const vy = p4y - base[1];
    const vz = p4z - (base[2] + d1);
    const tx = -(vx * c1 + vy * s1);
    const ty = -vz;

    const cosJ3 = Math.max(
      -0.9995,
      Math.min(0.9995, (tx * tx + ty * ty - a2 * a2 - a3 * a3) / (2 * a2 * a3)),
    );
    const acosJ3 = Math.acos(cosJ3);

    // Choose the elbow-up branch (higher Z at the elbow joint) within joint limits.
    let j2 = 0;
    let j3 = -acosJ3;
    let bestElbowZ = -Infinity;
    for (const sgn of [1, -1] as const) {
      const candJ3 = sgn * acosJ3;
      const candJ2 = wrapJointRange(
        Math.atan2(ty, tx) -
          Math.atan2(a3 * Math.sin(candJ3), a2 + a3 * Math.cos(candJ3)),
        -4.6251,
        1.4835,
      );
      const elbowZ = base[2] + d1 - a2 * Math.sin(candJ2);
      if (elbowZ > bestElbowZ) {
        bestElbowZ = elbowZ;
        j2 = candJ2;
        j3 = candJ3;
      }
    }

    const z5PlaneX = z5x * c1 + z5y * s1;
    const j234 = Math.atan2(z5PlaneX, -z5z);
    const j4 = wrapJointRange(j234 - j2 - j3, -4.6251, 1.4835);
    return [j1, j2, j3, j4, j5, j6];
  };
}

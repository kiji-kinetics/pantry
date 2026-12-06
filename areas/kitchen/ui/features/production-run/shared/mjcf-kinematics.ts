/**
 * Reusable zero-allocation forward kinematics evaluator for MuJoCo XML body
 * trees exported to Three.js GLB scenes.
 *
 * Reads a generated `MjcfKinematicsModel` (body offsets, parent-frame WXYZ
 * quaternions, and hinge/slide/free joints extracted directly from `native.xml`)
 * so 3D workcell scenes contain no hand-typed geometry constants.
 */

export type MjcfVec3 = readonly [number, number, number];
type MjcfQuatWxyz = readonly [number, number, number, number];
export type MjcfPose7 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

type MjcfJoint =
  | Readonly<{ kind: "hinge" | "slide"; channel: string; axis: MjcfVec3 }>
  | Readonly<{ kind: "free"; channel: string }>;

export type MjcfKinematicsBody = Readonly<{
  node: string;
  parent: string | null;
  pos: MjcfVec3;
  quat: MjcfQuatWxyz;
  joint?: MjcfJoint;
}>;

/** Structural target matching `THREE.Object3D` without importing Three.js. */
export type TransformNode = Readonly<{
  position: { set(x: number, y: number, z: number): unknown };
  quaternion: { set(x: number, y: number, z: number, w: number): unknown };
}>;

export type MjcfJointState = Readonly<{
  scalars: Readonly<Record<string, number>>;
  poses?: Readonly<Record<string, MjcfPose7>>;
}>;

/**
 * Pre-allocated topological FK evaluator. Calling `evaluate` allocates zero
 * heap objects and writes world poses directly into any bound Three.js nodes.
 */
export class MjcfKinematicsRig {
  private readonly bodies: readonly MjcfKinematicsBody[];
  private readonly parentIndex: Int32Array;
  private readonly worldPos: Float64Array;
  /** Stored in WXYZ order for MuJoCo parity. */
  private readonly worldQuat: Float64Array;

  constructor(bodies: readonly MjcfKinematicsBody[]) {
    this.bodies = bodies;
    const count = bodies.length;
    this.parentIndex = new Int32Array(count);
    this.worldPos = new Float64Array(count * 3);
    this.worldQuat = new Float64Array(count * 4);
    const indexByNode = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const body = bodies[i]!;
      indexByNode.set(body.node, i);
      if (body.parent === null) {
        this.parentIndex[i] = -1;
      } else {
        const parent = indexByNode.get(body.parent);
        if (parent === undefined)
          throw new Error(
            `Body "${body.node}" references unknown or non-topological parent "${body.parent}".`,
          );
        this.parentIndex[i] = parent;
      }
    }
  }

  /** Evaluates all body world poses for the given joint channels. */
  evaluate(state: MjcfJointState): void {
    const wp = this.worldPos;
    const wq = this.worldQuat;
    for (let i = 0; i < this.bodies.length; i++) {
      const body = this.bodies[i]!;
      const p3 = i * 3;
      const q4 = i * 4;

      if (body.joint?.kind === "free") {
        const pose = state.poses?.[body.joint.channel];
        if (pose !== undefined) {
          wp[p3] = pose[0];
          wp[p3 + 1] = pose[1];
          wp[p3 + 2] = pose[2];
          const norm = Math.hypot(pose[3], pose[4], pose[5], pose[6]) || 1;
          wq[q4] = pose[3] / norm;
          wq[q4 + 1] = pose[4] / norm;
          wq[q4 + 2] = pose[5] / norm;
          wq[q4 + 3] = pose[6] / norm;
          continue;
        }
      }

      const parent = this.parentIndex[i]!;
      let px = 0;
      let py = 0;
      let pz = 0;
      let pw = 1;
      let pqx = 0;
      let pqy = 0;
      let pqz = 0;
      if (parent >= 0) {
        const pp3 = parent * 3;
        const pq4 = parent * 4;
        px = wp[pp3]!;
        py = wp[pp3 + 1]!;
        pz = wp[pp3 + 2]!;
        pw = wq[pq4]!;
        pqx = wq[pq4 + 1]!;
        pqy = wq[pq4 + 2]!;
        pqz = wq[pq4 + 3]!;
      }

      // Rotate local body offset by parent world quaternion.
      const lx = body.pos[0];
      const ly = body.pos[1];
      const lz = body.pos[2];
      const tx = 2 * (pqy * lz - pqz * ly);
      const ty = 2 * (pqz * lx - pqx * lz);
      const tz = 2 * (pqx * ly - pqy * lx);
      let ox = px + lx + pw * tx + (pqy * tz - pqz * ty);
      let oy = py + ly + pw * ty + (pqz * tx - pqx * tz);
      let oz = pz + lz + pw * tz + (pqx * ty - pqy * tx);

      // Compose parent world quaternion with local body quaternion (WXYZ).
      const bw = body.quat[0];
      const bx = body.quat[1];
      const by = body.quat[2];
      const bz = body.quat[3];
      let ow = pw * bw - pqx * bx - pqy * by - pqz * bz;
      let oqx = pw * bx + pqx * bw + pqy * bz - pqz * by;
      let oqy = pw * by - pqx * bz + pqy * bw + pqz * bx;
      let oqz = pw * bz + pqx * by - pqy * bx + pqz * bw;

      const joint = body.joint;
      if (joint !== undefined && joint.kind !== "free") {
        const value = state.scalars[joint.channel] ?? 0;
        if (value !== 0) {
          const ax = joint.axis[0];
          const ay = joint.axis[1];
          const az = joint.axis[2];
          if (joint.kind === "hinge") {
            const half = value * 0.5;
            const s = Math.sin(half);
            const c = Math.cos(half);
            const jx = ax * s;
            const jy = ay * s;
            const jz = az * s;
            const nw = ow * c - oqx * jx - oqy * jy - oqz * jz;
            const nx = ow * jx + oqx * c + oqy * jz - oqz * jy;
            const ny = ow * jy - oqx * jz + oqy * c + oqz * jx;
            const nz = ow * jz + oqx * jy - oqy * jx + oqz * c;
            ow = nw;
            oqx = nx;
            oqy = ny;
            oqz = nz;
          } else {
            const sx = ax * value;
            const sy = ay * value;
            const sz = az * value;
            const stx = 2 * (oqy * sz - oqz * sy);
            const sty = 2 * (oqz * sx - oqx * sz);
            const stz = 2 * (oqx * sy - oqy * sx);
            ox += sx + ow * stx + (oqy * stz - oqz * sty);
            oy += sy + ow * sty + (oqz * stx - oqx * stz);
            oz += sz + ow * stz + (oqx * sty - oqy * stx);
          }
        }
      }

      wp[p3] = ox;
      wp[p3 + 1] = oy;
      wp[p3 + 2] = oz;
      wq[q4] = ow;
      wq[q4 + 1] = oqx;
      wq[q4 + 2] = oqy;
      wq[q4 + 3] = oqz;
    }
  }

  /** Applies the last evaluated poses to matching Three.js scene nodes. */
  applyTo(nodes: ReadonlyMap<string, TransformNode>): void {
    const wp = this.worldPos;
    const wq = this.worldQuat;
    for (let i = 0; i < this.bodies.length; i++) {
      const node = nodes.get(this.bodies[i]!.node);
      if (node === undefined) continue;
      const p3 = i * 3;
      const q4 = i * 4;
      node.position.set(wp[p3]!, wp[p3 + 1]!, wp[p3 + 2]!);
      // Three.js quaternion argument order is (x, y, z, w).
      node.quaternion.set(wq[q4 + 1]!, wq[q4 + 2]!, wq[q4 + 3]!, wq[q4]!);
    }
  }

  /** Reads the world pose `[x, y, z, qw, qx, qy, qz]` of one named body. */
  worldPose(nodeName: string): MjcfPose7 {
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.bodies[i]!.node === nodeName) {
        const p3 = i * 3;
        const q4 = i * 4;
        return [
          this.worldPos[p3]!,
          this.worldPos[p3 + 1]!,
          this.worldPos[p3 + 2]!,
          this.worldQuat[q4]!,
          this.worldQuat[q4 + 1]!,
          this.worldQuat[q4 + 2]!,
          this.worldQuat[q4 + 3]!,
        ];
      }
    }
    throw new Error(`Unknown kinematics body "${nodeName}".`);
  }
}

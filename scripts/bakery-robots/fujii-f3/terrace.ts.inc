import { RoundedBoxGeometry as SoftBox } from "three/addons/geometries/RoundedBoxGeometry.js";
function fitTerrace(scene) {
  const bar = new THREE.Group();
  bar.name = "Window terrace study";
  const angle = Math.atan2(0.72, 3.06);
  bar.rotation.y = -angle;
  bar.position.set(1.76, -0.024, 2.07);
  const navy = barFinish(0x152f4a, 0.32, 0.34);
  const cream = barFinish(0xf8e6c6, 0.76, 0);
  const seam = barFinish(0xc4a57c, 0.55, 0.1);
  const brass = barFinish(0xb99554, 0.32, 0.75);
  const quartz = barFinish(0xfffbf1, 0.26, 0.04);
  const length = Math.hypot(3.06, 0.72) - 0.038;
  barBox(bar, navy, 0.445, 0.06, length - 0.01, 0.148, 1.003, 0, 0.012);
  barBox(bar, brass, 0.454, 0.007, length, 0.148, 1.034, 0, 0.003);
  barBox(bar, quartz, 0.46, 0.032, length, 0.148, 1.053, 0, 0.012).name =
    "full-width-bar";
  for (const z of [-1.01, 0, 1.01]) {
    barBox(bar, navy, 0.255, 0.037, 0.044, 0.21, 0.957, z, 0.005);
    barCylinder(bar, navy, 0.069, 0.01, 0.214, 1.074, z);
    barCylinder(bar, quartz, 0.043, 0.069, 0.214, 1.111, z);
    barCylinder(
      bar,
      barFinish(0x452613, 0.34, 0),
      0.036,
      0.003,
      0.214,
      1.146,
      z,
    );
    const chair = new THREE.Group();
    chair.name = "bar-chair";
    chair.position.set(0.567, 0, z);
    bar.add(chair);
    barCylinder(chair, navy, 0.198, 0.026, 0, 0.016, 0);
    barCylinder(chair, brass, 0.05, 0.047, 0, 0.049, 0);
    barCylinder(chair, navy, 0.032, 0.655, 0, 0.368, 0);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.178, 0.011, 12, 64),
      brass,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.285;
    chair.add(ring);
    for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      const spoke = barBox(
        chair,
        navy,
        0.173,
        0.018,
        0.017,
        0.086 * Math.cos(a),
        0.285,
        0.086 * Math.sin(a),
        0.004,
      );
      spoke.rotation.y = -a;
    }
    barBox(chair, navy, 0.408, 0.05, 0.447, 0, 0.694, 0, 0.024);
    barBox(chair, seam, 0.425, 0.054, 0.46, 0, 0.722, 0, 0.027);
    barBox(chair, cream, 0.43, 0.09, 0.465, 0, 0.759, 0, 0.044);
    for (const side of [-1, 1]) {
      barBox(
        chair,
        navy,
        0.024,
        0.28,
        0.025,
        0.177,
        0.827,
        side * 0.14,
        0.007,
      ).rotation.z = -0.12;
      barCylinder(chair, brass, 0.017, 0.026, 0.185, 0.845, side * 0.14);
    }
    for (const [r, mat, h, y] of [
      [0.305, navy, 0.235, 0.994],
      [0.28, cream, 0.219, 0.996],
    ]) {
      const back = new THREE.Mesh(new SoftBox(0.042, h, 0.483, 6, 0.019), mat);
      const p = back.geometry.attributes.position;
      for (let j = 0; j < p.count; j++) {
        const a = p.getZ(j) * 3.72;
        const radius = r + p.getX(j);
        p.setXYZ(
          j,
          -0.07 + radius * Math.cos(a) + 0.13 * p.getY(j),
          p.getY(j),
          radius * Math.sin(a),
        );
      }
      back.geometry.computeVertexNormals();
      back.position.y = y;
      chair.add(back);
    }
  }
  bar.traverse((n) => {
    if (n.isMesh) n.castShadow = n.receiveShadow = true;
  });
  scene.scene.add(bar);
  return bar;
}
function barFinish(color, roughness, metalness) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function barBox(group, mat, w, h, d, x, y, z, r) {
  const mesh = new THREE.Mesh(new SoftBox(w, h, d, 4, r), mat);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}
function barCylinder(group, mat, r, h, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48), mat);
  mesh.position.set(x, y, z);
  group.add(mesh);
}

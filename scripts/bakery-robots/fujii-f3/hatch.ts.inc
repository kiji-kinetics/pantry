// The opening, counter and stools share the same frontage centre.
const wallAngle = Math.atan2(0.72, 3.06);
const axis = [-Math.sin(wallAngle), Math.cos(wallAngle)];
const pointAt = (t) => [2.12 + t * axis[0], 0.54 + t * axis[1]];
const mid = Math.hypot(0.72, 3.06) / 2,
  half = mid - 0.019,
  openTop = 1.99;
const fixedLine = [cornerLine[0], cornerLine[1]];
const glazing = new THREE.Mesh(
  buildTiledPolygonPrism(
    buildMiteredRibbonPolygon(fixedLine, 0.008, -0.008),
    gh - 0.032,
    0.5,
  ),
  pictureGlass,
);
glazing.position.y = sill + 0.016;
glazing.userData.excludeFromAo = true;
cornerGroup.add(glazing);
const bay = new THREE.Group();
const [cx, cz] = pointAt(mid);
bay.position.set(cx, 0, cz);
bay.rotation.y = -wallAngle;
bay.name = "full-service-window";
cornerGroup.add(bay);
function profile(w, h, d, x, y, z, mat) {
  const piece = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  piece.position.set(x, y, z);
  bay.add(piece);
  return piece;
}
for (const side of [-1, 1]) {
  profile(0.055, gh, 0.033, 0, sill + gh / 2, side * half, frameMat);
}
profile(
  0.016,
  gh - 0.032,
  mid - half,
  0,
  sill + gh / 2,
  -(mid + half) / 2,
  pictureGlass,
);
profile(
  0.016,
  head - openTop,
  2 * half,
  0,
  (head + openTop) / 2,
  0,
  pictureGlass,
);
profile(0.055, 0.035, 2 * half, 0, openTop, 0, frameMat);

const awningGlass = new THREE.MeshPhysicalMaterial({
  color: 0xb9e1ec,
  side: THREE.DoubleSide,
  transparent: true,
  opacity: 0.18,
  roughness: 0.14,
  depthWrite: false,
});
const leaf = profile(
  0.95,
  0.015,
  2 * half,
  0.475,
  openTop + 0.025,
  0,
  awningGlass,
);
leaf.rotation.z = 0.053;
profile(0.026, 0.025, 2 * half, 0.95, openTop + 0.05, 0, frameMat);
for (const side of [-1, 1]) {
  const edge = profile(
    0.95,
    0.023,
    0.019,
    0.475,
    openTop + 0.025,
    side * half,
    frameMat,
  );
  edge.rotation.z = 0.053;
}
const seam = new THREE.Mesh(
  new THREE.BoxGeometry(0.01, gh - 0.024, 0.01),
  frameMat,
);
seam.position.set(1.4, sill + gh * 0.5, 3.6);
cornerGroup.add(seam);

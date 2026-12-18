const contour = F_GEOMETRY;
export const benchEndSlope = 0;
export const benchLength = contour.benchLength;
export const seatPitch = benchLength / 3;
export const seatOffsets = [-contour.pitch, 0, contour.pitch];
export const benchPose = {
  id: "decor-bench",
  x: -1.94,
  z: contour.benchCentre,
  rotY: Math.PI / 2,
};
export const counterPose = {
  id: "pack",
  x: contour.counterX,
  z: contour.counterZ,
  rotY: 0,
};
export const fridge = {
  id: "portion",
  x: contour.workEdge - 0.35,
  z: contour.hobStart + contour.hobWidth / 2,
  rotY: Math.PI / 2,
};
export { contour };
const limits = contour.perimeter;
export const walls = limits
  .slice(1)
  .map(([x1, z1], i) => ({
    id: "glass-oven-" + i,
    x0: limits[i][0],
    z0: limits[i][1],
    x1,
    z1,
    height: 0.92,
    thickness: 0.02,
    exterior: false,
  }));

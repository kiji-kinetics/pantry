const contour = F_GEOMETRY;
contour.prepBayX = contour.ovenX;
contour.inlinePrep =
  typeof location !== "undefined" &&
  new URL(location.href).searchParams.get("gantry") === "line";
if (contour.inlinePrep) contour.ovenX = -1.95;
const study =
  typeof location === "undefined"
    ? null
    : new URL(location.href).searchParams.get("site");
contour.stations = study === "stations";
contour.layoutA = study === "a" || contour.stations;
contour.diagonal = study === "diagonal";
contour.across = study === "across";
if (contour.layoutA) {
  contour.windowLength = 2.98;
  contour.entranceTableShift = 0;
}
if (contour.layoutA || contour.diagonal || contour.across) {
  contour.drop =
    (Number(new URL(location.href).searchParams.get("drop")) || 27) / 100;
  // Run the display along the high edge. Keep 6 columns on both shelves.
  contour.inlinePrep = false;
  contour.angle = 0;
  contour.radius = 0.35;
  contour.doughLength = 1.22;
  if (contour.across) {
    contour.start = -2.42 + contour.doughLength;
    contour.coffeeSplit = 0.14;
    // Keep the entrance end fixed and give the first chair room behind the coffee bar.
    const trim = 0.32;
    contour.windowLength -= trim;
    contour.windowBench.x += (trim / 2) * Math.cos(contour.windowBench.rotY);
    contour.windowBench.z -= (trim / 2) * Math.sin(contour.windowBench.rotY);
  }
  contour.west = contour.start - contour.doughLength;
  contour.pieWidth = contour.layoutA ? 1 : 1.3;
  if (contour.diagonal) {
    contour.coffeeSplit = 1.2;
    contour.west = contour.start;
  }
  if (contour.stations) {
    // Coordinates along the service run are relative to z = 0.81 m.
    contour.start = -0.02;
    contour.pieWidth = 0.85;
  }
  contour.knee = contour.start + contour.pieWidth;
  contour.registerX = contour.knee - 0.23;
  if (contour.stations) contour.registerX = contour.start + 0.43;
  const split = contour.knee + contour.coffeeSplit;
  contour.displayFront = [contour.start, contour.knee, split].map((x) => [
    x,
    contour.frontZ,
  ]);
  contour.displayBack = [contour.start, contour.knee, split].map((x) => [
    x,
    contour.rearZ,
  ]);
  const arc = Array.from({ length: 49 }, (_, i) => {
    const a = (Math.PI * i) / 48;
    return [
      split + 0.5 + 0.35 * Math.sin(a),
      contour.doughCentre + 0.35 * Math.cos(a),
    ];
  });
  contour.coffeeEdge = [
    contour.displayFront[2],
    ...arc,
    contour.displayBack[2],
  ];
  for (const row of contour.pieRows)
    for (const [i, p] of row.entries())
      p[0] = contour.start + ((i + 0.5) * contour.pieWidth) / row.length;
}
export const benchEndSlope = 0;
export const benchLength = contour.benchLength;
export const seatPitch = contour.pitch;
export const seatOffsets = Array.from(
  { length: contour.seats },
  (_, i) => (i - (contour.seats - 1) / 2) * seatPitch,
);
export const benchPose = {
  id: "decor-bench",
  x: contour.seatX,
  z: contour.seatZ,
  rotY: contour.seatYaw,
};
export const counterPose = {
  id: "pack",
  x: contour.counterX,
  z: contour.counterZ,
  rotY: 0,
};
export const fridge = { id: "portion", ...contour.coffeePose };
export { contour };
const limits = contour.perimeter;
export const walls = limits.slice(1).map(([x1, z1], i) => ({
  id: "glass-oven-" + i,
  x0: limits[i][0],
  z0: limits[i][1],
  x1,
  z1,
  height: 0.92,
  thickness: 0.02,
  exterior: false,
}));

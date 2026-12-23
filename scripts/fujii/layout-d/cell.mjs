// Rail coordinates in metres above the recessed floor. X runs along the aisle.
export const cell = {
  rail: { left: -2.2, right: 0.04, height: 2.23, z: -1.1, park: -0.34 },
  targets: {
    Prep: [-0.48, 0.94, -1.94],
    Oven: [-1.86, 1.195, -1.675],
    Rack: [-1.13, 1.383, -1.68],
  },
  offsets: { Prep: 0.25, Oven: 1.1, Rack: 0.32 },
  transit: { y: 1.63, z: -1.28 },
};

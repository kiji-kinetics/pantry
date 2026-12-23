// Hypothetical level kitchen. Copy this file for a new location.
// Coordinates are in metres relative to the rail frame, not the building.
export const cell = {
  rail: { left: -1.5, right: 1.15, height: 2.19, z: -0.55, park: 0.8 },
  targets: {
    Prep: [0.43, 0.91, -1.33],
    Oven: [-1.04, 1.195, -1.125],
    Rack: [-0.26, 1.35, -1.13],
  },
  offsets: { Prep: 0.25, Oven: 1.1, Rack: 0.32 },
  transit: { y: 1.63, z: -0.73 },
};

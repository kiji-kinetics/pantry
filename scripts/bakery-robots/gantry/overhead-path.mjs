// This program supplies setpoints. MuJoCo determines the actual motion.
import { cell, duration, exchange, stations, wallZ } from "./exchange.mjs";
import {
  forkOffset,
  toolHeight,
  parallelClock,
  ovenLever,
  leverEnd,
} from "./transfer.mjs";
const hz = 500;
const loader = [];
const unloader = [];

function target({ pose, angles }) {
  return [pose.rail, ...angles, pose.grip];
}
for (let tick = 0; tick <= duration * hz; tick++) {
  const frame = exchange(tick / hz);
  loader.push(target(frame.loader));
  unloader.push(target(frame.unloader));
}
console.log(
  JSON.stringify({
    hz,
    loader,
    unloader,
    rail: cell.rail,
    stations,
    wallZ,
    targets: cell.targets,
    forkOffset,
    toolHeight,
    parallelClock,
    ovenLever,
    leverEnd,
  }),
);

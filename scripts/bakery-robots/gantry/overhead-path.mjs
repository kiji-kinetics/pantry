import {
  cell,
  cooling,
  duration,
  exchange,
  hotTray,
  unevenTray,
  tabRolls,
  stations,
  wallZ,
} from "./exchange.mjs";
import {
  forkOffset,
  toolHeight,
  parallelClock,
  ovenLever,
  leverEnd,
  solveOnRail,
} from "./transfer.mjs";
const hz = 500;
const loader = [];
const unloader = [];

function target({ pose, angles }) {
  return [pose.rail, ...angles, pose.grip];
}

function depthGain(time) {
  const { pose } = exchange(time).unloader;
  const inward = solveOnRail(
    cell.rail,
    { ...pose, z: pose.z - 0.001 },
    Math.PI,
  );
  const outward = solveOnRail(
    cell.rail,
    { ...pose, z: pose.z + 0.001 },
    Math.PI,
  );
  const gain = [0];
  for (const [i, angle] of inward.entries())
    gain.push((angle - outward[i]) / 0.002);
  return gain;
}
for (let tick = 0; tick <= duration * hz; tick++) {
  const frame = exchange(tick / hz);
  loader.push(target(frame.loader));
  unloader.push(target(frame.unloader));
}
console.log(
  JSON.stringify({
    hz,
    depth_gain: depthGain(14),
    rack_gain: depthGain(22),
    hot: hotTray,
    uneven: unevenTray,
    tabRolls,
    cooling,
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

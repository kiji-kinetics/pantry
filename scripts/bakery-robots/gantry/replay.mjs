// Run from the command line. The profile is a trusted local ES module.
import { pathToFileURL } from "node:url";
import { duration, sampleCycle } from "./transfer.mjs";

const profile = process.argv[2]
  ? pathToFileURL(process.argv[2])
  : new URL("./example.mjs", import.meta.url);
const { cell } = await import(profile);
const frames = [];
for (let tick = 0; tick <= duration * 50; tick++) {
  const seconds = tick / 50;
  const { angles, pose, tray, browning } = sampleCycle(cell, seconds);
  frames.push({ seconds, angles, pose, tray, browning });
}
process.stdout.write(JSON.stringify({ cell, frames }) + "\n");

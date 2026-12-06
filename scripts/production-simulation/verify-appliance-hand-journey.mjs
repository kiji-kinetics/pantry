// The hand of the appliance lab on the native engine (Plan 60A; Refactor 18,
// step 12, F9). Each case sends one appliance request through the host: a
// vessel is lifted, set back and coupled to its drive (blender, milk frother,
// grinder catch cup), a dishwasher part goes into the rack, a mixer tool leaves its
// coupling and returns, a portafilter is held, and a held vessel continues in
// a new engine process. The refused cases name the rule that the hand state
// enforces. Each case writes its recording; the summary holds a digest of the
// body poses of every sample, so that two engine builds compare their motion.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NativeHost } from "./engine-hosts.mjs";

const output = resolve(process.argv[2]);
mkdirSync(output, { recursive: false });
const root = process.cwd();
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    "crates/bakery-native/target/release/bakery-native",
);
const UPRIGHT = [1, 0, 0, 0];

function open(name) {
  const directory = join(output, name);
  mkdirSync(directory);
  return new NativeHost(root, binary, directory);
}

async function request(host, name, initial, actions, attempt = "attempt-1") {
  const reply = await host.send({
    op: "appliance",
    request: {
      schema_version: 1,
      run_id: `run-${name}`,
      attempt_id: attempt,
      initial,
      actions,
    },
  });
  assert.equal(reply.kind, "appliance", JSON.stringify(reply).slice(0, 400));
  writeFileSync(join(output, name, `${attempt}.json`), reply.file);
  return JSON.parse(reply.file);
}

function fresh(appliance) {
  return { kind: "fresh", appliance, contents: { kind: "empty" } };
}

/** The pose of `body` in each sample, and a digest of every body pose. */
function motion(file, body) {
  const poses = createHash("sha256");
  for (const sample of file.samples)
    poses.update(JSON.stringify([sample.time_s, sample.bodies]));
  return {
    heights: file.samples.map((sample) => sample.bodies[body][2]),
    last: file.samples.at(-1).bodies[body].slice(0, 3),
    poses: poses.digest("hex"),
  };
}

function rejection(file) {
  assert.equal(file.outcome.kind, "rejected", JSON.stringify(file.outcome));
  return { action: file.outcome.action, message: file.outcome.message };
}

const near = (a, b, tolerance) =>
  a.every((value, axis) => Math.abs(value - b[axis]) <= tolerance);

const cases = {};

/**
 * Moves a seated vessel 6 to 7 cm away (up, or out to the front where the
 * appliance is above it), sets it back on its socket, releases it and couples
 * it to the drive.
 */
async function moveAndSeat(name, appliance, body, seat, away, access) {
  const host = open(name);
  try {
    const file = await request(host, name, fresh(appliance), [
      ...access,
      { kind: "advance", seconds: 2 },
      { kind: "grasp" },
      { kind: "move", position: away, quaternion: UPRIGHT },
      { kind: "advance", seconds: 1.5 },
      { kind: "move", position: seat, quaternion: UPRIGHT },
      { kind: "advance", seconds: 2 },
      { kind: "release" },
      { kind: "advance", seconds: 1 },
      { kind: "engage" },
      { kind: "advance", seconds: 0.5 },
    ]);
    assert.deepEqual(file.outcome, { kind: "completed" });
    const moved = motion(file, body);
    const farthest = Math.max(
      ...file.samples.map((sample) =>
        Math.hypot(
          ...sample.bodies[body]
            .slice(0, 3)
            .map((value, axis) => value - seat[axis]),
        ),
      ),
    );
    assert.ok(farthest > 0.05, `${name}: moved ${farthest} m`);
    assert.ok(
      near(moved.last, seat, 0.003),
      `${name}: seated at ${moved.last}`,
    );
    assert.equal(file.samples.at(-1).controller.vessel.coupled, true);
    cases[name] = {
      appliance,
      farthest,
      last: moved.last,
      coupled: true,
      poses: moved.poses,
    };
  } finally {
    await host.close();
  }
}

await moveAndSeat(
  "blender-jar",
  "vitamix-quiet-one",
  "tqo_container",
  [-0.0089, 0.0023, 0.1725],
  [-0.0089, 0.0023, 0.2425],
  [{ kind: "door", open: true, right: false }],
);
await moveAndSeat(
  "milk-jug",
  "severin-sm-3587",
  "sm3587_jug",
  [0, 0, 0.176],
  [0, 0, 0.246],
  [],
);
await moveAndSeat(
  "grinder-cup",
  "fellow-opus-2",
  "opus_catch_cup",
  [-0.011, -0.036, 0.02],
  [-0.011, -0.1, 0.03],
  [],
);

// The refusals of a vessel lab: a closed enclosure, a move before a grasp,
// and a coupling while the hand still holds the jar (the socket then carries
// no weight).
{
  const host = open("blender-refusals");
  try {
    const closed = await request(
      host,
      "blender-refusals",
      fresh("vitamix-quiet-one"),
      [{ kind: "advance", seconds: 0.5 }, { kind: "grasp" }],
      "closed-enclosure",
    );
    const notHeld = await request(
      host,
      "blender-refusals",
      fresh("vitamix-quiet-one"),
      [
        { kind: "door", open: true, right: false },
        { kind: "advance", seconds: 2 },
        {
          kind: "move",
          position: [-0.0089, 0.0023, 0.25],
          quaternion: UPRIGHT,
        },
      ],
      "move-before-grasp",
    );
    const held = await request(
      host,
      "blender-refusals",
      fresh("vitamix-quiet-one"),
      [
        { kind: "door", open: true, right: false },
        { kind: "advance", seconds: 2 },
        { kind: "grasp" },
        {
          kind: "move",
          position: [-0.0089, 0.0023, 0.1725],
          quaternion: UPRIGHT,
        },
        { kind: "advance", seconds: 2 },
        { kind: "engage" },
      ],
      "engage-while-held",
    );
    cases["blender-refusals"] = {
      closedEnclosure: rejection(closed),
      moveBeforeGrasp: rejection(notHeld),
      engageWhileHeld: rejection(held),
      coupledWhileHeld: held.samples.at(-1).controller.vessel.coupled,
    };
    assert.equal(
      cases["blender-refusals"].closedEnclosure.message,
      "Open the enclosure before handling",
    );
    assert.equal(
      cases["blender-refusals"].moveBeforeGrasp.message,
      "Grasp before moving the vessel",
    );
    assert.equal(
      cases["blender-refusals"].engageWhileHeld.message,
      "Align, support and settle the vessel before coupling",
    );
    assert.equal(cases["blender-refusals"].coupledWhileHeld, false);
  } finally {
    await host.close();
  }
}

// A held jar continues in a new engine process: it stays at the lifted
// height, then it is set back and coupled.
{
  const name = "blender-continuation";
  const first = open(name);
  let saved;
  try {
    saved = await request(
      first,
      name,
      fresh("vitamix-quiet-one"),
      [
        { kind: "door", open: true, right: false },
        { kind: "advance", seconds: 2 },
        { kind: "grasp" },
        {
          kind: "move",
          position: [-0.0089, 0.0023, 0.25],
          quaternion: UPRIGHT,
        },
        { kind: "advance", seconds: 1.5 },
      ],
      "attempt-1",
    );
  } finally {
    await first.close();
  }
  assert.deepEqual(saved.outcome, { kind: "completed" });
  assert.equal(saved.continuation.kind, "appliance-checkpoint");
  const second = open(join(name, "restored"));
  try {
    const file = await request(
      second,
      name,
      { kind: "continue", checkpoint: saved.continuation },
      [
        { kind: "advance", seconds: 0.4 },
        {
          kind: "move",
          position: [-0.0089, 0.0023, 0.1725],
          quaternion: UPRIGHT,
        },
        { kind: "advance", seconds: 2 },
        { kind: "release" },
        { kind: "advance", seconds: 1 },
        { kind: "engage" },
        { kind: "advance", seconds: 0.5 },
      ],
      "attempt-2",
    );
    assert.deepEqual(file.outcome, { kind: "completed" });
    const before = motion(saved, "tqo_container");
    const after = motion(file, "tqo_container");
    const held = after.heights.slice(0, 3);
    assert.ok(
      held.every((z) => Math.abs(z - 0.25) < 0.002),
      `held at ${held}`,
    );
    assert.ok(near(after.last, [-0.0089, 0.0023, 0.1725], 0.003));
    assert.equal(file.samples.at(-1).controller.vessel.coupled, true);
    cases[name] = {
      heldAfterRestore: held,
      last: after.last,
      poses: [before.poses, after.poses],
    };
  } finally {
    await second.close();
  }
}

// A dishwasher part: the rack runs out, the bowl is carried into it, lowered
// and loaded; a second grasp while the bowl is held is refused.
{
  const name = "dishwasher-bowl";
  const host = open(name);
  try {
    const access = [
      { kind: "door", open: true, right: false },
      { kind: "rack", extended: true },
      { kind: "advance", seconds: 22 },
    ];
    const file = await request(host, name, fresh("winterhalter-uc-l"), [
      ...access,
      { kind: "grasp-part", part: "bowl" },
      { kind: "move", position: [0.35, -0.52, 0.55], quaternion: UPRIGHT },
      { kind: "advance", seconds: 2 },
      { kind: "move", position: [0, -0.52, 0.45], quaternion: UPRIGHT },
      { kind: "advance", seconds: 2 },
      { kind: "move", position: [0, -0.52, 0.37], quaternion: UPRIGHT },
      { kind: "advance", seconds: 2 },
      { kind: "load-part", part: "bowl" },
      { kind: "advance", seconds: 1 },
    ]);
    assert.deepEqual(file.outcome, { kind: "completed" });
    const moved = motion(file, "wash_hl_bowl");
    assert.ok(
      near(moved.last, [0, -0.52, 0.335], 0.01),
      `bowl at ${moved.last}`,
    );
    const parts = file.samples.at(-1).controller.dishwasher.parts;
    assert.equal(parts[0].loaded, true);
    const twice = await request(
      host,
      name,
      fresh("winterhalter-uc-l"),
      [
        ...access,
        { kind: "grasp-part", part: "bowl" },
        { kind: "grasp-part", part: "beater" },
      ],
      "grasp-twice",
    );
    // The hand holds one part: a grasp of the rack while the bowl is held is
    // refused. Before Refactor 18 the grasp took the rack and left the bowl
    // in the air with the last force of the hand.
    const rack = await request(
      host,
      name,
      fresh("winterhalter-uc-l"),
      [
        ...access,
        { kind: "grasp-part", part: "bowl" },
        { kind: "move", position: [0.35, -0.52, 0.55], quaternion: UPRIGHT },
        { kind: "advance", seconds: 2 },
        { kind: "grasp" },
      ],
      "grasp-rack-while-held",
    );
    cases[name] = {
      last: moved.last,
      loaded: parts[0].loaded,
      poses: moved.poses,
      graspTwice: rejection(twice),
      graspRackWhileHeld: rejection(rack),
    };
    assert.equal(
      cases[name].graspTwice.message,
      "Release the held part and unload rack custody before grasping",
    );
    assert.equal(
      cases[name].graspRackWhileHeld.message,
      "Release the held part before grasping",
    );
  } finally {
    await host.close();
  }
}

// A planetary mixer holds attachments, not its bowl as a vessel: the beater
// leaves its coupling, is lifted and coupled again.
{
  const name = "mixer-beater";
  const host = open(name);
  try {
    const access = [
      { kind: "guard", open: true },
      { kind: "bowl-lift", raised: false },
      { kind: "advance", seconds: 3 },
    ];
    const file = await request(host, name, fresh("hobart-hl200"), [
      ...access,
      { kind: "grasp-attachment", part: "beater" },
      {
        kind: "move-attachment",
        part: "beater",
        position: [0.03, -0.194, 0.56],
        quaternion: UPRIGHT,
      },
      { kind: "advance", seconds: 1.5 },
      { kind: "move-to-attachment", part: "beater", parking: false },
      { kind: "advance", seconds: 2 },
      { kind: "engage-attachment", part: "beater", parking: false },
      { kind: "advance", seconds: 0.5 },
    ]);
    assert.deepEqual(file.outcome, { kind: "completed" });
    const moved = motion(file, "hl_beater");
    const top = Math.max(...moved.heights);
    assert.ok(top > 0.555, `beater lifted to ${top}`);
    assert.ok(
      near(moved.last, [0.03, -0.194, 0.496], 0.002),
      `beater at ${moved.last}`,
    );
    const vessel = await request(
      host,
      name,
      fresh("hobart-hl200"),
      [...access, { kind: "grasp" }],
      "grasp-bowl",
    );
    cases[name] = {
      top,
      last: moved.last,
      poses: moved.poses,
      graspBowl: rejection(vessel),
    };
    assert.equal(
      cases[name].graspBowl.message,
      "Select a planetary attachment",
    );
  } finally {
    await host.close();
  }
}

// An espresso portafilter: the hand takes it out of the group; a guided lock
// while it is held is refused.
{
  const name = "portafilter";
  const host = open(name);
  try {
    const file = await request(host, name, fresh("victoria-arduino-e1-prima"), [
      { kind: "advance", seconds: 0.5 },
      { kind: "grasp" },
      { kind: "move", position: [0, -0.2, 0.2], quaternion: UPRIGHT },
      { kind: "advance", seconds: 1.5 },
      { kind: "release" },
      { kind: "advance", seconds: 1 },
    ]);
    assert.deepEqual(file.outcome, { kind: "completed" });
    const moved = motion(file, "e1p_portafilter");
    const held = await request(
      host,
      name,
      fresh("victoria-arduino-e1-prima"),
      [
        { kind: "advance", seconds: 0.5 },
        { kind: "grasp" },
        { kind: "portafilter", group: "left", position: "locked" },
      ],
      "lock-while-held",
    );
    cases[name] = {
      last: moved.last,
      poses: moved.poses,
      lockWhileHeld: rejection(held),
    };
    assert.equal(
      cases[name].lockWhileHeld.message,
      "Release the held portafilter before guided locking",
    );
  } finally {
    await host.close();
  }
}

const summary = { cases };
writeFileSync(
  join(output, "appliance-hand.json"),
  `${JSON.stringify(summary, null, 2)}\n`,
);
console.log(JSON.stringify(summary, null, 2));

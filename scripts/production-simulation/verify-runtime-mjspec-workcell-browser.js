// Plan 107, Phase 5: the Portal draws a workcell that the engine composed at
// runtime, and it plays the recording of that cell with no engine.
// Run through scripts/bakery-robots/browser-acceptance.mjs on
// composed-cell-preview.html?recording=<fixture>. The fixture serves
//  - the cell of the journey runtime-mjspec-workcell: a workcell derived
//    from a floor layout, with a column, an articulated oven door and two
//    carriers, with the scene that MuJoCo reports and the samples of its
//    three operations (the door opens, carrier 1 goes into the oven, carrier
//    2 onto the rack);
//  - the stored run of a reach check, which the job server made across a
//    killed process (the journey server-mujoco-job).
//
// The journey checks what a person sees:
//  - before any recording, each fixed part of the scene (the table, the
//    rack, the oven, its door, the column) stands at the pose that MuJoCo
//    reports for its body, and the first carrier rests on the table;
//  - during the replay, the door, both carriers and the gripper are at the
//    poses of the recorded samples: the door opens to 100°, carrier 1 ends
//    in the oven and carrier 2 on the rack;
//  - the recording player of the product shows the reach check with the
//    composed scene: two carries, and the carrier that Three.js draws is
//    where the samples record it;
//  - the page fetches no engine file: no Wasm and no model pack.
async function verifyRuntimeMjspecWorkcellBrowser(page) {
  page.setDefaultTimeout(240000);
  await page.setViewportSize({ width: 1200, height: 1500 });
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.reload();
  await page.waitForFunction(() => window.composedCell !== undefined);
  await page.evaluate(() => window.composedCell.ready());

  const apart = (first, second) =>
    Math.hypot(
      first[0] - second[0],
      first[1] - second[1],
      first[2] - second[2],
    );
  /** The angle between two unit quaternions (w, x, y, z), in radians. */
  const turned = (first, second) => {
    const dot = Math.abs(
      first[3] * second[3] +
        first[4] * second[4] +
        first[5] * second[5] +
        first[6] * second[6],
    );
    return 2 * Math.acos(Math.min(1, dot));
  };
  const drawn = (name) =>
    page.evaluate((part) => window.composedCell.partPose(part), name);
  const POSE_BOUND_M = 1e-6;
  const TURN_BOUND_RAD = 1e-5;

  // 1. At rest: each fixed part is where MuJoCo reports its body.
  const reported = await page.evaluate(() => window.composedCell.reported());
  let farthest = 0;
  let mostTurned = 0;
  for (const part of reported) {
    const pose = await drawn(part.name);
    if (pose === null) throw new Error(`The scene has no part ${part.name}.`);
    farthest = Math.max(farthest, apart(pose, part.pose));
    mostTurned = Math.max(mostTurned, turned(pose, part.pose));
  }
  if (farthest > POSE_BOUND_M || mostTurned > TURN_BOUND_RAD)
    throw new Error(
      `A fixed part is ${farthest} m and ${mostTurned} rad from its MuJoCo body.`,
    );
  const names = reported.map((part) => part.name);
  for (const needed of [
    "table_top",
    "rack_rail_left",
    "mbco_left_wall",
    "mbco_door_glass",
    "obstacle_storage-column",
  ])
    if (!names.includes(needed))
      throw new Error(`MuJoCo reports no part ${needed}.`);
  // The door is closed, the first carrier is on the table, the second parked.
  const closed = await page.evaluate(() => window.composedCell.doorAngle());
  if (Math.abs(closed) > 1e-9) throw new Error(`The door stands at ${closed}.`);
  const start = await page.evaluate(() =>
    window.composedCell.sample("door", 0),
  );
  const resting = await drawn("carrier/1");
  if (resting === null || apart(resting, start.carriers[0]) > 0.002)
    throw new Error("The first carrier does not rest where MuJoCo holds it.");
  if ((await drawn("carrier/2")) !== null)
    throw new Error("The parked carrier is on show.");
  await page.locator("#composed-cell-view canvas").waitFor();
  await page.locator("#composed-cell-view").screenshot({
    path: "composed-cell-rest.png",
  });

  // 2. The replay: each moving part is at the pose of the recorded sample.
  async function shown(operation, fraction) {
    const seconds =
      (await page.evaluate(
        (name) => window.composedCell.seconds(name),
        operation,
      )) * fraction;
    const sample = await page.evaluate(
      ([name, at]) => {
        window.composedCell.show(name, at);
        return window.composedCell.sample(name, at);
      },
      [operation, seconds],
    );
    // The scene shows a frame at its next animation frame.
    await page.waitForFunction((tool) => {
      const pose = window.composedCell.partPose("tool");
      return (
        pose !== null &&
        Math.hypot(pose[0] - tool[0], pose[1] - tool[1], pose[2] - tool[2]) <
          1e-6
      );
    }, sample.tool);
    const parts = { tool: sample.tool, jaw: sample.jaw };
    for (const [slot, pose] of sample.carriers.entries())
      if (pose[2] > -1) parts[`carrier/${slot + 1}`] = pose;
    let worst = 0;
    for (const [name, pose] of Object.entries(parts)) {
      const seen = await drawn(name);
      if (seen === null) throw new Error(`${operation}: no part ${name}.`);
      worst = Math.max(worst, apart(seen, pose));
      if (turned(seen, pose) > TURN_BOUND_RAD)
        throw new Error(`${operation}: ${name} has another rotation.`);
    }
    if (worst > POSE_BOUND_M)
      throw new Error(`${operation}: a part is ${worst} m from its sample.`);
    const door = await page.evaluate(() => window.composedCell.doorAngle());
    if (Math.abs(door - sample.door) > TURN_BOUND_RAD)
      throw new Error(
        `${operation}: the door is at ${door}, not ${sample.door}.`,
      );
    return { sample, door, carriers: Object.keys(parts).length - 2 };
  }
  const doorHalf = await shown("door", 0.5);
  const doorEnd = await shown("door", 1);
  const open = (100 * Math.PI) / 180;
  if (Math.abs(doorEnd.door - open) > 0.02)
    throw new Error(`The door ends at ${doorEnd.door} rad.`);
  if (!(doorHalf.door > 0.05 && doorHalf.door < doorEnd.door))
    throw new Error("The door does not open during its operation.");
  await shown("load", 0.5);
  const loadEnd = await shown("load", 1);
  await page.locator("#composed-cell-view").screenshot({
    path: "composed-cell-oven-loaded.png",
  });
  const rackEnd = await shown("rack", 1);
  if (rackEnd.carriers !== 2)
    throw new Error("The replay does not show both carriers.");
  // Carrier 1 stays in the oven while carrier 2 goes onto the rack.
  if (apart(rackEnd.sample.carriers[0], loadEnd.sample.carriers[0]) > 0.005)
    throw new Error("Carrier 1 left the oven during the rack transfer.");
  const sites = await page.evaluate(() => ({
    oven: window.composedCell.partPose("mbco_rail_3_left"),
    rack: window.composedCell.partPose("rack_rail_left"),
  }));
  const second = rackEnd.sample.carriers[1];
  if (
    Math.abs(second[2] - sites.rack[2]) > 0.05 ||
    Math.abs(rackEnd.sample.carriers[0][2] - sites.oven[2]) > 0.05
  )
    throw new Error("A carrier does not end at the height of its rails.");
  await page.locator("#composed-cell-view").screenshot({
    path: "composed-cell-both-placed.png",
  });

  // 3. The recording player of the product shows the reach check.
  const viewport = page.locator(".job-recording-viewport");
  await page.locator("#job-recording-operation").click();
  await page.getByRole("option").first().waitFor();
  const operations = await page.getByRole("option").allTextContents();
  if (operations.length !== 2)
    throw new Error(`The player lists ${operations.length} operations.`);
  await page.keyboard.press("Escape");
  await page.locator(".job-recording-viewport canvas").waitFor();
  const agree = () =>
    page.waitForFunction(() => {
      const data = document.querySelector(".job-recording-viewport")?.dataset;
      return (
        data?.carriers !== undefined &&
        data.carriers === data.recordedCarriers &&
        data.carrier === data.recordedCarrier
      );
    });
  await agree();
  const before = await viewport.getAttribute("data-carrier");
  await page.getByRole("slider", { name: "Time in the operation" }).focus();
  await page.keyboard.press("End");
  await page.waitForFunction(
    (from) =>
      document.querySelector(".job-recording-viewport")?.dataset.carrier !==
      from,
    before,
  );
  await agree();
  const after = await viewport.getAttribute("data-carrier");
  const moved = apart(
    before.split(",").map(Number),
    after.split(",").map(Number),
  );
  if (moved < 0.3) throw new Error(`The carrier moved ${moved.toFixed(3)} m.`);
  await page.screenshot({ path: "composed-cell-reach-check.png" });

  const engine = requests.filter((url) =>
    /\/bakery-physics\/(bundles|executions)\//u.test(new URL(url).pathname),
  );
  if (engine.length > 0)
    throw new Error(`The page fetched engine files: ${engine.join(", ")}`);
  return {
    result: "passed",
    fixedParts: reported.length,
    farthestFixedPartMetres: farthest,
    doorEndRadians: doorEnd.door,
    carriersShown: rackEnd.carriers,
    reachCheck: { operations, carrierMovedMetres: Number(moved.toFixed(4)) },
    engineRequests: engine.length,
    requests: requests.length,
  };
}

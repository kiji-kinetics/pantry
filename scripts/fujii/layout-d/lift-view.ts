// The MuJoCo file uses Z up and +Y away from the jaws. The shop uses Y up.
function setLiftPose(body, sample, start) {
  body.position.set(
    -1.13 + sample[start],
    0.94 + sample[start + 2],
    -1.71 - sample[start + 1],
  );
  body.quaternion.set(
    sample[start + 4],
    sample[start + 6],
    -sample[start + 5],
    sample[start + 3],
  );
}
function liftSelection(key, values, params, panel) {
  const label = document.createElement("label");
  label.textContent = key === "force" ? "N / jaw " : "Friction ";
  const select = document.createElement("select");
  select.name = key;
  for (const v of values) select.add(new Option(String(v), String(v)));
  select.value = String(
    values.includes(Number(params.get(key)))
      ? Number(params.get(key))
      : values[1],
  );
  select.onchange = changeLiftCase;
  label.append(select);
  panel.append(label);
  return select;
}
function changeLiftCase(event) {
  const url = new URL(location.href);
  url.searchParams.set(event.target.name, event.target.value);
  url.searchParams.delete("at");
  if (event.target.name !== "placement") url.searchParams.delete("placement");
  location.assign(url);
}
class LiftStudy {
  stats = document.createElement("output");
  constructor(replay, params) {
    this.bodies = [replay.tray];
    for (const tin of replay.tray.children.filter(
      (item) => item.name === "Pie and tin",
    )) {
      replay.study.add(tin);
      this.bodies.push(tin);
    }
    const options = document.createElement("section");
    options.style.cssText =
      "display:flex;gap:10px;align-items:center;flex-wrap:wrap;grid-column:1/-1";
    this.tab = lockingTab ? "locking" : "ribbed";
    const tab = document.createElement("select");
    tab.name = "tab";
    tab.setAttribute("aria-label", "Tray tab");
    tab.add(new Option("Locking tab", "locking"));
    tab.add(new Option("Ribbed tab", "ribbed"));
    tab.value = this.tab;
    tab.onchange = changeLiftCase;
    options.append("3.77 kg", tab);
    this.force = liftSelection("force", [50, 100, 200], params, options);
    this.friction = liftSelection("mu", [0.3, 0.6, 0.9], params, options);
    this.placement = document.createElement("select");
    if (
      lockingTab &&
      !compareGrooves &&
      this.force.value === "100" &&
      this.friction.value === "0.6"
    ) {
      this.placement.name = "placement";
      this.placement.setAttribute("aria-label", "Tray placement");
      for (const [value, label] of [
        ["", "Centred"],
        ["lateral4", "4 mm right"],
        ["depth02", "0.2 mm farther away"],
        ["depth05", "0.5 mm farther away"],
        ["depth10", "1 mm farther away"],
        ["depth20", "2 mm farther away"],
        ["yaw1", "1° rotation"],
      ]) {
        this.placement.add(
          new Option(label, value, false, params.get("placement") === value),
        );
      }
      this.placement.onchange = changeLiftCase;
      options.append(this.placement);
    }
    this.stats.style.cssText =
      "grid-column:1/-1;line-height:1.4;font-variant-numeric:tabular-nums";
    replay.panel.append(options, this.stats);
    const tips = document.createElement("button");
    tips.textContent = compareGrooves
      ? "Compare flat pads"
      : "Compare grooved pads";
    options.prepend(tips);
    tips.onclick = () => {
      const url = new URL(location.href);
      url.searchParams.delete("placement");
      url.searchParams.set("tips", compareGrooves ? "flat" : "grooved");
      url.searchParams.set("at", replay.time.toFixed(2));
      url.searchParams.delete("replay");
      location.assign(url);
    };
    this.tip = compareGrooves ? "grooved" : "flat";
  }
  async load(replay, params) {
    replay.play.disabled = replay.seek.disabled = true;
    replay.label.textContent = "Loading MuJoCo lift…";
    try {
      const name =
        this.placement.value ||
        [
          this.tab,
          this.tip,
          this.force.value,
          Math.round(10 * Number(this.friction.value)),
        ].join("-");
      const response = await fetch("/lift-results/" + name + ".json");
      if (!response.ok) throw Error("Missing lift results");
      this.frames = await response.json();
    } catch {
      replay.label.textContent = this.placement.value
        ? "Run alignment.py to generate placement trials."
        : "Run lift.py to generate the lift study.";
      return;
    }
    replay.play.disabled = replay.seek.disabled = false;
    replay.draw(Math.min(4.5, Math.max(0, Number(params.get("at")) || 0)));
    if (params.get("replay") === "play") replay.toggle();
  }
  sample(t, replay) {
    const sample = this.frames[Math.round(t * 100)];
    const [, lift, travel, left, right, tilt, error, far, contacts] = sample;
    for (const [i, body] of this.bodies.entries())
      setLiftPose(body, sample, 9 + 7 * i);
    const gap = Math.round(1000 * (gripInterface.open - left - right));
    const fingers = replay.endTool.fingers;
    // The jaws close in opposite directions in the local gripper frame.
    fingers[0].jaw.position.x = right - 0.05;
    fingers[1].jaw.position.x = 0.05 - left;
    replay.tipStatus.textContent = this.tip + " · " + gap + " mm opening";
    this.stats.textContent =
      t.toFixed(2) +
      " s · " +
      tilt.toFixed(1) +
      "° tilt · " +
      Math.round(1000 * lift) +
      " mm lift · " +
      Math.round(far) +
      " mm far edge · " +
      error.toFixed(2) +
      " mm tab offset";
    let label = "Closing jaws";
    if (t >= 0.5) {
      if (contacts === 0) label = "No contact";
      else if (tilt > 30) label = "Tray tipping";
      else if (contacts === 1) label = "One jaw in contact";
      else if (this.placement.value && gap !== 44) label = "Partial grip";
      else if (t < 1.3) label = "Lifting";
      else if (t < 1.6 || t >= 4.1) label = "Holding";
      else label = "Withdrawing";
    }
    const pose = cTransfer(2.5);
    pose.y = 0.94 + lift;
    pose.z = -1.71 + travel;
    pose.slide = Math.max(
      -0.105,
      Math.min(0.105, (pose.z + forkOffset + 0.965) * 0.34),
    );
    pose.label = (compareGrooves ? "Grooved" : "Flat") + " · " + label;
    return pose;
  }
}

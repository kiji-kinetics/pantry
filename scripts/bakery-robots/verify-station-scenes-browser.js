// Refactor 18, step 9: every recipe station frees its GPU resources when it
// is disposed, also during the load of its models. For each of the 12
// stations the journey holds the parse of the models, lets the station draw
// a frame, disposes it, then lets the held models arrive. A second scene of
// the station loads, draws and is disposed. Each time the renderer's own
// count of live textures (`renderer.info.memory.textures`) must return to
// its start, zero, the WebGL context must be given back, and the late models
// must not enter the disposed scene. One exception: for a glass material
// (transmission), three.js keeps one render target inside the renderer, and
// only the context loss frees it.
async function verifyStationScenes(page) {
  page.setDefaultTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  const results = await page.evaluate(async function checkStations() {
    const { sourceUrl } = await import("/source-url.js");
    const station = (path) =>
      sourceUrl(`areas/kitchen/ui/features/production-run/${path}`);
    // The loader must be the module that the stations import: the dev
    // server gives another address to the same file by another path.
    const transformed = await (
      await fetch(station("ginger-tea/ginger-tea-scene.ts"))
    ).text();
    const loaderUrl = /from "([^"]*GLTFLoader[^"]*)"/u.exec(transformed);
    if (loaderUrl === null) throw new Error("The station imports no loader.");
    const { GLTFLoader } = await import(loaderUrl[1]);
    const gate = { hold: false, held: 0, pending: [] };
    const parse = GLTFLoader.prototype.parse;
    GLTFLoader.prototype.parse = function heldParse(...args) {
      if (!gate.hold) return parse.apply(this, args);
      gate.held += 1;
      gate.pending.push(() => parse.apply(this, args));
    };
    function release() {
      gate.hold = false;
      for (const run of gate.pending.splice(0)) run();
    }
    async function until(test, what) {
      const started = performance.now();
      while (!test()) {
        if (performance.now() - started > 45000)
          throw new Error(`Timed out: ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    const { SIPHON_STATION_SETUP } =
      await import("/@id/@kiji-kinetics/production-simulation/recipes/siphon/model");
    const { GANTRY_GLB_SHA256 } =
      await import("/@id/@kiji-kinetics/bakery-model/bakery-physics");
    const pourOver = await import(station("pour-over/pour-over-scene.ts"));
    const stations = [
      ["black-sesame/black-sesame-scene.ts", "BlackSesameScene", ["maruzen"]],
      ["cafe-shift/cafe-shift-scene.ts", "CafeShiftScene", []],
      ["financier-bake/financier-bake-scene.ts", "FinancierBakeScene", []],
      [
        "financier-batter/financier-batter-scene.ts",
        "FinancierBatterScene",
        ["maruzen", "beater"],
      ],
      ["financier-pack/financier-pack-scene.ts", "FinancierPackScene", []],
      [
        "gantry/gantry-scene.ts",
        "GantryScene",
        [
          {
            mount: "option-a1",
            mode: "full-bake-cycle",
            fault: "blocked-rack",
            trayCount: 1,
            visualGlbSha256: GANTRY_GLB_SHA256,
          },
        ],
      ],
      ["ginger-tea/ginger-tea-scene.ts", "GingerTeaScene", ["maruzen"]],
      ["latte/latte-scene.ts", "LatteScene", ["linea"]],
      ["linea/espresso-scene.ts", "EspressoScene", ["linea"]],
      ["pastry-bench/pastry-bench-scene.ts", "PastryBenchScene", []],
      [
        "pour-over/pour-over-scene.ts",
        "PourOverScene",
        [pourOver.INITIAL_POUR_OVER_SETUP],
      ],
      ["siphon/siphon-scene.ts", "SiphonScene", [SIPHON_STATION_SETUP]],
    ];
    function view() {
      const element = document.createElement("div");
      element.style.cssText = "width: 640px; height: 480px; position: relative";
      document.body.append(element);
      return element;
    }
    function memory(scene) {
      const { textures, geometries } = scene.host.renderer.info.memory;
      return { textures, geometries };
    }
    function frames(scene) {
      return scene.host.renderer.info.render.frame;
    }
    /** True when the scene holds a glass material, which three.js draws in a render target of its own. */
    function glass(scene) {
      let found = false;
      scene.host.scene.traverse((node) => {
        const materials = Array.isArray(node.material)
          ? node.material
          : node.material === undefined
            ? []
            : [node.material];
        if (materials.some((material) => material.transmission > 0))
          found = true;
      });
      return found;
    }
    function released(scene) {
      return scene.host.renderer.getContext().isContextLost();
    }
    const results = [];
    for (const [path, name, args] of stations) {
      const Scene = (await import(station(path)))[name];
      // 1. Disposed while its models load.
      const first = view();
      gate.hold = true;
      gate.held = 0;
      const during = new Scene(first, ...args);
      const loading = during.load().then(
        () => "settled",
        (error) => `failed: ${error.message}`,
      );
      await until(() => frames(during) > 0 && gate.held > 0, `${name} frame`);
      const drawn = memory(during);
      const duringGlass = glass(during);
      const children = during.host.scene.children.length;
      during.dispose();
      const duringReleased = released(during);
      release();
      const loadOutcome = await loading;
      // The held models arrive after the dispose; give their parse time.
      await new Promise((resolve) => setTimeout(resolve, 300));
      const afterLateLoad = memory(during);
      const lateChildren = during.host.scene.children.length - children;
      first.remove();
      // 2. Loaded, drawn, then disposed.
      const second = view();
      const ready = new Scene(second, ...args);
      await ready.load();
      const loadedFrame = frames(ready);
      await until(() => frames(ready) > loadedFrame, `${name} ready frame`);
      const readyDrawn = memory(ready);
      const readyGlass = glass(ready);
      ready.dispose();
      const readyLeft = memory(ready);
      const readyReleased = released(ready);
      second.remove();
      results.push({
        station: name,
        duringLoad: {
          drawn,
          left: afterLateLoad,
          glass: duringGlass,
          contextReleased: duringReleased,
          status: during.status ?? null,
          load: loadOutcome,
          lateChildren,
        },
        afterReady: {
          drawn: readyDrawn,
          left: readyLeft,
          glass: readyGlass,
          contextReleased: readyReleased,
        },
      });
    }
    GLTFLoader.prototype.parse = parse;
    return results;
  });
  const failures = [];
  // The textures that may stay live: the transmission target of a glass scene.
  const allowed = (run) => (run.glass ? 1 : 0);
  for (const result of results) {
    const { station, duringLoad, afterReady } = result;
    if (duringLoad.drawn.textures === 0)
      failures.push(`${station} drew no texture before its dispose`);
    if (duringLoad.left.textures > allowed(duringLoad))
      failures.push(
        `${station} kept ${duringLoad.left.textures} live textures after a dispose during its load`,
      );
    if (!duringLoad.contextReleased || !afterReady.contextReleased)
      failures.push(`${station} kept its WebGL context after a dispose`);
    if (duringLoad.lateChildren !== 0)
      failures.push(`${station} added its late models to a disposed scene`);
    if (duringLoad.status !== "disposed")
      failures.push(`${station} reads "${duringLoad.status}", not "disposed"`);
    if (duringLoad.load !== "settled")
      failures.push(`${station} load after its dispose: ${duringLoad.load}`);
    if (afterReady.left.textures > allowed(afterReady))
      failures.push(
        `${station} kept ${afterReady.left.textures} live textures after a dispose when ready`,
      );
  }
  if (failures.length > 0)
    throw new Error(
      `${failures.join("\n")}\n${JSON.stringify(results, null, 1)}`,
    );
  return { result: "passed", stations: results };
}

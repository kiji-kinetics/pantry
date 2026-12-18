import * as geometry from "./geometry.mjs";
import { createServer } from "../../../apps/portal/node_modules/vite/dist/node/index.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
function replaceRange(s, first, last, insert) {
  const a = s.indexOf(first),
    b = s.indexOf(last, a);
  if (a < 0 || b < 0) throw Error("Missing section " + first);
  return s.slice(0, a) + insert + s.slice(b);
}
function transform(code, id) {
  if (id.endsWith("/workflow-simulator/bakery-appliance-layout.ts")) {
    return (
      code
        .replace(
          "getRoomStaticObstacles(planId: BakeryFloorPlanId)",
          "getRoomStaticObstacles(planId: BakeryFloorPlanId, includeWalls=true)",
        )
        .replace(
          "for (const wall of spec.walls)",
          "for (const wall of includeWalls ? spec.walls : [])",
        )
        .replace(
          "  const result = resolveApplianceMove(",
          `  if(planId==="mukojima-fujii-102" && (id==="prep-sink"||id==="hand-basin"))
    return placeSink(planId,id,desiredX,desiredZ,floorPlanWorkspace.getPose(planId,id).rotY,peerIds,gestureId);
  const result = resolveApplianceMove(`,
        )
        .replace(
          "  const result = resolveApplianceRotation(",
          `  if(planId==="mukojima-fujii-102" && (id==="prep-sink"||id==="hand-basin")){
    const pose=floorPlanWorkspace.getPose(planId,id);
    const nearest=Math.round(desiredRotY/HALF_PI)*HALF_PI;
    const angle=snapCardinal && Math.abs(nearest-desiredRotY)<Math.PI/30 ? nearest : desiredRotY;
    return placeSink(planId,id,pose.x,pose.z,angle,peerIds,gestureId);
  }
  const result = resolveApplianceRotation(`,
        ) +
      "\n" +
      source("sink-placement.ts.inc")
    );
  }
  if (id.endsWith("/spatial/floor-plan-openings-3d.ts"))
    return replaceRange(
      code,
      "      const miterGlass =",
      "      root.add(cornerGroup);",
      source("hatch.ts.inc"),
    );
  if (id.endsWith("/floor/fujii-layout.ts")) {
    let s = replaceRange(
      code,
      "export const counterPose",
      "// Circular fillets",
      "",
    );
    s = replaceRange(
      s,
      "const benchStart",
      "const extensionEnd",
      source("layout.ts.inc").replace("F_GEOMETRY", JSON.stringify(geometry)) +
        "\n",
    );
    return s.slice(0, s.lastIndexOf("const limits:"));
  }
  if (id.endsWith("/floor/appliance-catalogue.ts"))
    return code
      .replace(
        "x: -2.11, z: -1.58, rotY: HALF_PI",
        `x: ${geometry.sinkCorner.x}, z: ${geometry.sinkCorner.z}, rotY: ${geometry.sinkCorner.rotY}`,
      )
      .replace(
        "x: -1.565, z: -2.065, rotY: 0",
        `x: ${geometry.basinHome.x}, z: ${geometry.basinHome.z}, rotY: ${geometry.basinHome.rotY}`,
      )
      .replace(
        "x: -2.1, z: -0.005, rotY: HALF_PI",
        `x: ${geometry.workEdge - 0.35}, z: ${geometry.doughCentre}, rotY: HALF_PI`,
      )
      .replace(
        "x: -1.736, z: 1.96, rotY: Math.PI",
        `x: .36, z: ${geometry.ovenZ}, rotY: HALF_PI`,
      )
      .replace(
        "x: -0.93, z: -1.87, rotY: 0",
        `x: .36, z: ${geometry.ovenZ}, rotY: HALF_PI`,
      )
      .replace(
        "halfWidth: 0.605,\n    halfDepth: 0.405",
        "halfWidth:.42,halfDepth:.40",
      )
      .replace("halfWidth: 0.965,", `halfWidth:${geometry.doughLength / 2},`)
      .replace("halfWidth: 1.195,", "halfWidth:.35,")
      .replace("halfDepth: 0.34,", "halfDepth:.48,");
  if (id.endsWith("/workflow-simulator/fujii-furniture.ts")) {
    const styled = replaceRange(
      code,
      "    block(group, walnut, 0.55,",
      "    part(\n      group,\n      new THREE.CylinderGeometry(0.104",
      "    stoneTable(group,x,walnut,brass,quartz);\n",
    )
      .replace(
        "const leather = finish(0x64242b, 0, 0.39);",
        "const leather=finish(0xf5e4c6,0,.72);const quartz=finish(0xfffcf4,0,.24);frame=finish(0x17324b,.32,.4);",
      )
      .replace("0x38171b", "0xb69b73")
      .replace("0x553020", "0x152e49")
      .replace("0x906043", "0x203e5b")
      .replace("0xfff7eb", "0xeee8d9")
      .replace(
        "0.104, 0.076, 0.014, 48),\n      porcelain,",
        "0.104, 0.076, 0.014, 48),\n      walnut,",
      )
      .replace(
        "0.063, 0.052, 0.012, 36),\n      porcelain,",
        "0.063, 0.052, 0.012, 36),\n      walnut,",
      );
    const s = styled
      .replace("  points,", "  contour,points,")
      .replace(
        "export async function serviceCounter(",
        source("counter.ts.inc").replace(
          "function hotplate(",
          "export function hotplate(",
        ) + "\nexport async function serviceCounter(",
      );
    return replaceRange(
      replaceRange(
        replaceRange(
          s,
          "  // Transform the shared floor coordinates",
          "function ribbon(",
          "  await checkoutF(parent,loader,grinderUrl,registerUrl);\n}\n",
        ),
        '  if (station === "portion") return slidingFridge',
        "// Concept only.",
        "  await doughBench(parent,loader,station);\n}\n",
      ),
      "  const cabinet = new THREE.Group();",
      "// Half-bond",
      "  ovenStand(parent);\n}\n",
    );
  }
  if (id.endsWith("/workflow-simulator/bakery-assets.ts")) {
    const s = replaceRange(
      code,
      "      if (fitted)\n        prepLine(",
      "      else\n        root.add(scaleGltf.scene",
      "      if(fitted)hotplate(footprintGroup,hobSlot,pan);\n",
    );
    return (
      'import { hotplate } from "./fujii-furniture";\n' +
      s.replace(
        '    if (fitted && (item.id === "stage"',
        '    if(fitted && item.id==="cool"){root.visible=false;return root;}\n    if (fitted && (item.id === "stage"',
      )
    );
  }
  if (id.endsWith("/floor/bakery-room.ts"))
    return code.replace("Rear wet prep & wash alcove", "Rear coffee station");
  if (id.endsWith("/workflow-simulator/spatial/floor-plan-shell.ts"))
    return code.replace("decorGroup.add(terrace);", "terrace.visible=false;");
  if (id.endsWith("/workflow-simulator/simulator-state.ts"))
    return code.replace('labels: "auto"', 'labels: "off"');
  if (id.endsWith("/workflow-simulator/floor-plan-workspace.ts"))
    return code
      .replace(
        "map.set(id, { id, x: pose.x",
        'if(id==="hand-basin" && planId==="mukojima-fujii-102" && parsed.fujiiLayout!=="f3-basin") continue; map.set(id, { id, x: pose.x',
      )
      .replace('fujiiLayout: "layout-d"', 'fujiiLayout: "f3-basin"')
      .replace(
        'parsed.fujiiLayout !== "layout-d"',
        '!["f3-gate","f3-corner","f3-basin"].includes(parsed.fujiiLayout)',
      )
      .replace(
        "pantry:floor-plan-workspace:v1",
        "pantry:floor-plan-workspace:v1:f3-gate",
      );
  if (id.endsWith("/workflow-simulator/scene.ts"))
    return (
      code
        .replace(
          "    await Promise.all(stations.map(this.loadStation.bind(this)));",
          '    await Promise.all(stations.map(this.loadStation.bind(this))); if(this.life!=="disposed"&&!document.getElementById("fujii-f3-views"))mountStudy(this);',
        )
        .replace(
          "worker.root.visible = resource !== undefined;",
          "worker.root.visible = resource !== undefined && this.frame.time > 0;",
        )
        .replace(
          "    this.lighting.render(this.camera);",
          '    const overhead=this.customFloorShell?.root.getObjectByName("store-overhead-fixtures"); if(overhead)overhead.visible=false; this.scene.traverse(n=>{if(n.isLine)n.visible=false}); inspectOven(this);this.lighting.render(this.camera);',
        ) +
      "\n" +
      source("controls.ts.inc")
        .replace(
          "SINK_HOMES",
          JSON.stringify([geometry.sinkCorner, geometry.basinHome]),
        )
        .replace("OVEN_GAP_SERIES", source("gap-series.json")) +
      "\n" +
      source("terrace.ts.inc")
    );
}
const root = fileURLToPath(new URL("../../../apps/portal/", import.meta.url));
const server = await createServer({
  root,
  cacheDir: fileURLToPath(
    new URL("../../../output/fujii-f3-vite", import.meta.url),
  ),
  plugins: [{ name: "layout-f", enforce: "pre", transform }],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT ?? 3212),
    strictPort: true,
  },
});
await server.listen();
server.printUrls();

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
      source("./sink-placement.ts")
        .replace("DISHWASHER", JSON.stringify(geometry.dishwasher))
        .replace("WASH_SCREEN", JSON.stringify(geometry.washScreen))
    );
  }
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
      source("./layout.ts").replace("F_GEOMETRY", JSON.stringify(geometry)) +
        "\n",
    );
    return s.slice(0, s.lastIndexOf("const limits:"));
  }
  if (id.endsWith("/floor/appliance-catalogue.ts"))
    return code
      .replace(
        "import { fridge, counterPose",
        "import { contour, fridge, counterPose",
      )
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
        `x: ${geometry.prepX}, z: ${geometry.doughCentre}, rotY: Math.PI`,
      )
      .replace(
        "x: -1.736, z: 1.96, rotY: Math.PI",
        `x: contour.ovenX, z: contour.ovenZ, rotY: 0`,
      )
      .replace(
        "x: -0.93, z: -1.87, rotY: 0",
        `x: contour.ovenX, z: contour.ovenZ, rotY: 0`,
      )
      .replace(
        "halfWidth: 0.605,\n    halfDepth: 0.405",
        "halfWidth:.42,halfDepth:.40",
      )
      .replace("halfWidth: 0.965,", `halfWidth:${geometry.doughLength / 2},`)
      .replace("halfWidth: 1.195,", "halfWidth:.35,")
      .replace("halfDepth: 0.34,", "halfDepth:.48,");
  if (id.endsWith("/workflow-simulator/spatial/furniture-parts.ts")) {
    return code
      .replace(
        "Math.round(width / (indigo ? 0.092 : 0.1))",
        "Math.max(1, Math.round(width / (indigo ? 0.092 : 0.055)))",
      )
      .replace(
        "const stagger = row % 2;",
        "const stagger = indigo ? row % 2 : 0;",
      )
      .replace(
        "count * rows + Math.floor(rows / 2)",
        "count * rows + (indigo ? Math.floor(rows / 2) : 0)",
      )
      .replace("const joint = 0.004;", "const joint = indigo ? 0.004 : 0.003;")
      .replace("0.021, 2, 0.0025)", "0.021, 2, indigo ? 0.0025 : 0.0012)");
  }
  if (id.endsWith("/workflow-simulator/fujii-furniture.ts")) {
    const equipment = code
      .replaceAll("primaUrl", "nordicUrl")
      .replace(
        "victoria-arduino-e1-prima/victoria-arduino-e1-prima.glb",
        "la-marzocco-nordic-linea-mini/nordic.glb",
      );
    const styled = replaceRange(
      equipment,
      "    part(\n      group,\n      new THREE.CylinderGeometry(0.043, 0.043, 0.055, 32),",
      "    part(\n      group,\n      new THREE.CylinderGeometry(0.104",
      "    oakTable(group,x,walnut,brass,tableOak);\n",
    )
      .replace(
        "const leather = finish(0x64242b, 0, 0.39);",
        "const leather=finish(0xf5e4c6,0,.72);const tableOak=paleOak();tableOak.map.wrapS=tableOak.map.wrapT=THREE.RepeatWrapping;frame=finish(0x17324b,.32,.4);",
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
    const seating = styled
      .replace(
        "function fitBenchEnd(group: THREE.Group)",
        "function fitBenchEnd(group: THREE.Group, benchLength:number, benchEndSlope:number)",
      )
      .replace(
        "export function buildBanquette(",
        source("seats.ts") + "\nfunction seatRun(",
      )
      .replace(
        '  frame: THREE.Material,\n) {\n  const group = new THREE.Group();\n  group.name = "decor:decor-bench";',
        '  frame: THREE.Material, benchLength:number, seatPitch:number, FUJII_SEATS:number[], benchEndSlope:number,\n) {\n  const group = new THREE.Group();\n  group.name = "decor:decor-bench";',
      )
      .replace(
        "  fitBenchEnd(group);",
        "  fitBenchEnd(group,benchLength,benchEndSlope);",
      );
    const firstPart = seating.indexOf(
      "    part(\n      group,\n      new THREE.CylinderGeometry(0.15, 0.165",
    );
    const lastPart = seating.indexOf("  }\n  fitBenchEnd(group,", firstPart);
    if (firstPart < 0 || lastPart < 0)
      throw Error("Missing dining table assembly");
    const table = seating
      .slice(firstPart, lastPart)
      .replace(/\bx\b/g, "tableX");
    const offset =
      "    const tableX = FUJII_SEATS.length === 3 ? x - contour.entranceTableShift * (1 + x / seatPitch) / 2 : x;\n";
    const fittedSeats =
      seating.slice(0, firstPart) +
      offset +
      "    const firstTablePart = group.children.length;\n" +
      table +
      `    if (contour.layoutA && x === FUJII_SEATS[0]) {
        // The two rear tables and the first window table move toward the back.
        for (const part of group.children.slice(firstTablePart)) {
          part.position.x += 0.05 * Math.sin(pose.rotY);
          part.position.z -= 0.05 * Math.cos(pose.rotY);
        }
      }
` +
      seating.slice(lastPart);
    const s = fittedSeats
      .replace("  points,", "  contour,points,")
      .replace(
        "export async function serviceCounter(",
        source("diagonal.ts") +
          "\n" +
          source("layout-a.ts") +
          "\n" +
          source("gantry.ts") +
          "\n" +
          source("storage.ts") +
          "\n" +
          source("finishes.ts") +
          "\n" +
          source("counter.ts")
            .replace("E_CUT", String(geometry.cut))
            .replace("function hotplate(", "export function hotplate(") +
          "\nexport async function serviceCounter(",
      );
    const fitted = replaceRange(
      s,
      "  // Transform the shared floor coordinates",
      "function ribbon(",
      "  await checkoutD(parent,loader,grinderUrl,registerUrl); if(!contour.layoutA && !contour.diagonal && !contour.across)await gantryStudy(parent,loader);\n}\n",
    );
    return replaceRange(
      replaceRange(
        fitted.replace("h / 0.056", "h / 0.175"),
        '  if (station === "portion") return slidingFridge',
        "// Concept only.",
        "  await doughBench(parent,loader,station);\n}\n",
      ),
      "  const cabinet = new THREE.Group();",
      "const groutColor =",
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
    return code.replace("Rear wet prep & wash alcove", "Stove and oven");
  if (id.endsWith("/workflow-simulator/spatial/floor-plan-fixtures.ts"))
    return code.replace(
      "  shelf.position.set(x, 1.42, -0.15);",
      `
  // The proposed sink has two short shelves to leave a central floor bay.
  if (group.name === "fixture:prep-sink") {
    for (const piece of sink.getObjectsByProperty("isMesh",true)) {
      if (piece.name.startsWith("Undershelf_")) piece.visible=false;
    }
  }
  const rackBounds = new THREE.Box3().setFromObject(shelf,true);
  const fitWidth = 1.17 / (rackBounds.max.x-rackBounds.min.x);
  shelf.scale.x *= fitWidth;
  shelf.position.set(x - fitWidth * (rackBounds.max.x+rackBounds.min.x)/2, 1.42, -0.15);`,
    );
  if (id.endsWith("/workflow-simulator/spatial/floor-plan-shell.ts"))
    return (
      source("site.ts") +
      "\n" +
      code
        .replace(
          "const spec = BAKERY_FLOOR_PLANS[planId];",
          `$&
      const site = planId==="mukojima-fujii-102" && (surveyMode==="survey" || fittedA);`,
        )
        .replace(
          "polySlab.position.set(0, -0.092, 0);",
          "polySlab.position.set(0, -0.092-(site?stepDown:0), 0);",
        )
        .replace(
          "const w = Math.abs(zone.x1 - zone.x0);",
          "if(site && zone.kind!=='toilet')continue; const w = Math.abs(zone.x1 - zone.x0);",
        )
        .replace(
          "for (const wall of spec.walls) {",
          `if(site){
        root.userData.survey={fitted:fittedA,width:wetWidth,shift:counterShift,run:mainRun,return:returnWidth,drop:stepDown};
        siteFloor(root,spec);
        wainscotMat.color.setHex(0x555b60);
        wainscotMat.map=null;
        interiorWallMat.color.setHex(0xe4dcd0);
      }
      for (const wall of spec.walls) {`,
        )
        .replace(
          "if (design.showFurnishings) {",
          "if (fittedA || (!site && design.showFurnishings)) {",
        )
        .replace(
          "if (fujiiMats) {\n    for (const id of FUJII_SINKS)",
          "if (fujiiMats && (!site || fittedA)) {\n    for (const id of FUJII_SINKS)",
        )
        .replace('wall.id !== "wall-entry-jamb" &&', "")
        .replace(
          "wallGroup.add(innerMesh);",
          `wallGroup.add(innerMesh);
        if (wall.id === "wall-entry-jamb") {
          const entry = spec.doors.find(door => door.id === "door-front-entry");
          const bottom = entry.height + 0.016;
          const span = entry.width;
          const lintel = new THREE.BoxGeometry(span, h-bottom, wall.thickness);
          setTileCoordinates(lintel);
          const uv = lintel.getAttribute("uv");
          for (let i = 0; i < uv.count; i++) {
            uv.setXY(i, uv.getX(i) - (span+len)/2, uv.getY(i) + bottom/2);
          }
          const fill = new THREE.Mesh(lintel, fujiiMats.whiteTileMat);
          fill.position.set(-(span+len)/2, (bottom+h)/2, 0);
          wallGroup.add(fill);
          const top = new THREE.Mesh(new THREE.BoxGeometry(span,0.024,wall.thickness+0.02),fujiiMats.navyDarkMat);
          top.position.set(fill.position.x, h+0.012, 0);
          wallGroup.add(top);
        }`,
        )
        .replace(
          "if (!sinkCorner && side * slope * outward <= 0) continue;",
          `
      const entranceCorner = wall.id.startsWith("wall-sw-notch-") && other.id.startsWith("wall-sw-notch-");
      if (!sinkCorner && !entranceCorner && side * slope * outward <= 0) continue;`,
        )
        .replaceAll(
          "Math.min(0.76, h - 0.14)",
          "Math.min(" + geometry.panelHeight + ", h - 0.14)",
        )
        .replaceAll(
          "0.085 + wainscotHeight + 0.009",
          "0.085 + wainscotHeight + " + geometry.sillCap / 2,
        )
        .replace(
          /0\.018,(\s+)(?=0\.02,|wall\.thickness \+ 0\.022,)/g,
          geometry.sillCap + ",$1",
        )
        .replace(
          "if (!sillOnly && h >= 0.95)",
          'if (wall.id !== "wall-east-ne-solid" && !sillOnly && h >= 0.95)',
        )
        .replace(
          "buildFujiiMiteredCornerSpandrel(fujiiMats, interiorWallMat, plinthMat)",
          "buildFujiiMiteredCornerSpandrel(fujiiMats, wainscotMat, plinthMat)",
        )
        .replace(
          "wallGroup.add(dadoRail);",
          `
          // Keep the west rail only along the tiled kitchen wall.
          if (wall.id === "wall-west") {
            const end = ${geometry.frontZ};
            dadoRail.scale.x = (end - seg.z0) / dadoRail.geometry.parameters.width;
            dadoRail.position.x = (end - seg.z1) / 2;
          }
          if (!joint) wallGroup.add(dadoRail);
        `,
        )
        .replace(
          "h = 2.4 - (wall.exterior",
          "h = spec.ceilingHeight - (wall.exterior",
        )
        .replace(
          "fujiiMats ? 2.4 - 0.024",
          "fujiiMats ? spec.ceilingHeight - 0.024",
        )
        .replace(
          "enableShadowMeshes(root);",
          "if (fujiiMats && (!site || fittedA)) tileLowerWalls(root, wainscotMat); enableShadowMeshes(root);",
        )
        .replace(
          "buildBanquette, buildFujiiTerrace",
          "buildBanquette, sinkStorage, fitCafe, tileLowerWalls, buildFujiiTerrace",
        )
        .replace(
          "const sink = buildKitchenSink(workspace.getPose(planId, id), steelMat);",
          '$& if (id === "prep-sink") sinkStorage(sink);',
        )
        .replace(
          "buildBanquette(seatPose, brassMat, frameMat)",
          "buildBanquette(seatPose, brassMat, frameMat, wetEdge - counterShift)",
        )
        .replace(
          "decorGroup.add(terrace);",
          "if(!fittedA)fitCafe(decorGroup,wainscotMat,plinthMat,brassMat);",
        )
    );
  if (id.endsWith("/workflow-simulator/simulator-state.ts"))
    return code.replace('labels: "auto"', 'labels: "off"');
  if (id.endsWith("/workflow-simulator/floor-plan-workspace.ts"))
    return code
      .replace(
        "pantry:floor-plan-workspace:v1",
        "pantry:floor-plan-workspace:v1:fujii-new-d",
      )
      .replace(
        'fujiiLayout: "layout-d",',
        'fujiiLayout: "layout-d", prepSinkWidth: 1.2,',
      )
      .replace(
        "map.set(id, { id, x: pose.x",
        `if (planId === "mukojima-fujii-102" && id==="bake" && new URL(location.href).searchParams.get("gantry")==="line") continue;
        if (planId === "mukojima-fujii-102" && (id === "prep-sink" || id === "hand-basin")) {
          if (id === "prep-sink" && parsed.prepSinkWidth !== 1.2) continue;
          if (id === "hand-basin" && pose.x === 1.4 && pose.z === -1.286) continue;
          const washer = ${JSON.stringify(geometry.dishwasher)};
          const sink = getApplianceBox(planId, id, pose.x, pose.z, pose.rotY);
          if (sink.x1 > washer.x - washer.width / 2 - 0.0099 && sink.x0 < washer.x + washer.width / 2 + 0.0099 &&
              sink.z1 > washer.z - washer.depth / 2 && sink.z0 < washer.z - washer.depth / 2 + washer.openDepth) continue;
        }
        map.set(id, { id, x: pose.x`,
      );
  if (id.endsWith("/workflow-simulator/scene.ts"))
    return (
      code
        .replace(
          "    await Promise.all(stations.map(this.loadStation.bind(this)));",
          '    await Promise.all(stations.map(this.loadStation.bind(this))); if(this.life!=="disposed"&&!document.getElementById("layout-views"))mountStudy(this);',
        )
        .replace(
          "worker.root.visible = resource !== undefined;",
          "worker.root.visible = resource !== undefined && this.frame.time > 0;",
        )
        .replace(
          "    this.lighting.render(this.camera);",
          '    const overhead=this.customFloorShell?.root.getObjectByName("store-overhead-fixtures"); if(overhead)overhead.visible=false; if(this.customFloorShell?.root.userData.survey)showSite(this);else updateCafe(this); this.scene.traverse(n=>{if(n.isLine)n.visible=false}); inspectOven(this);this.lighting.render(this.camera);',
        ) +
      "\n" +
      source("parallel.ts") +
      "\n" +
      source("lift-view.ts") +
      "\n" +
      source("tray-cycle.ts") +
      "\n" +
      source("oven-cycle.ts") +
      "\n" +
      source("pit-transfer.ts") +
      "\n" +
      source("site-controls.ts") +
      "\n" +
      source("controls.ts")
        .replace("REGISTER_X", String(geometry.registerX))
        .replace(
          "SINK_HOMES",
          JSON.stringify([geometry.sinkCorner, geometry.basinHome]),
        )
        .replace("OVEN_GAP_SERIES", source("gap-series.json"))
    );
}
const root = fileURLToPath(new URL("../../../apps/portal/", import.meta.url));
const server = await createServer({
  root,
  cacheDir: fileURLToPath(
    new URL(
      process.env.PORT ? "./.cache-diagonal" : "./.cache",
      import.meta.url,
    ),
  ),
  plugins: [
    {
      name: "layout-d",
      enforce: "pre",
      transform,
      configureServer(server) {
        server.middlewares.use("/lift-results", (req, res) => {
          if (
            !/^\/((locking|ribbed)-(grooved|flat)-(50|100|200)-(3|6|9)|lateral4|depth02|depth05|depth10|depth20|yaw1)\.json$/.test(
              req.url,
            )
          )
            return res.writeHead(404).end();
          try {
            const data = source("lift-results" + req.url);
            res.setHeader("Content-Type", "application/json");
            res.end(data);
          } catch {
            res.writeHead(404).end();
          }
        });
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT || 3217),
    strictPort: true,
  },
});
await server.listen();
server.printUrls();

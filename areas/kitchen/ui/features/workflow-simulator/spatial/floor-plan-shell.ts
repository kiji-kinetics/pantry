import { addDukeGantry } from "./duke-gantry";
import { dukeKitchen, dukeSteel } from "./duke-kitchen";
import {
  createDukeScalaExteriorMaterials,
  buildDukeScalaExteriorContext,
} from "./duke-scala-exterior";
import {
  dukeCounter,
  dukeDining,
  dukeDoorHeaders,
  dukeFront,
  dukeOak,
  joinDukeWall,
  dukeWindowWall,
} from "./duke-scala";
import { buildBanquette, buildFujiiTerrace } from "../fujii-furniture";
import { extrudeFloorPolygon, planFootprint } from "./floor-plan-geometry";
import { splitWallByWindows } from "@kiji-kinetics/production-simulation/floor/architecture";
import * as THREE from "three";
import {
  BAKERY_FLOOR_PLANS,
  type BakeryFloorPlanId,
  type BakeryFloorPlanSpec,
} from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { type FloorPlanWorkspace } from "../floor-plan-workspace";
import {
  FUJII_SINKS,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import {
  getStoreInteriorDesign,
  type StoreInteriorDesign,
} from "../store-interior-design";
import {
  FloorPlanTextures,
  resolveWallColors,
  resolveFixtureColors,
  floorPbrRecipe,
  wetTilePbrRecipe,
  wallSurfacePbrRecipe,
  wainscotPbrRecipe,
} from "./floor-plan-materials";
import {
  bindIceBin,
  buildFloorPlanOpenings,
  updateOpeningVisuals,
} from "./floor-plan-openings-3d";
import {
  buildPlumbingFixtures,
  buildKitchenSink,
  buildFloorPlanStairs,
  buildOverheadLightingAndHood,
  buildCustomerBenchMesh,
  buildPastryVitrineMesh,
  buildPlanterMesh,
  buildExteriorStorefrontThreshold,
} from "./floor-plan-fixtures";
import {
  buildFujiiCutawayExteriorContext,
  buildFujiiMiteredCornerSpandrel,
  createFujiiExteriorMaterials,
  captureFujiiStreet,
  isFujiiWhiteTileWall,
  setTileCoordinates,
  wallOutwardLocalZSign,
} from "./fujii-exterior";
import { enableShadowMeshes } from "../../scene/shadow-meshes";

// The two wall runs share a centre-line endpoint. Cut every layer on the
// same bisector, including the cap and the interior trim.
function joinFujiiWalls(
  group: THREE.Group,
  wall: BakeryFloorPlanSpec["walls"][number],
  walls: BakeryFloorPlanSpec["walls"],
  outward: number,
) {
  const length = Math.hypot(wall.x1 - wall.x0, wall.z1 - wall.z0);
  const ux = (wall.x1 - wall.x0) / length;
  const uz = (wall.z1 - wall.z0) / length;
  for (const other of walls) {
    if (!other.exterior || other === wall || other.height !== wall.height)
      continue;
    for (const side of [-1, 1]) {
      const x = side < 0 ? wall.x0 : wall.x1;
      const z = side < 0 ? wall.z0 : wall.z1;
      const startsHere = other.x0 === x && other.z0 === z;
      if (!startsHere && (other.x1 !== x || other.z1 !== z)) continue;
      const dx = (startsHere ? other.x1 : other.x0) - x;
      const dz = (startsHere ? other.z1 : other.z0) - z;
      const cross = ux * dz - uz * dx;
      if (Math.abs(cross) < 1e-6) continue;
      const slope = (ux * dx + uz * dz - side * Math.hypot(dx, dz)) / cross;
      // The entrance has separate returns. The sink corner needs both ends
      // cut on the same plane, including the plaster, trim and cap.
      const sinkCorner =
        (wall.id === "wall-ne-stairs" && other.id === "wall-east-upper") ||
        (wall.id === "wall-east-upper" && other.id === "wall-ne-stairs");
      if (!sinkCorner && side * slope * outward <= 0) continue;
      for (const mesh of group.children) {
        if (
          !(mesh instanceof THREE.Mesh) ||
          !(mesh.geometry instanceof THREE.BoxGeometry)
        )
          continue;
        const vertices = mesh.geometry.getAttribute("position");
        for (let i = 0; i < vertices.count; i++) {
          if (vertices.getX(i) * side <= 0) continue;
          const depth = mesh.position.z + vertices.getZ(i);
          const cut = (side * length) / 2 + slope * depth;
          vertices.setX(i, cut - mesh.position.x);
        }
        mesh.geometry.computeVertexNormals();
      }
    }
  }
}

function buildPolygonPrismGeometry(
  polygon: readonly (readonly [number, number])[],
  height: number,
  x0: number,
  z0: number,
  width: number,
  depth: number,
): THREE.BufferGeometry {
  const geometry = extrudeFloorPolygon(polygon, height);
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (pos !== undefined && uv !== undefined && width > 1e-4 && depth > 1e-4) {
    for (let i = 0; i < pos.count; i += 1) {
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      uv.setXY(i, (px - x0) / width, (pz - z0) / depth);
    }
    uv.needsUpdate = true;
  }
  return geometry;
}

export function createFloorPlanShell(
  planId: BakeryFloorPlanId,
  ovenId: "bake" | "station-oven",
  workspace: FloorPlanWorkspace,
  options: Readonly<{
    renderer?: THREE.WebGLRenderer;
    fullHeightWalls?: boolean;
    design?: StoreInteriorDesign;
    onVisualLoaded?: () => void;
  }> = {},
): FloorPlanShell {
  const spec = BAKERY_FLOOR_PLANS[planId];
  const duke = spec.id === "nihonbashi-duke-scala";
  const design = options.design ?? getStoreInteriorDesign();
  const textures = new FloorPlanTextures();
  const root = new THREE.Group();
  root.name = `floor-plan-shell:${spec.id}`;

  const wallPalette = resolveWallColors(design.wallMaterial);
  const fixturePalette = resolveFixtureColors(design.fixtureFinish);

  // 1. Base architectural sub-slab with chamfered dark plinth border
  const slabMat = new THREE.MeshStandardMaterial({
    color: wallPalette.plinthColor,
    roughness: 0.85,
    metalness: 0.08,
  });
  if (spec.polygon !== undefined && spec.polygon.length >= 3) {
    const slabGeo = buildPolygonPrismGeometry(
      spec.polygon,
      0.08,
      -spec.width * 0.5,
      -spec.depth * 0.5,
      spec.width,
      spec.depth,
    );
    const polySlab = new THREE.Mesh(slabGeo, slabMat);
    polySlab.position.set(0, -0.092, 0);
    polySlab.receiveShadow = true;
    root.add(polySlab);
  } else if ((spec.voids?.length ?? 0) > 0) {
    for (const zone of spec.zones) {
      const zw = Math.abs(zone.x1 - zone.x0);
      const zd = Math.abs(zone.z1 - zone.z0);
      const zoneSlab = new THREE.Mesh(
        new THREE.BoxGeometry(zw + 0.24, 0.08, zd + 0.24),
        slabMat,
      );
      zoneSlab.position.set(
        (zone.x0 + zone.x1) * 0.5,
        -0.052,
        (zone.z0 + zone.z1) * 0.5,
      );
      zoneSlab.receiveShadow = true;
      root.add(zoneSlab);
    }
  } else {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.28, 0.08, spec.depth + 0.28),
      slabMat,
    );
    slab.position.set(0, -0.052, 0);
    slab.receiveShadow = true;
    root.add(slab);
  }

  // 2. Textured floor zones with brass threshold strips between zones
  const brassMat = new THREE.MeshStandardMaterial({
    color: fixturePalette.accentBrassColor,
    roughness: 0.25,
    metalness: 0.85,
    envMapIntensity: 1.35,
  });

  for (const zone of spec.zones) {
    const w = Math.abs(zone.x1 - zone.x0);
    const d = Math.abs(zone.z1 - zone.z0);
    const cx = (zone.x0 + zone.x1) * 0.5;
    const cz = (zone.z0 + zone.z1) * 0.5;

    const pbr =
      zone.kind === "main"
        ? textures.createPbr(
            `floor:${design.floorMaterial}`,
            design.floorMaterial === "wide-oak" ? 0.5 : 0.75,
            w,
            d,
            floorPbrRecipe(design.floorMaterial),
          )
        : textures.createPbr(
            `wet:${zone.kind}`,
            1.1,
            w,
            d,
            wetTilePbrRecipe(zone.kind),
          );

    const isPolishedStone =
      zone.kind === "main" &&
      (design.floorMaterial === "porcelain-terrazzo" ||
        design.floorMaterial === "terrazzo-stone" ||
        design.floorMaterial === "limestone-checker");
    const isWoodFloor =
      zone.kind === "main" && design.floorMaterial === "herringbone-oak";
    const floorRoughness =
      zone.kind === "main"
        ? isPolishedStone
          ? 0.34
          : isWoodFloor
            ? 0.48
            : 0.58
        : 0.46;
    const floorClearcoat =
      zone.kind === "main"
        ? isPolishedStone
          ? 0.44
          : isWoodFloor
            ? 0.34
            : 0.16
        : 0.38;
    const floorClearcoatRoughness =
      zone.kind === "main" ? (isPolishedStone ? 0.16 : 0.26) : 0.2;
    const floorNormalScale =
      zone.kind === "main" ? (isPolishedStone ? 0.36 : 0.54) : 0.52;

    const zoneMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(floorNormalScale, floorNormalScale),
      roughnessMap: pbr.roughnessMap,
      roughness: pbr.roughnessMap !== null ? 1.0 : floorRoughness,
      metalness: 0.04,
      clearcoat: floorClearcoat,
      clearcoatRoughness: floorClearcoatRoughness,
      reflectivity: 0.64,
      envMapIntensity: 1.15,
    });
    const mesh =
      zone.polygon !== undefined && zone.polygon.length >= 3
        ? new THREE.Mesh(
            buildPolygonPrismGeometry(
              zone.polygon,
              0.022,
              Math.min(zone.x0, zone.x1),
              Math.min(zone.z0, zone.z1),
              w,
              d,
            ),
            zoneMat,
          )
        : new THREE.Mesh(
            new THREE.BoxGeometry(w - 0.008, 0.022, d - 0.008),
            zoneMat,
          );
    if (zone.polygon !== undefined && zone.polygon.length >= 3) {
      mesh.position.set(0, -0.017, 0);
    } else {
      mesh.position.set(cx, -0.006, cz);
    }
    mesh.receiveShadow = true;
    mesh.name = `zone:${zone.id}`;
    root.add(mesh);

    // Brass transition threshold along the front edge of wet/corridor zones
    if (zone.kind === "wet" && !duke) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.04, 0.006, 0.022),
        brassMat,
      );
      strip.position.set(cx, 0.006, Math.max(zone.z0, zone.z1));
      root.add(strip);
    }
  }

  // 3. Walls with baseboard plinth, wainscot dado panel, and cutaway cap rail
  const wallPbr = textures.createPbr(
    `wall-surface:${design.wallMaterial}`,
    0.65,
    3.2,
    2.2,
    wallSurfacePbrRecipe(design.wallMaterial),
  );
  const wainscotPbr = textures.createPbr(
    `wainscot:${design.wallMaterial}`,
    1.2,
    2.4,
    0.8,
    wainscotPbrRecipe(design.wallMaterial),
  );
  const exteriorWallMat = new THREE.MeshStandardMaterial({
    color: wallPalette.exteriorColor,
    map: wallPbr.map,
    normalMap: wallPbr.normalMap,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughnessMap: wallPbr.roughnessMap,
    roughness: wallPbr.roughnessMap !== null ? 1.0 : wallPalette.roughness,
    metalness: 0.02,
  });
  const interiorWallMat = new THREE.MeshStandardMaterial({
    color: wallPalette.interiorColor,
    map: wallPbr.map,
    normalMap: wallPbr.normalMap,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughnessMap: wallPbr.roughnessMap,
    roughness: wallPbr.roughnessMap !== null ? 1.0 : wallPalette.roughness,
    metalness: 0.02,
  });
  const wainscotMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: wainscotPbr.map,
    normalMap: wainscotPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: wainscotPbr.roughnessMap,
    roughness: wainscotPbr.roughnessMap !== null ? 1.0 : 0.44,
    metalness: 0.05,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    envMapIntensity: 1.1,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: wallPalette.plinthColor,
    roughness: 0.56,
    metalness: 0.2,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: wallPalette.capColor,
    roughness: 0.44,
    metalness: 0.16,
  });
  const panelTop = duke
    ? spec.walls.find((wall) => wall.id === "counter-long")?.height
    : undefined;
  const diningWindow = duke
    ? spec.windows.find((win) => win.id === "window-east")
    : undefined;
  const oak = duke ? dukeOak(textures) : null;
  const dukeMats = duke ? createDukeScalaExteriorMaterials(textures) : null;
  const fujiiMats =
    spec.id === "mukojima-fujii-102"
      ? createFujiiExteriorMaterials(textures)
      : null;

  for (const wall of spec.walls) {
    if (duke && wall.id.startsWith("counter-")) continue;
    if (wall.id.startsWith("glass-oven-")) continue;
    const highWindow = wall.id === "wall-east" ? diningWindow : undefined;
    const subSegments = splitWallByWindows(
      wall,
      highWindow ? [] : spec.windows,
    );
    for (let subIdx = 0; subIdx < subSegments.length; subIdx += 1) {
      const seg = subSegments[subIdx]!;
      const dx = seg.x1 - seg.x0;
      const dz = seg.z1 - seg.z0;
      const len = Math.hypot(dx, dz);
      if (len < 1e-3) continue;

      const isRearOrInteriorBackdrop =
        !wall.exterior ||
        (Math.abs(dz) <= Math.max(0.05, Math.abs(dx) * 0.25) &&
          (seg.z0 + seg.z1) * 0.5 < -1.1);
      const effectiveWallMode =
        options.fullHeightWalls === true ? "full" : design.wallHeightMode;

      const sillOnly = seg.kind === "sill";
      let h = seg.kind === "sill" ? seg.sillHeight : seg.height;
      if (!sillOnly) {
        if (effectiveWallMode === "full") {
          h = wall.height * (spec.ceilingHeight / spec.cutawayWallHeight);
        } else if (
          duke &&
          effectiveWallMode === "smart-cutaway" &&
          (wall.id === "wall-west" || wall.id === "wall-north")
        ) {
          h = 2.45;
        } else if (
          fujiiMats &&
          effectiveWallMode === "smart-cutaway" &&
          wall.id !== "wall-entry-jamb" &&
          wall.height >= 1
        ) {
          h = 2.4 - (wall.exterior ? 0.024 : 0.022);
        } else if (
          effectiveWallMode === "smart-cutaway" &&
          isRearOrInteriorBackdrop &&
          wall.height >= 1.0
        ) {
          h = Math.min(spec.ceilingHeight, 2.35);
        } else if (wall.height >= 1.0) {
          h = 1.28;
        }
      }

      const wallGroup = new THREE.Group();
      wallGroup.name = `wall:${wall.id}:${subIdx}`;
      wallGroup.position.set(
        (seg.x0 + seg.x1) * 0.5,
        0,
        (seg.z0 + seg.z1) * 0.5,
      );
      wallGroup.rotation.y = -Math.atan2(dz, dx);
      if (fujiiMats !== null && wall.exterior && spec.polygon !== undefined) {
        if (
          wall.id === "wall-south-storefront" ||
          wall.id === "wall-east-storefront"
        ) {
          continue;
        }
        const outSign = wallOutwardLocalZSign(
          seg.x0,
          seg.z0,
          seg.x1,
          seg.z1,
          spec.polygon,
        );
        const halfThick = wall.thickness * 0.5;
        const isWhiteTile = isFujiiWhiteTileWall(wall.id);
        const outerGeo = new THREE.BoxGeometry(len, h, halfThick + 0.004);
        if (isWhiteTile) setTileCoordinates(outerGeo);
        const outerMesh = new THREE.Mesh(
          outerGeo,
          isWhiteTile ? fujiiMats.whiteTileMat : fujiiMats.navyRcMat,
        );
        outerMesh.position.set(0, h * 0.5, outSign * (halfThick * 0.5));
        outerMesh.castShadow = true;
        outerMesh.receiveShadow = true;
        wallGroup.add(outerMesh);

        // At the recessed entrance the two interior faces meet beyond the
        // wall centre lines. Extend each finish to its matching outside edge.
        const across = wall.id === "wall-sw-notch-h";
        const back = wall.id === "wall-sw-notch-v";
        const joint = across || back;
        const extra = joint ? halfThick : 0;
        const shift = across ? 0.5 : -0.5;
        const innerMesh = new THREE.Mesh(
          new THREE.BoxGeometry(len + extra, h, halfThick),
          interiorWallMat,
        );
        innerMesh.position.set(
          extra * shift,
          h * 0.5,
          -outSign * (halfThick * 0.5),
        );
        innerMesh.castShadow = true;
        innerMesh.receiveShadow = true;
        wallGroup.add(innerMesh);

        if (h >= 0.25) {
          const innerPlinth = new THREE.Mesh(
            new THREE.BoxGeometry(
              len + extra + (joint ? 0.013 : 0.004),
              0.08,
              0.014,
            ),
            plinthMat,
          );
          innerPlinth.position.set(
            shift * (extra + (joint ? 0.013 : 0)),
            0.04,
            -outSign * (halfThick + 0.006),
          );
          wallGroup.add(innerPlinth);
        }

        if (!sillOnly && h >= 0.95) {
          const wainscotHeight = Math.min(0.76, h - 0.14);
          const wainscot = new THREE.Mesh(
            new THREE.BoxGeometry(
              joint ? len + extra + 0.011 : Math.max(0.04, len - 0.02),
              wainscotHeight,
              0.012,
            ),
            wainscotMat,
          );
          wainscot.position.set(
            joint ? shift * (extra + 0.011) : 0,
            0.085 + wainscotHeight * 0.5,
            -outSign * (halfThick + 0.005),
          );
          wallGroup.add(wainscot);

          const dadoRail = new THREE.Mesh(
            new THREE.BoxGeometry(
              joint ? len + extra + 0.019 : Math.max(0.04, len - 0.01),
              0.018,
              0.02,
            ),
            brassMat,
          );
          dadoRail.position.set(
            joint ? shift * (extra + 0.019) : 0,
            0.085 + wainscotHeight + 0.009,
            -outSign * (halfThick + 0.009),
          );
          wallGroup.add(dadoRail);
        }

        if (h >= 0.12 && (sillOnly || effectiveWallMode !== "full")) {
          const capExtension = joint ? shift * (wall.thickness + 0.02) : 0;
          const cap = new THREE.Mesh(
            new THREE.BoxGeometry(
              len + (joint ? capExtension : 0.008),
              0.024,
              wall.thickness + 0.02,
            ),
            fujiiMats.navyDarkMat,
          );
          cap.position.set(capExtension * shift, h + 0.012, 0);
          wallGroup.add(cap);
        }

        if (subSegments.length === 1)
          joinFujiiWalls(wallGroup, wall, spec.walls, outSign);
        root.add(wallGroup);
        continue;
      }

      if (highWindow) h = highWindow.sillHeight;
      const storefrontOak =
        sillOnly && wall.id === "wall-south-storefront" ? oak : null;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(len, h, wall.thickness),
        storefrontOak ?? (wall.exterior ? exteriorWallMat : interiorWallMat),
      );
      mesh.position.y = h * 0.5;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      wallGroup.add(mesh);

      // Baseboard plinth
      if (h >= 0.25) {
        const plinth = new THREE.Mesh(
          new THREE.BoxGeometry(len + 0.004, 0.08, wall.thickness + 0.014),
          plinthMat,
        );
        plinth.position.y = 0.04;
        wallGroup.add(plinth);
      }

      // Interior timber/boiserie wainscot on full wall sections (never over windows)
      if ((!sillOnly || duke) && h >= 0.95) {
        const base = duke ? 0.08 : 0.085;
        const wainscotHeight = Math.min((panelTop ?? 0.845) - base, h - 0.14);
        const wainscot = new THREE.Mesh(
          new THREE.BoxGeometry(
            Math.max(0.04, len - 0.02),
            wainscotHeight,
            wall.thickness + 0.012,
          ),
          wainscotMat,
        );
        if (diningWindow) {
          // Use the same slat spacing on short returns and long walls.
          const uv = wainscot.geometry.getAttribute("uv");
          const repeats = len / (diningWindow.z1 - diningWindow.z0);
          for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeats);
        }
        wainscot.position.y = base + wainscotHeight * 0.5;
        wallGroup.add(wainscot);

        if (!duke) {
          const dadoRail = new THREE.Mesh(
            new THREE.BoxGeometry(
              Math.max(0.04, len - 0.01),
              0.018,
              wall.thickness + 0.022,
            ),
            brassMat,
          );
          dadoRail.position.y = base + wainscotHeight + 0.009;
          wallGroup.add(dadoRail);
        }
      }

      // Architectural top cap rail on cutaway walls and window sills
      if (
        !highWindow &&
        h >= 0.12 &&
        (sillOnly || effectiveWallMode !== "full")
      ) {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(len + 0.008, 0.022, wall.thickness + 0.018),
          storefrontOak ?? capMat,
        );
        cap.position.y = h + 0.011;
        wallGroup.add(cap);
      }

      if (duke) joinDukeWall(wallGroup, wall, spec);
      if (highWindow)
        dukeWindowWall(
          wallGroup,
          wall,
          highWindow,
          effectiveWallMode === "full"
            ? spec.ceilingHeight
            : highWindow.headHeight,
          exteriorWallMat,
          capMat,
        );
      root.add(wallGroup);
    }
  }
  if (fujiiMats !== null) {
    root.add(
      buildFujiiMiteredCornerSpandrel(fujiiMats, interiorWallMat, plinthMat),
    );
  }

  // 4. Structural RC columns & pilasters with timber/stone collar and plinth
  const columnMat = new THREE.MeshStandardMaterial({
    color: wallPalette.columnColor,
    roughness: 0.62,
    metalness: 0.08,
  });
  for (const col of spec.columns) {
    const w = Math.abs(col.x1 - col.x0);
    const d = Math.abs(col.z1 - col.z0);
    const cx = (col.x0 + col.x1) * 0.5;
    const cz = (col.z0 + col.z1) * 0.5;
    const effectiveWallMode =
      options.fullHeightWalls === true ? "full" : design.wallHeightMode;
    const isEntryPier = fujiiMats !== null && col.id === "column-sw-pier";
    const h =
      effectiveWallMode === "full" || isEntryPier
        ? spec.ceilingHeight
        : effectiveWallMode === "smart-cutaway"
          ? cz < 0
            ? Math.min(spec.ceilingHeight, fujiiMats ? 2.4 - 0.024 : 2.35)
            : 2.25
          : 1.28;

    const colGroup = new THREE.Group();
    colGroup.name = `column:${col.id}`;
    colGroup.position.set(cx, 0, cz);

    const geometry = new THREE.BoxGeometry(w, h, d);
    let finish = columnMat;
    if (dukeMats) {
      setTileCoordinates(geometry, 0.5);
      finish = dukeMats.stoneTileMat;
    }
    if (isEntryPier) {
      setTileCoordinates(geometry);
      finish = fujiiMats.whiteTileMat;
    }
    const mesh = new THREE.Mesh(geometry, finish);
    mesh.position.y = h * 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    colGroup.add(mesh);

    const colPlinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.02, 0.09, d + 0.02),
      plinthMat,
    );
    colPlinth.position.y = 0.045;
    colGroup.add(colPlinth);

    const colCap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.018, 0.024, d + 0.018),
      capMat,
    );
    colCap.position.y = h + 0.012;
    colGroup.add(colCap);

    root.add(colGroup);
  }

  // 5. Glass storefronts and windows with transom bar & brass/steel mullions
  const frameMat = new THREE.MeshStandardMaterial({
    color: fixturePalette.frameColor,
    roughness: fixturePalette.frameRoughness,
    metalness: fixturePalette.frameMetalness,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff3fb,
    transparent: true,
    opacity: 0.26,
    roughness: 0.04,
    metalness: 0.06,
    ior: 1.52,
    reflectivity: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.65,
    depthWrite: false,
  });

  if (dukeMats && oak) {
    if (
      design.preset === "custom" &&
      design.wallMaterial === "limewash-hinoki"
    ) {
      wainscotMat.color.setHex(0x294869);
      wainscotMat.map = null;
      wainscotMat.normalMap = null;
      wainscotMat.roughnessMap = null;
      wainscotMat.roughness = 0.78;
      wainscotMat.clearcoat = 0;
      wainscotMat.metalness = 0;
      capMat.color.setHex(0x284866);
    }
    frameMat.color.setHex(0xffffff);
    frameMat.map = oak.map;
    frameMat.metalness = 0.06;
    root.add(dukeCounter(spec, design.showFurnishings, oak));
  }
  const openings = buildFloorPlanOpenings(
    spec,
    frameMat,
    glassMat,
    brassMat,
    fixturePalette.doorLeafColor,
  );
  root.add(openings.root);

  // Storefront natural daylight fill entering through the primary glazing
  const storefrontWindow = spec.windows[0];
  const daylightX =
    storefrontWindow !== undefined
      ? (storefrontWindow.x0 + storefrontWindow.x1) * 0.5
      : 0;
  const daylightZ =
    storefrontWindow !== undefined
      ? (storefrontWindow.z0 + storefrontWindow.z1) * 0.5 - 0.18
      : spec.depth * 0.44;
  const storefrontDaylight = new THREE.PointLight(
    0xdff1ff,
    0.28,
    Math.max(spec.width, spec.depth) * 0.95,
    2.0,
  );
  storefrontDaylight.name = "storefront-daylight-fill";
  if (duke) {
    storefrontDaylight.position.set(-0.6, 2.36, spec.depth / 2 + 0.615);
    storefrontDaylight.color.setHex(0xffebd3);
    storefrontDaylight.intensity = 10;
    storefrontDaylight.decay = 1.7;
    storefrontDaylight.distance = 7;
  } else {
    storefrontDaylight.position.set(daylightX, 1.48, daylightZ);
  }
  root.add(storefrontDaylight);

  const fixtures = buildPlumbingFixtures(
    spec,
    textures,
    plinthMat,
    brassMat,
    columnMat,
    bindIceBin.bind(null, openings.bindings, workspace),
  );
  root.add(fixtures.root);
  const { steelMat, basinMat, ceramicMat } = fixtures;
  const hoodSteel = duke ? dukeSteel(textures) : steelMat;

  if ((spec.stairs?.length ?? 0) > 0) {
    const stairEffectiveMode =
      options.fullHeightWalls === true ? "full" : design.wallHeightMode;
    const stairMaxRise =
      stairEffectiveMode === "full"
        ? spec.ceilingHeight - 0.15
        : stairEffectiveMode === "smart-cutaway"
          ? 1.72
          : 1.24;
    root.add(
      buildFloorPlanStairs(
        spec,
        stairMaxRise,
        columnMat,
        wainscotMat,
        brassMat,
        frameMat,
      ),
    );
  }

  // 7b. Exterior street-front sidewalk apron, granite curb, welcome mat & planters
  const effectiveWallHeightMode =
    options.fullHeightWalls === true ? "full" : design.wallHeightMode;
  if (dukeMats) {
    if (effectiveWallHeightMode === "full") {
      dukeDoorHeaders(root, spec, exteriorWallMat, interiorWallMat);
    }
    if (oak && effectiveWallHeightMode !== "cutaway")
      root.add(dukeKitchen(textures, oak, hoodSteel));
    root.add(
      buildDukeScalaExteriorContext(
        spec,
        dukeMats,
        brassMat,
        effectiveWallHeightMode,
      ),
      dukeFront(spec, frameMat, glassMat, effectiveWallHeightMode === "full"),
    );
  } else if (fujiiMats) {
    root.add(
      buildFujiiCutawayExteriorContext(
        spec,
        fujiiMats,
        brassMat,
        effectiveWallHeightMode,
      ),
    );
  } else {
    root.add(
      buildExteriorStorefrontThreshold(
        spec,
        textures,
        plinthMat,
        brassMat,
        wainscotMat,
        ceramicMat,
      ),
    );
  }

  // 8. Overhead lighting fixtures & stainless canopy ventilation hood
  const overhead = buildOverheadLightingAndHood(
    spec,
    design.lightingStyle,
    duke && design.showGantry,
    brassMat,
    frameMat,
    hoodSteel,
    basinMat,
    workspace.getPose(planId, ovenId),
  );
  if (duke && design.showGantry) {
    addDukeGantry(root, options.onVisualLoaded);
  }
  root.add(overhead.root);

  // 9. Draggable interior furnishings (customer bench, pastry vitrine, planter)
  const furnishings = new Map<ApplianceId, THREE.Group>();
  if (design.showFurnishings) {
    const decorGroup = new THREE.Group();
    decorGroup.name = "store-furnishings";
    const seatPose = workspace.getPose(planId, "decor-bench");
    if (oak) {
      furnishings.set("decor-bench", dukeDining(seatPose, oak));
    } else if (fujiiMats) {
      const terrace = buildFujiiTerrace();
      terrace.visible = workspace.getFujiiOptions().showTerrace;
      decorGroup.add(terrace);
      furnishings.set(
        "decor-bench",
        buildBanquette(seatPose, brassMat, frameMat),
      );
    } else {
      furnishings.set(
        "decor-bench",
        buildCustomerBenchMesh(seatPose, wainscotMat, brassMat, frameMat),
      );
      furnishings.set(
        "decor-vitrine",
        buildPastryVitrineMesh(
          workspace.getPose(planId, "decor-vitrine"),
          wainscotMat,
          brassMat,
          glassMat,
          textures,
        ),
      );
      furnishings.set(
        "decor-planter",
        buildPlanterMesh(
          workspace.getPose(planId, "decor-planter"),
          ceramicMat,
          brassMat,
        ),
      );
    }
    for (const node of furnishings.values()) decorGroup.add(node);
    root.add(decorGroup);
  }

  if (fujiiMats) {
    for (const id of FUJII_SINKS) {
      const sink = buildKitchenSink(workspace.getPose(planId, id), steelMat);
      furnishings.set(id, sink);
      root.add(sink);
    }
  }
  enableShadowMeshes(root);

  const reflection =
    fujiiMats !== null && effectiveWallHeightMode === "full" && options.renderer
      ? captureFujiiStreet(root, options.renderer)
      : null;
  const shell = new FloorPlanShell(
    root,
    spec.id,
    ovenId,
    workspace,
    textures,
    openings.bindings,
    furnishings,
    overhead.hood,
    reflection,
  );
  shell.syncOpenings();
  return shell;
}

export class FloorPlanShell {
  constructor(
    readonly root: THREE.Group,
    readonly planId: BakeryFloorPlanId,
    private readonly ovenId: "bake" | "station-oven",
    private readonly workspace: FloorPlanWorkspace,
    private readonly textures: FloorPlanTextures,
    private readonly openings: Parameters<typeof updateOpeningVisuals>[0],
    private readonly furnishings: ReadonlyMap<ApplianceId, THREE.Group>,
    private readonly hood: THREE.Group,
    private readonly reflection: THREE.WebGLCubeRenderTarget | null,
  ) {}

  furnishingOutline(id: ApplianceId) {
    const model = this.furnishings.get(id);
    if (!model) return null;
    model.updateWorldMatrix(true, true);
    return {
      bounds: new THREE.Box3().setFromObject(model),
      footprint: planFootprint([model]),
    };
  }

  syncOpenings(): void {
    updateOpeningVisuals(this.openings, this.workspace);
  }

  syncPlacements(): void {
    const terrace = this.root.getObjectByName("fujii-terrace");
    if (terrace) terrace.visible = this.workspace.getFujiiOptions().showTerrace;
    for (const [id, node] of this.furnishings) {
      const pose = this.workspace.getPose(this.planId, id);
      node.position.set(pose.x, 0, pose.z);
      node.rotation.y = pose.rotY;
    }
    const oven = this.workspace.getPose(this.planId, this.ovenId);
    this.hood.position.x = oven.x;
    this.hood.position.z = oven.z;
    this.hood.rotation.y = oven.rotY;
  }

  syncVitrineStock(
    loosePieces: number,
    ballotinBoxes: number,
    counter: THREE.Group | undefined,
  ): void {
    const vitrine =
      this.furnishings.get("decor-vitrine") ??
      counter?.getObjectByName("decor:decor-vitrine");
    if (vitrine === undefined) return;
    vitrine.traverse(updateVitrineNode.bind(null, loosePieces, ballotinBoxes));
  }

  dispose(): void {
    this.root.userData.disposed = true;
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const skeletons = new Set<THREE.Skeleton>();
    const extraTextures = new Set<THREE.Texture>();
    for (const node of this.root.getObjectsByProperty("isObject3D", true)) {
      if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
      if (!(node instanceof THREE.Mesh || node instanceof THREE.Line)) continue;
      geometries.add(node.geometry);
      for (const material of Array.isArray(node.material)
        ? node.material
        : [node.material]) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) extraTextures.add(value);
        }
      }
    }
    for (const skeleton of skeletons) skeleton.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    if (this.reflection) {
      extraTextures.delete(this.reflection.texture);
      this.reflection.dispose();
    }
    this.textures.dispose(extraTextures);
    this.root.removeFromParent();
  }
}

function updateVitrineNode(
  loosePieces: number,
  ballotinBoxes: number,
  node: THREE.Object3D,
): void {
  const looseIndex = node.userData.vitrineLooseIndex;
  if (typeof looseIndex === "number") node.visible = looseIndex < loosePieces;
  const boxIndex = node.userData.vitrineBallotinIndex;
  if (typeof boxIndex === "number") node.visible = boxIndex < ballotinBoxes;
}

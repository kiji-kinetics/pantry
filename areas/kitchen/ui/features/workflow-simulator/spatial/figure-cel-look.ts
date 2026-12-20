import * as THREE from "three";

/**
 * The drawn look of a figure: two cel tones with painted accents, one ink line
 * round each part, and a painted face.
 *
 * A figure file names its materials (`mat_skin`, `mat_face`, `mat_face_blink`,
 * `mat_ink`, …) and gives each mesh the width of its ink line as the glTF extra
 * `outline` (metres, 0 for none) and, when the line is not ink-coloured, its
 * colour as `outline_color`. Hair in a new colour gets a line in that colour
 * (`hairLineColor`). The look does not depend on the lights of the scene: a
 * figure has the same colours in each scene and at each time of day.
 */

/** Toward the light of the drawn look, in world space. */
const CEL_LIGHT = new THREE.Vector3(-0.6, 0.65, 0.46).normalize();
/** The shadow tone of a colour is the colour times a warm tint. Skin has a lighter one. */
const CLOTH_SHADE = new THREE.Color("#D3B5A5");
const SKIN_SHADE = new THREE.Color("#ECC3B1");
const INK_COLOR = "#4A362B";
const DEFAULT_INK_WIDTH_M = 0.0028;
/** Where the shadow starts, as the cosine between surface and light. Skin keeps its light tone longer. */
const SKIN_STEP = -0.5;
const CLOTH_STEP = 0.2;
/** The line of the hair is its shadow tone, this much darker. */
const HAIR_LINE_SHARE = 0.96;

export type FigureTints = Readonly<{
  accent: THREE.ColorRepresentation;
  jacket?: THREE.ColorRepresentation;
  trim?: THREE.ColorRepresentation;
  /** Hair in place of the hair of the file. */
  hair?: THREE.ColorRepresentation;
}>;

/**
 * The colour of the ink line of hair: the hair in its shadow tone, a little
 * darker. The figure build draws the line of the hair of a file in the same
 * way (in sRGB), so hair in a new colour keeps the soft lines of the file.
 */
function hairLineColor(hair: THREE.ColorRepresentation): string {
  const own = new THREE.Color(hair).getRGB(
    { r: 0, g: 0, b: 0 },
    THREE.SRGBColorSpace,
  );
  const shade = CLOTH_SHADE.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const line = new THREE.Color().setRGB(
    own.r * shade.r * HAIR_LINE_SHARE,
    own.g * shade.g * HAIR_LINE_SHARE,
    own.b * shade.b * HAIR_LINE_SHARE,
    THREE.SRGBColorSpace,
  );
  return `#${line.getHexString()}`;
}

function celMaterial(
  source: THREE.MeshStandardMaterial,
  shade: THREE.Color,
  step: number,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color: source.color.clone(),
    map: source.map,
    toneMapped: false,
  });
  material.name = source.name;
  // The signed paint on the locks and apron folds follows the mesh and its tint.
  const painted = source.name === "mat_hair" || source.name === "mat_accent";
  material.onBeforeCompile = (shader) => {
    if (painted) shader.defines = { ...shader.defines, FIGURE_PAINT: 1 };
    shader.uniforms["celLight"] = { value: CEL_LIGHT };
    shader.uniforms["celShade"] = { value: shade };
    shader.uniforms["celStep"] = { value: step };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         varying vec3 vCelNormal;
         #ifdef FIGURE_PAINT
           attribute float _tone;
           varying float vTone;
         #endif`,
      )
      .replace(
        "#include <defaultnormal_vertex>",
        `#include <defaultnormal_vertex>
         vCelNormal = inverseTransformDirection( transformedNormal, viewMatrix );
         #ifdef FIGURE_PAINT
           vTone = _tone;
         #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         varying vec3 vCelNormal;
         uniform vec3 celLight;
         uniform vec3 celShade;
         uniform float celStep;
         #ifdef FIGURE_PAINT
           varying float vTone;
         #endif`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
         float light = dot(normalize(vCelNormal), celLight);
         diffuseColor.rgb *= mix(celShade, vec3(1.0), step(celStep, light));
         #ifdef FIGURE_PAINT
           // Keep a narrow transition at the edge of a painted fold.
           float fold = smoothstep(0.15, 0.21, -vTone);
           diffuseColor.rgb *= 1.0 + max(vTone, 0.0) + 0.32 * min(vTone, 0.0) - 0.16 * fold;
           diffuseColor.rgb += vec3(0.065, 0.042, 0.030) * smoothstep(0.41, 0.49, vTone);
         #endif`,
      );
  };
  material.customProgramCacheKey = () =>
    painted ? "figure-cel-painted" : "figure-cel";
  return material;
}

/**
 * The ink line of one mesh: a shell of its back faces, a little larger than
 * the mesh. A figure file stores the direction to grow in as `_outline` (the
 * true surface direction: the normals of the mesh are made for the shading).
 */
function inkShellMaterial(
  width: number,
  color: THREE.ColorRepresentation,
  ownDirection: boolean,
  skin: boolean,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    toneMapped: false,
  });
  const direction = ownDirection ? "_outline" : "normal";
  material.onBeforeCompile = (shader) => {
    shader.uniforms["inkWidth"] = { value: width };
    shader.vertexShader =
      `uniform float inkWidth;\n${ownDirection ? "attribute vec3 _outline;\n" : ""}` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `vec3 transformed = position + normalize( ${direction} ) * inkWidth;`,
      );
    // Keep the skin outline behind the painted lips and nose, even from above.
    // Move it away from the camera by one line width in view space.
    if (skin) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n gl_Position -= projectionMatrix[2] * inkWidth;",
      );
    }
  };
  material.customProgramCacheKey = () => `figure-ink-${direction}-${skin}`;
  return material;
}

function isFaceDecalMaterial(name: string): boolean {
  return name === "mat_face" || name === "mat_face_blink";
}

function drawnMaterial(
  source: THREE.MeshStandardMaterial,
  tints: FigureTints,
): THREE.Material {
  if (source.name === "mat_ink") {
    return new THREE.MeshBasicMaterial({
      color: source.color.clone(),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
  }
  const faceDecal = isFaceDecalMaterial(source.name);
  const skin = source.name === "mat_skin" || faceDecal;
  const material = celMaterial(
    source,
    skin ? SKIN_SHADE : CLOTH_SHADE,
    skin ? SKIN_STEP : CLOTH_STEP,
  );
  if (faceDecal) {
    // Keep the eyes and smile sharp at the overhead camera angle.
    if (material.map) material.map.anisotropy = 4;
    // the painted face is a layer over the skin: clear where nothing is painted
    material.transparent = true;
    material.depthWrite = false;
  }
  if (source.name === "mat_accent") material.color.set(tints.accent);
  if (source.name === "mat_jacket" && tints.jacket !== undefined)
    material.color.set(tints.jacket);
  if (source.name === "mat_jacket_trim" && tints.trim !== undefined)
    material.color.set(tints.trim);
  if (source.name === "mat_hair" && tints.hair !== undefined)
    material.color.set(tints.hair);
  return material;
}

/**
 * Gives each skinned mesh of a figure its drawn material. Returns the meshes
 * that get an ink line: call `addFigureInkLines` with them when the parts of
 * the figure have their final visibility.
 */
export function applyFigureCelLook(
  armature: THREE.Object3D,
  tints: FigureTints,
): THREE.SkinnedMesh[] {
  const drawn = new Map<THREE.Material, THREE.Material>();
  const lined: THREE.SkinnedMesh[] = [];
  armature.traverse((node) => {
    if (!(node instanceof THREE.SkinnedMesh)) return;
    const source = node.material;
    if (!(source instanceof THREE.MeshStandardMaterial)) return;
    let material = drawn.get(source);
    if (material === undefined) {
      material = drawnMaterial(source, tints);
      drawn.set(source, material);
    }
    node.material = material;
    if (source.name === "mat_hair" && tints.hair !== undefined) {
      // the ink line reads its colour from this extra (a clone has its own copy)
      node.userData["outline_color"] = hairLineColor(tints.hair);
    }
    if (!isFaceDecalMaterial(source.name)) lined.push(node);
  });
  for (const source of drawn.keys()) source.dispose();
  return lined;
}

function inkExtra(mesh: THREE.SkinnedMesh, key: string): unknown {
  // a mesh of several materials loads as a group: the extras are on the group
  return mesh.userData[key] ?? mesh.parent?.userData[key];
}

export function addFigureInkLines(meshes: readonly THREE.SkinnedMesh[]): void {
  for (const mesh of meshes) {
    if (!mesh.visible || mesh.parent?.visible === false) continue;
    const extraWidth = inkExtra(mesh, "outline");
    const width =
      typeof extraWidth === "number" ? extraWidth : DEFAULT_INK_WIDTH_M;
    if (width <= 0) continue;
    const extraColor = inkExtra(mesh, "outline_color");
    const shell = new THREE.SkinnedMesh(
      mesh.geometry,
      inkShellMaterial(
        width,
        typeof extraColor === "string" ? extraColor : INK_COLOR,
        mesh.geometry.getAttribute("_outline") !== undefined,
        mesh.material instanceof THREE.Material &&
          mesh.material.name === "mat_skin",
      ),
    );
    shell.name = `${mesh.name}_ink`;
    shell.bind(mesh.skeleton, mesh.bindMatrix);
    shell.frustumCulled = false;
    mesh.parent?.add(shell);
  }
}

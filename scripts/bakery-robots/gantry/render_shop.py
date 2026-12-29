"""Build a self-contained Blender scene from the simulator's animated glTF."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cycles_device import use_cycles

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/bakery-mujoco"))
from fujii_cycles_kit import hex_rgba, make_pbr_material

source = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
DIR = source.parent
key = source.stem
seki = key == "seki"
width, depth, height = (11.098, 3.34, 3.123) if seki else (10.1, 3.72, 3)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
scene.frame_start = 0
scene.frame_end = 948
bpy.ops.import_scene.gltf(filepath=str(source), import_pack_images=True)
scene.frame_set(418)
use_cycles(scene)

scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 3
scene.cycles.transmission_bounces = 5
scene.cycles.transparent_max_bounces = 10
scene.cycles.sample_clamp_indirect = 3
scene.render.use_persistent_data = True
scene.render.resolution_percentage = 100
scene.render.resolution_x = 1920
scene.render.resolution_y = 1200
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world = bpy.data.worlds.new("Daylight")
scene.view_settings.exposure = -0.55
sky = scene.world.node_tree.nodes.get("Background")
sky.inputs[0].default_value = (0.78, 0.88, 1, 1)
sky.inputs[1].default_value = 1.45


def loc(x, y, z):
    return Vector((x - width / 2, depth / 2 - z, y))


def aim(o, target):
    o.rotation_euler = (loc(*target) - o.location).to_track_quat("-Z", "Y").to_euler()


def area(name, src, target, w, h, power, color=(1, 0.82, 0.62)):
    lamp = bpy.data.lights.new(name, "AREA")
    lamp.energy = power
    lamp.color = color
    lamp.shape = "RECTANGLE"
    lamp.size = w
    lamp.size_y = h
    obj = bpy.data.objects.new(name, lamp)
    scene.collection.objects.link(obj)
    obj.location = loc(*src)
    aim(obj, target)
    return obj


def camera(name, src, target, lens):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    cam.clip_start = 0.018
    obj = bpy.data.objects.new(name, cam)
    scene.collection.objects.link(obj)
    obj.location = loc(*src)
    aim(obj, target)
    return obj


def finish(name, color, rough=0.45, metal=0):
    return make_pbr_material(name, hex_rgba(color), roughness=rough, metallic=metal)


def box(name, pos, size, mat, bevel=0.005):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc(*pos))
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.data.materials.append(mat)
    if bevel:
        mod = ob.modifiers.new("Soft edge", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.harden_normals = True
    return ob


def texture(mat, color, shade, scale, roughness):
    nt = mat.node_tree
    node = nt.nodes.new
    bs = nt.nodes.get("Principled BSDF")
    coord = node("ShaderNodeTexCoord")
    noise = node("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 5
    nt.links.new(coord.outputs["Generated"], noise.inputs[0])
    ramp = node("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = hex_rgba(shade)
    ramp.color_ramp.elements[1].color = hex_rgba(color)
    nt.links.new(noise.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], bs.inputs["Base Color"])
    bump = node("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.2
    bump.inputs["Distance"].default_value = 0.00065
    nt.links.new(noise.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs[0], bs.inputs["Normal"])
    bs.inputs["Roughness"].default_value = roughness


def surface_grain(mat, shader, scale, depth):
    # Keep the exported colour and artwork. Apply fine relief in local metres.
    tree = mat.node_tree
    coords = tree.nodes.new("ShaderNodeTexCoord")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 3
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = depth
    bump.inputs["Strength"].default_value = 0.24
    tree.links.new(coords.outputs["Object"], noise.inputs["Vector"])
    tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])


def polish():
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        bs = mat.node_tree.nodes.get("Principled BSDF")
        if not bs:
            continue
        code = mat.name.split(".")[0]
        if code == "Finish 98c3c8":
            bs.inputs["Base Color"].default_value = (0.88, 0.97, 0.99, 1)
            bs.inputs["Alpha"].default_value = 1
            bs.inputs["Transmission Weight"].default_value = 1
            bs.inputs["Roughness"].default_value = 0.025
            bs.inputs["IOR"].default_value = 1.46
            glass = mat.node_tree.nodes.new("ShaderNodeBsdfTransparent")
            mix = mat.node_tree.nodes.new("ShaderNodeMixShader")
            mix.inputs[0].default_value = 0.46
            mat.node_tree.links.new(glass.outputs[0], mix.inputs[1])
            mat.node_tree.links.new(bs.outputs[0], mix.inputs[2])
            mat.node_tree.links.new(
                mix.outputs[0], mat.node_tree.nodes.get("Material Output").inputs[0]
            )
        elif code in (
            "Brushed stainless",
            "mbco4_brushed_stainless",
            "mbco4_door_stainless",
        ):
            bs.inputs["Roughness"].default_value = 0.29
            bs.inputs["Anisotropic"].default_value = 0.46
            surface_grain(mat, bs, 1400, 0.000024)
        elif code.startswith("fairino-fr10__") or code == "mbco4_ruby_enamel":
            bs.inputs["Coat Weight"].default_value = 0.33
            bs.inputs["Coat Roughness"].default_value = 0.17
            surface_grain(mat, bs, 1050, 0.000018)
        elif code in ("Egg wash", "Fresh pastry"):
            surface_grain(mat, bs, 440, 0.00085)
            bs.inputs["Coat Weight"].default_value = (
                0.14 if code == "Egg wash" else 0.03
            )
        elif code == "mbco4_chamber_lamp":
            bs.inputs["Emission Color"].default_value = (1, 0.42, 0.12, 1)
            bs.inputs["Emission Strength"].default_value = 4
        elif code == "Finish b96322":
            texture(mat, 0xFFBD55, 0x852606, 8, 0.36)
        elif code in ("Finish c69563", "Finish c99b6b"):
            texture(mat, 0xF2CB9D, 0xAF7448, 7, 0.38)
        elif code == "Finish 1c384e":
            bs.inputs["Coat Weight"].default_value = 0.36
            bs.inputs["Roughness"].default_value = 0.26
        elif code == "Finish ffebc4":
            bs.inputs["Emission Color"].default_value = (1, 0.73, 0.39, 1)
            bs.inputs["Emission Strength"].default_value = 6
    for o in bpy.data.objects:
        if (
            o.type == "MESH"
            and o.active_material
            and o.active_material.name.startswith("Finish 98c3c8")
        ):
            o.visible_shadow = False


def lighting():
    # The rail frame rotates through 180 degrees in the second tenancy.
    x, z, sign = (3.43, 0.72, 1) if seki else (6.9, 2.83, -1)
    area(
        "Oven lamp",
        (x, 1.320, z + sign * 0.05),
        (x, 1.18, z),
        0.23,
        0.05,
        1.45,
        (1, 0.47, 0.16),
    )
    area(
        "Work light",
        (x - sign * 1.65, 2.63, z + sign * 1.18),
        (x, 1.04, z),
        1.42,
        0.36,
        58,
        (0.81, 0.91, 1),
    )
    area(
        "Backsplash wash",
        (x, 2.58, z - sign * 0.36),
        (x, 1.15, z + sign * 0.2),
        2.82,
        0.13,
        32,
        (1, 0.81, 0.59),
    )
    for x in [1.9, 4.25, 6.8, 9.55] if seki else [1.5, 4, 6.35, 8.6]:
        area(
            "Ceiling wash",
            (x, height - 0.1, depth * 0.5),
            (x, 0.55, depth * 0.5),
            1.55,
            0.45,
            65,
        )
    for x in [8.08, 9.06] if seki else [2.68, 3.66]:
        z = 0.86 if seki else 1.028
        area("Pendant", (x, 2.03, z), (x, 0.7, z), 0.17, 0.17, 9, (1, 0.66, 0.35))
    if seki:
        area(
            "Street light",
            (12.15, 2, 1.8),
            (7, 0.6, 1.68),
            2.9,
            1.6,
            420,
            (1, 0.91, 0.8),
        )
        area("Passage", (8.62, 2.3, 4.4), (7.75, 1, 1.88), 2.7, 1.32, 160)
    else:
        area(
            "Corner daylight", (-1, 2.1, 2), (3, 0.1, 1.5), 2, 2.5, 330, (1, 0.89, 0.77)
        )
        area(
            "North windows",
            (3.44, 2.5, -1.2),
            (3, 0, 2.86),
            6.2,
            2.1,
            510,
            (0.86, 0.92, 1),
        )
    area(
        "Pastry bounce",
        (6.65 if seki else 3.66, 2.38, depth * 0.5),
        (5.96 if seki else 4.48, 1, depth * 0.5),
        1.32,
        0.4,
        35,
    )


def sign(text, pos, angle, size, material, font):
    curve = bpy.data.curves.new("Lettering", "FONT")
    curve.body = text
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = size
    curve.extrude = 0.003
    curve.bevel_depth = 0.0006
    curve.font = font
    obj = bpy.data.objects.new(text, curve)
    scene.collection.objects.link(obj)
    obj.location = loc(*pos)
    obj.rotation_euler = (math.pi / 2, 0, angle)
    curve.materials.append(material)


def tile_run(x0, x1, z, low, high, cols, rows, colors):
    import bmesh

    geometry = bmesh.new()
    dx = (x1 - x0) / cols
    dy = (high - low) / rows
    for i in range(cols):
        for j in range(rows):
            x = x0 + dx * (i + 0.5)
            y = low + dy * (j + 0.5)
            vs = bmesh.ops.create_cube(geometry, size=1)["verts"]
            for v in vs:
                v.co.x *= dx - 0.002
                v.co.y *= 0.013
                v.co.z *= dy - 0.002
                v.co += loc(x, y, z)
                for face in v.link_faces:
                    face.material_index = (i * 13 + j * 17 + i * j) % len(colors)
    mesh = bpy.data.meshes.new("Glazed tile")
    geometry.to_mesh(mesh)
    geometry.free()
    obj = bpy.data.objects.new("Kiln glaze", mesh)
    scene.collection.objects.link(obj)
    for mat in colors:
        mesh.materials.append(mat)
    bevel = obj.modifiers.new("Tile edges", "BEVEL")
    bevel.width = 0.0014
    bevel.segments = 2
    bevel.harden_normals = True


def joinery():
    navy = finish("Indigo lacquer", 0x163446, 0.31)
    brass = finish("Satin brass", 0xBF884B, 0.27, 0.69)
    bone = finish("Milk glass", 0xFFE6BA)
    shader = bone.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Emission Color"].default_value = (1, 0.69, 0.36, 1)
    shader.inputs["Emission Strength"].default_value = 2.2
    cream = [
        finish("Porcelain", c, 0.26) for c in (0xE4DFD4, 0xEEE7DB, 0xF7F2E8, 0xF3EDE4)
    ]
    blue = [
        finish("Deep blue", c, 0.23) for c in (0x203D52, 0x1B3D55, 0x19364B, 0x213C54)
    ]
    z = 0.078 if seki else depth - 0.078
    x0, x1 = (2.09, 10.92) if seki else (1.86, 8.78)
    offset = 0.012 if seki else -0.012
    tile_run(x0, x1, z, 0, 1.03, round((x1 - x0) / 0.084), 5, blue)
    box(
        "Chair rail", ((x0 + x1) / 2, 1.036, z + offset), (x1 - x0, 0.019, 0.021), brass
    )
    start, end = (2.09, 5.84) if seki else (4.65, 8.78)
    box(
        "Grout",
        ((start + end) / 2, 1.77, z),
        (end - start, 1.46, 0.009),
        finish("Grout grey", 0x968F84),
    )
    tile_run(
        start, end, z + offset, 1.048, 2.496, round((end - start) / 0.134), 11, cream
    )
    box(
        "Brass trim",
        ((start + end) / 2, 2.51, z + offset),
        (end - start, 0.022, 0.028),
        brass,
    )
    font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Georgia.ttf")
    cx = 5.96 if seki else 4.48
    cz = 1.23 if seki else 2.45
    side = 1 if seki else -1
    rot = side * math.pi / 2
    bbox = cx + side * 0.31
    box("Suspended menu", (bbox, 2.255, cz), (0.042, 0.5, 2.07), navy, 0.012)
    for sign_side in (-1, 1):
        box(
            "Menu suspension",
            (bbox, (height + 2.5) / 2, cz + sign_side * 0.87),
            (0.012, height - 2.5, 0.012),
            brass,
        )
    box("Menu lower rail", (bbox, 2.01, cz), (0.05, 0.015, 2.07), brass)
    sign("Kiji", (bbox + 0.023 * side, 2.31, cz), rot, 0.25, bone, font)
    sign(
        "M E A T   P I E S      /      P A S T R Y      /      C O F F E E",
        (bbox + 0.023 * side, 2.11, cz),
        rot,
        0.055,
        bone,
        font,
    )
    sign(
        "Kiji",
        (8.47 if seki else 2.85, 1.79, z + offset * 2),
        0 if seki else math.pi,
        0.43,
        brass,
        font,
    )
    for i in range(7):
        x = 0.92 + i * (width - 1.84) / 6
        for dz in (0.84, depth - 0.84):
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=36,
                radius=0.066,
                depth=0.014,
                location=loc(x, height - 0.01, dz),
            )
            bpy.context.object.data.materials.append(brass)
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=36,
                radius=0.054,
                depth=0.005,
                location=loc(x, height - 0.018, dz),
            )
            bpy.context.object.data.materials.append(bone)
    for y in (1.12, 1.317):
        area(
            "Display lighting",
            (cx, y, cz - side * 0.41),
            (cx, y - 0.13, cz - side * 0.41),
            0.23,
            1.06,
            1.25,
            (1, 0.64, 0.29),
        )
    for x in [3.42, 5.28] if seki else [6.1, 7.8]:
        area("Wall grazing", (x, 2.55, z + side * 0.42), (x, 1.65, z), 0.56, 0.18, 14)
    # A ground plane and distant elevation give the transparent glazing depth.
    if not seki:
        box("Pavement", (4, -0.22, -4), (30, 0.28, 12), finish("Pavement", 0xB3AC9D))
        box("Street backdrop", (3, 2, -8), (28, 7, 0.2), finish("Warm stone", 0xD8CAB5))
        for i in range(-5, 8):
            box(
                "Opposite window",
                (i * 1.67, 1.72, -7.87),
                (1.23, 2.2, 0.04),
                finish("Reflected sky", 0x768B98),
            )
            box("Opposite frame", (i * 1.67, 1.72, -7.83), (0.05, 2.2, 0.07), navy)


polish()
joinery()
lighting()
if seki:
    entry = camera("Customer", (9.95, 1.49, 2.65), (5.17, 1.31, 1.37), 23)
    oven = camera("Exchange", (3.38, 1.65, 2.614), (3.4, 1.533, 0.77), 14)
else:
    entry = camera("Customer", (0.21, 1.46, 1.65), (4.95, 1.22, 1.71), 22)
    oven = camera("Exchange", (6.81, 1.68, 0.96), (6.9, 1.535, 2.83), 14)
scene.camera = entry
print("objects", len(bpy.data.objects), "actions", len(bpy.data.actions), flush=True)
bpy.ops.wm.save_as_mainfile(filepath=str(DIR / (key + ".blend")), compress=True)

"""Finish the editable Cycles file, then render plans and architectural views."""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cycles_device import use_cycles

scene = bpy.context.scene
source = Path(bpy.data.filepath)
site = source.stem
seki = site == "seki"
out = source.parent
use_cycles(scene)


def camera(name, at, target, lens=32, span=0):
    data = bpy.data.cameras.new(name)
    data.lens = lens
    if span:
        data.type = "ORTHO"
        data.ortho_scale = span
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = at
    obj.rotation_euler = (
        (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    )
    return obj


def finish_file():
    # Keep the outline of the brand lettering without external font dependencies.
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in list(scene.objects):
        if obj.type != "FONT":
            continue
        shape = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
        letters = bpy.data.objects.new("Brass lettering", shape)
        scene.collection.objects.link(letters)
        letters.matrix_world = obj.matrix_world
        bpy.data.objects.remove(obj, do_unlink=True)
    # Organize the editable project by function. A collection can be hidden
    # without deleting a wall or moving the imported robot pivots.
    groups = {}
    for name in [
        "01 • Building",
        "02 • Front of house",
        "03 • Gantry",
        "04 • People",
        "05 • Lighting",
        "06 • Cameras",
        "07 • Cutaway covers",
    ]:
        groups[name[:2]] = bpy.data.collections.new(name)
        scene.collection.children.link(groups[name[:2]])
    for obj in list(scene.objects):
        chain = []
        ancestor = obj
        while ancestor:
            chain.append(ancestor.name)
            ancestor = ancestor.parent
        category = "01"
        if obj.type == "LIGHT":
            category = "05"
        elif obj.type == "CAMERA":
            category = "06"
        elif any(n.startswith(("human-worker", "customer-visitor")) for n in chain):
            category = "04"
        elif "Rail frame" in chain:
            category = "03"
        elif any(
            n.startswith(
                (
                    "Ceiling",
                    "Street backdrop",
                    "Cylinder",
                    "Suspended menu",
                    "Menu suspension",
                    "Menu lower rail",
                    "Brass lettering",
                    "Exterior lettering",
                    "Street enclosure",
                    "Charcoal exterior",
                    "Opposite ",
                    "Pavement",
                )
            )
            for n in chain
        ) or any(
            n
            in (
                ["Wall 5", "Wall 6", "Wall 7", "Wall 8", "Wall 9", "Wall 10", "Wall 11"]
                if seki
                else ["Wall 0", "Wall 7"]
            )
            for n in chain
        ):
            category = "07"
        elif "Proposed bakery" in chain:
            category = "02"
        for collection in list(obj.users_collection):
            collection.objects.unlink(obj)
        groups[category].objects.link(obj)
    scene.camera = bpy.data.objects["Customer"]
    scene.frame_set(418)
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1200
    scene.cycles.samples = 48
    scene.render.filepath = "//" + site + "-"
    for label, frame in (
        ("Unlock", 0),
        ("Open", 144),
        ("Collect baked tray", 336),
        ("Exchange", 418),
        ("Load fresh tray", 594),
        ("Close", 756),
        ("Latched", 948),
    ):
        scene.timeline_markers.new(label, frame=frame)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_perspective = "CAMERA"
                area.spaces.active.overlay.show_overlays = False
                area.spaces.active.shading.color_type = "MATERIAL"
    bpy.ops.wm.save_as_mainfile(
        filepath=str(out / ("Kiji-" + site + ".blend")), compress=True
    )


def render(label, cam, frame, w, h, samples):
    scene.frame_set(frame)
    scene.camera = cam
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.cycles.samples = samples
    scene.render.filepath = str(out / (site + "-" + label + ".png"))
    bpy.ops.render.render(write_still=True)


def hide(obj):
    obj.hide_render = True
    for child in obj.children_recursive:
        child.hide_render = True


def cutaway():
    for obj in scene.objects:
        if (
            obj.name.startswith(
                (
                    "Ceiling",
                    "Street backdrop",
                    "Cylinder",
                    "Suspended menu",
                    "Menu suspension",
                    "Menu lower rail",
                    "Brass lettering",
                    "Exterior lettering",
                    "Street enclosure",
                    "Charcoal exterior",
                    "Opposite ",
                    "Pavement",
                )
            )
            and obj.type != "LIGHT"
        ):
            hide(obj)
        if obj.name.startswith("Wall ") and obj.type == "EMPTY":
            index = int(obj.name.split()[1])
            if index in ([5, 6, 7, 8, 9, 10, 11] if seki else [0, 7]):
                hide(obj)
        if obj.type == "LIGHT":
            obj.data.energy *= 0.24
        if (
            obj.parent
            and obj.parent.name == "Window seating"
            and obj.matrix_world.translation.z > 2
        ):
            hide(obj)
    scene.world.node_tree.nodes.get("Background").inputs[1].default_value = 0.79
    scene.view_settings.exposure = -0.15
    bpy.ops.mesh.primitive_plane_add(
        size=75, location=(0, 0, -1.16 if seki else -0.103)
    )
    plane = bpy.context.object
    plane.name = "Studio plinth"
    mat = bpy.data.materials.new("Sand")
    mat.diffuse_color = (0.77, 0.735, 0.677, 1)
    plane.data.materials.append(mat)
    light = bpy.data.lights.new("Softbox", "AREA")
    light.energy = 660
    light.shape = "DISK"
    light.size = 5
    softbox = bpy.data.objects.new("Softbox", light)
    scene.collection.objects.link(softbox)
    softbox.location = (3, -3, 8)
    softbox.rotation_euler = (-softbox.location).to_track_quat("-Z", "Y").to_euler()


def check_motion():
    # Compare against measured poses. The physics study checks the station targets.
    root = Path(__file__).resolve().parents[3]
    replay = json.loads((root / "output/gantry/overhead.json").read_text())
    for frame in (0, 336, 384, 420, 528, 576, 612, 948):
        scene.frame_set(frame)
        rail = bpy.data.objects["Rail frame"].matrix_world.inverted()
        sample = replay["frames"][round(frame * replay["hz"] / scene.render.fps)]
        for arm, tray in (("loader", "Fresh"), ("unloader", "Baked")):
            for index, pose in enumerate(sample[arm]["poses"]):
                name = tray if index == 0 else f"{tray} pie {index}"
                local = rail @ bpy.data.objects[name].matrix_world.translation
                if (local - Vector(pose[:3])).length > 0.001:
                    raise ValueError(f"{name} differs from the replay at frame {frame}: {local}")
    assert sum(obj.name.startswith("human_armature") for obj in scene.objects) == 7


check_motion()
location = Vector((0.84, -0.78, 0.76)) if seki else Vector((0, 0, 0.86))
eye = Vector((9, -14, 13)) if seki else Vector((-10, 16, 13))
oblique = camera(
    "Architectural cutaway", location + eye, location, span=17.75 if seki else 14.8
)
plan = camera("Floor plan", location + Vector((0, 0, 16)), location, span=13.72)
plan.rotation_euler = (0, 0, math.pi / 2 if seki else -math.pi / 2)
arm = bpy.data.objects["Exchange"]
arm.data.lens = 11.8
finish_file()
draft = "--draft" in sys.argv
w, h, s = (992, 620, 10) if draft else (1920, 1200, 28)
render("interior", bpy.data.objects["Customer"], 418, w, h, s)
render("gantry", arm, 418, w, h, s)
cutaway()
render("cutaway", oblique, 418, w, h, s)
hide(bpy.data.objects["Beam"])
for obj in scene.objects:
    if obj.name.startswith("Wall ") or obj.name.startswith("Post"):
        hide(obj)
    if obj.name.startswith(("Kiln glaze", "Grout", "Chair rail", "Brass trim")):
        hide(obj)
render("plan", plan, 418, h, w, s)

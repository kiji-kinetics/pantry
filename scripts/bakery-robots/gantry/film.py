"""Render the complete exchange from the two editable stores in sequence."""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cycles_device import use_cycles

site = sys.argv[sys.argv.index("--") + 1]
scene = bpy.context.scene
folder = Path(bpy.data.filepath).parent / "frames"
folder.mkdir(exist_ok=True)
use_cycles(scene)

scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.cycles.samples = 7
scene.cycles.max_bounces = 5
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 2
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 97
scene.render.use_persistent_data = True
camera = bpy.data.objects["Exchange"]
scene.camera = camera
origin = bpy.data.objects["Rail frame"].matrix_world.copy()


def pose(x, y, z, tx, ty, tz, lens):
    camera.location = origin @ Vector((x, -z, y))
    point = origin @ Vector((tx, -tz, ty))
    camera.rotation_euler = (
        (point - camera.location).to_track_quat("-Z", "Y").to_euler()
    )
    camera.data.lens = lens


def compose(index):
    if index < 46:
        pose(-0.83 + index * 0.006, 1.58, 1.57, 0.055, 1.26, 0.36, 28)
    elif index < 91:
        pose(0.44 - (index - 46) * 0.009, 1.67, 1.58, -0.03, 1.23, 0.29, 30)
    elif index < 133:
        pose(-0.04 + (index - 91) * 0.002, 1.75, 1.955, 0, 1.52, 0.28, 12.1)
    elif index < 174:
        pose(-0.61 + (index - 133) * 0.005, 1.57, 1.68, 0.11, 1.26, 0.23, 27)
    else:
        pose(-0.83 + (index - 174) * 0.0065, 1.64, 1.66, 0.04, 1.28, 0.35, 27)


def shoot(index):
    scene.frame_set(index * 4)
    compose(index)
    scene.render.filepath = str(folder / f"{index:04}.jpg")
    bpy.ops.render.render(write_still=True)


def visit(direct=False):
    # A short travelling shot at customer eye height. The baker and customers
    # keep the poses from the simulator while the overhead cell moves.
    scene.camera = bpy.data.objects["Customer"]
    start = scene.camera.location.copy()
    if site == "seki":
        travel = Vector((-0.55, 0.12, 0.065))
        focal = Vector((-0.24, 0.24, 1.32))
    else:
        travel = Vector((0.50, -0.44, 0.09))
        focal = Vector((-0.32, 0.04, 1.26))
    for index in range(48):
        if not direct:
            scene.frame_set(306 + index * 3)
        u = index / 47
        scene.camera.location = start + travel * u
        scene.camera.rotation_euler = (
            (focal - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
        )
        if direct:
            key_camera(scene.camera, index - 48)
            continue
        scene.render.filepath = str(folder / f"{site}-{index:03}.jpg")
        bpy.ops.render.render(write_still=True)


def key_camera(obj, frame):
    obj.keyframe_insert(data_path="location", frame=frame)
    obj.keyframe_insert(data_path="rotation_euler", frame=frame)


def direct_movie():
    # Camera cuts are native timeline markers. Keep the original arm timing.
    scene.frame_start = -48
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = "//frames/"
    scene.cycles.samples = 32
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.timeline_markers.new("Enter shop", frame=-48).camera = bpy.data.objects[
        "Customer"
    ]
    visit(True)
    shots = [
        (0, 46, "Door"),
        (46, 91, "Pickup"),
        (91, 133, "Both arms"),
        (133, 174, "Fresh tray"),
        (174, 238, "Close door"),
    ]
    for start, stop, name in shots:
        view = camera.copy()
        view.data = camera.data.copy()
        view.name = name
        camera.users_collection[0].objects.link(view)
        marker = scene.timeline_markers.new(name, frame=start * 4)
        marker.camera = view
        for tick in range(start * 4, stop * 4):
            compose(tick / 4)
            view.location = camera.location
            view.rotation_euler = camera.rotation_euler
            view.data.lens = camera.data.lens
            key_camera(view, tick)
    compose(105)
    scene.frame_set(-48)
    scene.camera = bpy.data.objects["Customer"]
    dst = folder.parent / "Models"
    dst.mkdir(exist_ok=True)
    bpy.ops.wm.save_as_mainfile(
        filepath=str(dst / ("Kiji-" + site + ".blend")), compress=True
    )


if "--direct" in sys.argv:
    direct_movie()
elif "--visit" in sys.argv:
    visit()
else:
    for index in range(238):
        if (site == "averu") == (index < 91 or index >= 174):
            shoot(index)

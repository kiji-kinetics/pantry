"""Select Metal on Apple hardware, with CPU rendering on other hosts."""

import bpy


def use_cycles(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
    except TypeError:
        scene.cycles.device = "CPU"
        return
    prefs.refresh_devices()
    has_metal = any(device.type == "METAL" for device in prefs.devices)
    scene.cycles.device = "GPU" if has_metal else "CPU"
    for device in prefs.devices:
        device.use = device.type == ("METAL" if has_metal else "CPU")

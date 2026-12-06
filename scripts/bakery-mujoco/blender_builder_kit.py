"""Shared Blender 5.2 geometry, material, studio lighting, and GLB export primitives.

Consolidates the reusable modeling primitives that were previously imported
across individual appliance visual builders (build_oven_visuals,
build_mixer_visuals, build_quiet_one_visuals, build_lagom_casa_visuals,
build_milk_mixer_visuals).
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

from appliance_surface_kit import _write_rgba_png as write_rgba_png
from blender_mesh_export import convert_curves, export_visual_meshes, objects_for_body


def material(name, color, metallic=0.0, roughness=0.4, emission=0.0):
    surface = bpy.data.materials.new(name)
    surface.diffuse_color = color
    shader = surface.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Alpha"].default_value = color[3]
    if metallic < 0.5:
        shader.inputs["Specular IOR Level"].default_value = 0.2
    if emission:
        shader.inputs["Emission Color"].default_value = color
        shader.inputs["Emission Strength"].default_value = emission
    if color[3] < 1:
        surface.surface_render_method = "BLENDED"
    surface["metallic"] = metallic
    surface["roughness"] = roughness
    surface["emission"] = emission
    return surface


def empty(name, position, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = position
    obj.empty_display_size = 0.025
    return obj


def finish(obj, name, surface, parent, bevel=0.0):
    obj.name = name
    obj.data.materials.append(surface)
    obj.parent = parent
    if bevel:
        modifier = obj.modifiers.new("Machined edge radius", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
    if obj.type == "MESH":
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        modifier = obj.modifiers.new("Merge coincident surface vertices", "WELD")
        modifier.merge_threshold = 0.0000001
        modifier = obj.modifiers.new("Weighted surface normals", "WEIGHTED_NORMAL")
        modifier.keep_sharp = True
    return obj


def box(name, position, dimensions, surface, parent, bevel=0.001):
    bpy.ops.mesh.primitive_cube_add(size=1, location=position)
    obj = bpy.context.object
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, name, surface, parent, bevel)


def cylinder(name, position, radius, depth, surface, parent, axis="Z"):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=24, radius=radius, depth=depth, location=position
    )
    obj = bpy.context.object
    if axis == "Y":
        obj.rotation_euler[0] = math.pi / 2
    elif axis == "X":
        obj.rotation_euler[1] = math.pi / 2
    return finish(obj, name, surface, parent, min(0.0008, depth / 4))


def tube(name, points, radius, surface, parent, cyclic=False, smooth=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    curve.use_fill_caps = True
    if smooth:
        curve.resolution_u = 12
        spline = curve.splines.new("BEZIER")
        spline.bezier_points.add(len(points) - 1)
        for point, coordinate in zip(spline.bezier_points, points):
            point.co = coordinate
            point.handle_left_type = "AUTO"
            point.handle_right_type = "AUTO"
    else:
        spline = curve.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for point, coordinate in zip(spline.points, points):
            point.co = (*coordinate, 1)
    spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, name, surface, parent)


def rounded_rectangle(width, height, radius, segments=8):
    points = []
    corners = (
        (width / 2 - radius, height / 2 - radius, 0),
        (-width / 2 + radius, height / 2 - radius, 90),
        (-width / 2 + radius, -height / 2 + radius, 180),
        (width / 2 - radius, -height / 2 + radius, 270),
    )
    for x, z, angle in corners:
        for step in range(segments + 1):
            radians = math.radians(angle + step * 90 / segments)
            points.append(
                (x + radius * math.cos(radians), z + radius * math.sin(radians))
            )
    return points


def frame(name, center, outer, inner, depth, surface, parent, inner_offset=0.0):
    """A real opening, with front/back rings and inner/outer wall surfaces."""
    exterior = rounded_rectangle(*outer)
    interior = [(x + inner_offset, z) for x, z in rounded_rectangle(*inner)]
    count = len(exterior)
    vertices = []
    for y in (-depth / 2, depth / 2):
        for contour in (exterior, interior):
            vertices.extend(
                (x + center[0], y + center[1], z + center[2]) for x, z in contour
            )
    faces = []
    for index in range(count):
        following = (index + 1) % count
        faces.extend(
            [
                (index, following, following + count, index + count),
                (
                    index + 2 * count,
                    index + 3 * count,
                    following + 3 * count,
                    following + 2 * count,
                ),
                (index, index + 2 * count, following + 2 * count, following),
                (
                    index + count,
                    following + count,
                    following + 3 * count,
                    index + 3 * count,
                ),
            ]
        )
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, name, surface, parent, 0.0006)


def mesh_object(name, vertices, faces, surface, parent, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, name, surface, parent, bevel)


def loft_z(name, sections, surface, parent):
    vertices = []
    for z, x, y, width, depth, radius in sections:
        vertices.extend(
            (x + u, y + v, z) for u, v in rounded_rectangle(width, depth, radius)
        )
    count = len(rounded_rectangle(1, 1, 0.1))
    faces = [tuple(reversed(range(count)))]
    for ring in range(len(sections) - 1):
        for index in range(count):
            following = (index + 1) % count
            faces.append(
                (
                    ring * count + index,
                    ring * count + following,
                    (ring + 1) * count + following,
                    (ring + 1) * count + index,
                )
            )
    faces.append(tuple((len(sections) - 1) * count + i for i in range(count)))
    return mesh_object(name, vertices, faces, surface, parent, 0.001)


def lathe(name, profile, center, surface, parent, segments=96):
    vertices = []
    for radius, z in profile:
        for index in range(segments):
            angle = index * math.tau / segments
            vertices.append(
                (
                    center[0] + radius * math.cos(angle),
                    center[1] + radius * math.sin(angle),
                    center[2] + z,
                )
            )
    faces = []
    for ring in range(len(profile) - 1):
        for index in range(segments):
            following = (index + 1) % segments
            faces.append(
                (
                    ring * segments + index,
                    ring * segments + following,
                    (ring + 1) * segments + following,
                    (ring + 1) * segments + index,
                )
            )
    obj = mesh_object(name, vertices, faces, surface, parent)
    obj.modifiers.remove(obj.modifiers["Weighted surface normals"])
    return obj


def arc_points(radius, z, start=0, stop=360, center=(0, 0), steps=64):
    return [
        (
            center[0]
            + radius * math.cos(math.radians(start + (stop - start) * i / steps)),
            center[1]
            + radius * math.sin(math.radians(start + (stop - start) * i / steps)),
            z,
        )
        for i in range(steps + 1)
    ]


def expand_profile_with_support_loops(profile, guard=0.0002, max_span=0.0080):
    """Insert co-linear support loops near corners so smooth vertex normals stay pure on walls."""
    if len(profile) < 2:
        return list(profile)
    expanded = [profile[0]]
    for idx in range(len(profile) - 1):
        r0, z0 = profile[idx]
        r1, z1 = profile[idx + 1]
        dr = r1 - r0
        dz = z1 - z0
        dist = math.hypot(dr, dz)
        if dist > 4.0 * guard:
            t_start = guard / dist
            t_end = 1.0 - (guard / dist)
            expanded.append((r0 + dr * t_start, z0 + dz * t_start))
            inner_dist = dist - 2.0 * guard
            steps = max(1, int(math.ceil(inner_dist / max_span)))
            for s in range(1, steps):
                t = t_start + (t_end - t_start) * (s / steps)
                expanded.append((r0 + dr * t, z0 + dz * t))
            expanded.append((r0 + dr * t_end, z0 + dz * t_end))
        expanded.append((r1, z1))
    return expanded


def clean_mesh_object(obj, sharp_z=False, recalc_normals=True):
    """Apply modifiers, strip degenerate/duplicate faces, and normalize smoothing on a mesh."""
    if obj.type != "MESH":
        return obj
    obj.data.name = obj.name
    for mod in list(obj.modifiers):
        if mod.type in {"WEIGHTED_NORMAL", "WELD"}:
            obj.modifiers.remove(mod)
        else:
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.loops.layers.float_vector.verify()
    for layer_name in list(bm.loops.layers.float_vector.keys()):
        if "normal" in layer_name.lower():
            bm.loops.layers.float_vector.remove(bm.loops.layers.float_vector[layer_name])
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=list(bm.edges))
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    seen = set()
    to_delete = []
    for f in bm.faces:
        if len(f.verts) < 3 or f.calc_area() <= 1e-12:
            to_delete.append(f)
            continue
        pts = [tuple(round(v.co[i], 6) for i in range(3)) for v in f.verts]
        if len(set(pts)) < 3:
            to_delete.append(f)
            continue
        key = tuple(sorted(pts))
        if key in seen:
            to_delete.append(f)
        else:
            seen.add(key)
    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context="FACES")
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    bpy.context.view_layer.objects.active = obj
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    obj.data.update()
    for poly in obj.data.polygons:
        poly.use_smooth = not (sharp_z and abs(poly.normal.z) > 0.98)
    return obj


def text(name, value, position, size, surface, parent, front=False, bold=False):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = value
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.resolution_u = 4
    curve.extrude = 0.000015
    if bold:
        curve.font = bpy.data.fonts.load(
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
        )
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = position
    if front:
        obj.rotation_euler.x = math.pi / 2
    return finish(obj, name, surface, parent)


def boolean_cut(obj, cutter):
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new("Authored opening", "BOOLEAN")
    modifier.object = cutter
    modifier.operation = "DIFFERENCE"
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(cutter, do_unlink=True)


def prepare_meshes():
    convert_curves(
        tuple(obj for obj in bpy.context.scene.objects if obj.type == "EMPTY")
    )
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        bmesh.ops.remove_doubles(mesh, verts=list(mesh.verts), dist=0.0000001)
        bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
        mesh.to_mesh(obj.data)
        mesh.free()
        obj.data.update()
        for face in obj.data.polygons:
            if abs(face.normal.z) > 0.9999:
                face.use_smooth = False


def look_at(obj, target):
    obj.rotation_euler = (
        (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    )


def area_light(name, position, target, energy, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.shape = "DISK"
    data.size = size
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = position
    look_at(obj, target)
    return obj


def enable_metal_gpu(scene: bpy.types.Scene | None = None) -> None:
    """Configure Cycles for Apple Metal GPU rendering when available."""
    target = scene or bpy.context.scene
    target.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for dev in prefs.devices:
        dev.use = True
    target.cycles.device = "GPU"


def export_rest_glb(bodies, filepath: Path) -> None:
    """Export the selected ``bodies`` and their child meshes as a rest-pose GLB."""
    bpy.ops.object.select_all(action="DESELECT")
    for body in bodies:
        body.select_set(True)
        for obj in objects_for_body(body):
            obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_extras=True,
    )


__all__ = [
    "area_light",
    "arc_points",
    "boolean_cut",
    "box",
    "clean_mesh_object",
    "convert_curves",
    "cylinder",
    "empty",
    "enable_metal_gpu",
    "expand_profile_with_support_loops",
    "export_rest_glb",
    "export_visual_meshes",
    "finish",
    "frame",
    "lathe",
    "loft_z",
    "look_at",
    "material",
    "mesh_object",
    "objects_for_body",
    "prepare_meshes",
    "rounded_rectangle",
    "text",
    "tube",
    "write_rgba_png",
]

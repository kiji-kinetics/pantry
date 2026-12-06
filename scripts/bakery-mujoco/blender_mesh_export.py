"""Shared Blender visual mesh export to body-local OBJ + MuJoCo Filament PBR XML."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

import bpy

from appliance_physics_kit import write_xml


def objects_for_body(body) -> list:
    """Return direct visual child objects (MESH, CURVE, FONT) parented to ``body``."""
    return [
        obj
        for obj in bpy.context.scene.objects
        if obj.parent == body and obj.type in {"MESH", "CURVE", "FONT"}
    ]


def convert_curves(bodies) -> None:
    """Convert CURVE and FONT children of ``bodies`` to meshes for OBJ and glTF export."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for body in bodies:
        for obj in objects_for_body(body):
            if obj.type == "MESH":
                continue
            mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
            replacement = bpy.data.objects.new(obj.name + " mesh", mesh)
            bpy.context.scene.collection.objects.link(replacement)
            replacement.parent = body
            replacement.matrix_basis = obj.matrix_basis.copy()
            name = obj.name
            bpy.data.objects.remove(obj, do_unlink=True)
            replacement.name = name


def _sanitize_xml_id(stem: str) -> str:
    return "".join(ch if ch.isalnum() or ch == "_" else "_" for ch in stem)


def _extract_material_pbr_layers(surface, directory: Path):
    """Inspect a Blender material's node tree for local PNG textures to wire as Filament PBR layers."""
    layers = []
    rgba_override = None
    has_orm = False
    has_roughness_map = False
    has_metallic_map = False
    if not surface.node_tree:
        return layers, rgba_override, has_orm, has_roughness_map, has_metallic_map

    def resolve_local_png(image):
        if image is None:
            return None
        for candidate in (Path(image.filepath).name if image.filepath else "", image.name):
            if candidate and (directory / candidate).is_file():
                return candidate
        return None

    seen_roles = set()
    for node in surface.node_tree.nodes:
        if node.type != "TEX_IMAGE" or node.image is None:
            continue
        fname = resolve_local_png(node.image)
        if not fname:
            continue
        targets = [
            (link.to_node.type, link.to_socket.name)
            for out in node.outputs
            for link in out.links
        ]
        colorspace = (
            "linear"
            if node.image.colorspace_settings.name in {"Non-Color", "Linear", "Raw"}
            else "sRGB"
        )
        role = None
        if any(
            t_node == "BSDF_PRINCIPLED" and t_sock == "Base Color"
            for t_node, t_sock in targets
        ):
            role = "rgb"
            colorspace = "sRGB"
            rgba_override = (1.0, 1.0, 1.0, 1.0)
        elif any(t_node == "MIX" for t_node, _ in targets):
            role = "rgb"
            colorspace = "sRGB"
        elif any(t_node == "SEPARATE_COLOR" for t_node, _ in targets) or "orm" in fname.lower():
            role = "orm"
            colorspace = "linear"
            has_orm = True
        elif any(t_node == "NORMAL_MAP" for t_node, _ in targets) or "normal" in fname.lower():
            role = "normal"
            colorspace = "linear"
        elif any(
            t_node == "BSDF_PRINCIPLED" and t_sock == "Roughness"
            for t_node, t_sock in targets
        ):
            role = "roughness"
            colorspace = "linear"
            has_roughness_map = True
        elif any(
            t_node == "BSDF_PRINCIPLED" and t_sock == "Metallic"
            for t_node, t_sock in targets
        ):
            role = "metallic"
            colorspace = "linear"
            has_metallic_map = True
        if role and role not in seen_roles:
            seen_roles.add(role)
            tex_name = "tex_" + _sanitize_xml_id(Path(fname).stem)
            layers.append((tex_name, fname, colorspace, role))
    return layers, rgba_override, has_orm, has_roughness_map, has_metallic_map


def export_visual_meshes(bodies, directory: Path) -> None:
    """Export body-local OBJ groups with UVs and Filament PBR textures; visual surfaces supply no inertia."""
    mesh_directory = directory / "meshes"
    mesh_directory.mkdir(exist_ok=True)
    assets = ET.Element("mujocoinclude")
    written_textures: set[str] = set()
    written_materials: set[str] = set()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for body in bodies:
        groups: dict[str, list] = {}
        for obj in objects_for_body(body):
            surface = obj.data.materials[0]
            groups.setdefault(surface.name, []).append(obj)
        geoms = ET.Element("mujocoinclude")
        for surface_name, objects in sorted(groups.items()):
            name = body.name + "_" + surface_name
            lines = ["# Body-local visual mesh; decorative surfaces supply no inertia"]
            offset = 0
            uv_offset = 0
            normal_offset = 0
            for obj in objects:
                evaluated = obj.evaluated_get(depsgraph)
                mesh = evaluated.to_mesh()
                mesh.calc_loop_triangles()
                transform = body.matrix_world.inverted() @ obj.matrix_world
                normal_transform = transform.to_3x3().inverted().transposed()
                coords = [transform @ vertex.co for vertex in mesh.vertices]
                for coordinate in coords:
                    lines.append(
                        "v " + " ".join(f"{value:.9f}" for value in coordinate)
                    )
                directions = [
                    (normal_transform @ normal.vector).normalized()
                    for normal in mesh.corner_normals
                ]
                uv_layer = mesh.uv_layers.active
                if uv_layer is not None and len(uv_layer.data) == len(mesh.loops):
                    for uv_item in uv_layer.data:
                        lines.append(
                            f"vt {uv_item.uv.x:.6f} {uv_item.uv.y:.6f}"
                        )
                else:
                    # Deterministic meter-scale box-projection UV fallback for untextured meshes
                    for loop_idx, loop_item in enumerate(mesh.loops):
                        c = coords[loop_item.vertex_index]
                        n = directions[loop_idx]
                        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                        if ax >= ay and ax >= az:
                            u, v = c.y, c.z
                        elif ay >= az:
                            u, v = c.x, c.z
                        else:
                            u, v = c.x, c.y
                        lines.append(f"vt {u:.6f} {v:.6f}")
                for direction in directions:
                    lines.append(
                        "vn " + " ".join(f"{value:.9f}" for value in direction)
                    )
                for polygon in mesh.loop_triangles:
                    face = [
                        f"{offset + vertex + 1}/{uv_offset + loop + 1}/{normal_offset + loop + 1}"
                        for vertex, loop in zip(polygon.vertices, polygon.loops)
                    ]
                    lines.append("f " + " ".join(face))
                offset += len(mesh.vertices)
                uv_offset += len(mesh.loops)
                normal_offset += len(mesh.loops)
                evaluated.to_mesh_clear()
            (mesh_directory / f"{name}.obj").write_text("\n".join(lines) + "\n")
            ET.SubElement(
                assets,
                "mesh",
                name=name,
                file=f"meshes/{name}.obj",
                inertia="shell",
                smoothnormal="true",
            )
            if surface_name not in written_materials:
                surface = bpy.data.materials[surface_name]
                layers, rgba_override, has_orm, has_roughness_map, has_metallic_map = (
                    _extract_material_pbr_layers(surface, directory)
                )
                for tex_name, fname, colorspace, _role in layers:
                    if tex_name not in written_textures:
                        ET.SubElement(
                            assets,
                            "texture",
                            name=tex_name,
                            type="2d",
                            file=fname,
                            colorspace=colorspace,
                        )
                        written_textures.add(tex_name)
                rgba_vals = rgba_override if rgba_override is not None else surface.diffuse_color
                bsdf = (
                    surface.node_tree.nodes.get("Principled BSDF")
                    if (surface.use_nodes and surface.node_tree)
                    else None
                )
                base_metallic = float(
                    surface["metallic"]
                    if "metallic" in surface
                    else (
                        bsdf.inputs["Metallic"].default_value
                        if bsdf and "Metallic" in bsdf.inputs
                        else 0.0
                    )
                )
                base_roughness = float(
                    surface["roughness"]
                    if "roughness" in surface
                    else (
                        bsdf.inputs["Roughness"].default_value
                        if bsdf and "Roughness" in bsdf.inputs
                        else 0.35
                    )
                )
                base_emission = float(
                    surface["emission"]
                    if "emission" in surface
                    else (
                        bsdf.inputs["Emission Strength"].default_value
                        if bsdf and "Emission Strength" in bsdf.inputs
                        else 0.0
                    )
                )
                metallic_val = 1.0 if (has_orm or has_metallic_map) else base_metallic
                roughness_val = 1.0 if (has_orm or has_roughness_map) else base_roughness
                mat_el = ET.SubElement(
                    assets,
                    "material",
                    name="visual_" + surface_name,
                    rgba=" ".join(str(value) for value in rgba_vals),
                    metallic=str(metallic_val),
                    roughness=str(roughness_val),
                    specular="0.5",
                    shininess=str(max(0.0, 1.0 - base_roughness)),
                    emission=str(min(1.0, max(0.0, base_emission))),
                )
                for tex_name, _fname, _colorspace, role in layers:
                    ET.SubElement(mat_el, "layer", texture=tex_name, role=role)
                written_materials.add(surface_name)
            ET.SubElement(
                geoms,
                "geom",
                name="visual_" + name,
                type="mesh",
                mesh=name,
                material="visual_" + surface_name,
                contype="0",
                conaffinity="0",
                density="0",
                mass="0",
                group="2",
            )
        write_xml(directory / f"visual_{body.name}.xml", geoms)
    write_xml(directory / "visual_assets.xml", assets)

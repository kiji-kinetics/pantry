"""Data-driven MuJoCo 4.0 appliance builder and verifier (Refactor 16, Step 16).

Replaces ~970 lines of per-appliance Python XML boilerplate with one shared
compiler and one declarative JSON description file per appliance under
``scripts/bakery-mujoco/specs/<appliance>.json``.

By default, no hand-typed ``<inertial>`` element is emitted. Each body's
primitive collision geoms carry a ``density`` (either explicit per-geom density
or uniform density derived from ``target_mass_kg / sum(geom_volumes)``), so
MuJoCo computes exact body mass, center of mass, and positive-definite inertia
directly from collision geometry and density.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.path.insert(0, str(Path(__file__).resolve().parent))
from appliance_physics_kit import (
    ROOT,
    add_adjacent_excludes,
    add_standard_defaults,
    compute_geom_volume,
    compute_uniform_density,
    emit_standalone_models,
    export_and_verify_native_xml,
    numbers,
    prepare_blender_assembly,
    write_xml,
)
from blender_paths import run_blender

SPECS_DIR = Path(__file__).resolve().parent / "specs"
PRIMITIVE_GEOM_TYPES = frozenset({"box", "cylinder", "capsule", "sphere", "ellipsoid"})


def _is_scalar(value: Any) -> bool:
    return value is None or isinstance(value, (bool, int, float, str))


def _format_compact_json(value: Any, indent: int = 0) -> str:
    """Format JSON cleanly with scalar lists and small flat records on a single line."""
    if _is_scalar(value):
        return json.dumps(value)
    if isinstance(value, list):
        if not value:
            return "[]"
        if all(_is_scalar(item) for item in value):
            inline = "[" + ", ".join(json.dumps(item) for item in value) + "]"
            if len(inline) <= 100:
                return inline
        pad = " " * (indent + 2)
        end_pad = " " * indent
        items = ",\n".join(f"{pad}{_format_compact_json(item, indent + 2)}" for item in value)
        return f"[\n{items}\n{end_pad}]"
    if isinstance(value, dict):
        if not value:
            return "{}"
        if all(
            _is_scalar(v) or (isinstance(v, list) and all(_is_scalar(x) for x in v))
            for v in value.values()
        ):
            inline = "{" + ", ".join(f"{json.dumps(k)}: {_format_compact_json(v)}" for k, v in value.items()) + "}"
            if len(inline) <= 240:
                return inline
        pad = " " * (indent + 2)
        end_pad = " " * indent
        items = ",\n".join(
            f"{pad}{json.dumps(k)}: {_format_compact_json(v, indent + 2)}"
            for k, v in value.items()
        )
        return f"{{\n{items}\n{end_pad}}}"
    return json.dumps(value)


def _fmt(values: Sequence[float] | str) -> str:
    if isinstance(values, str):
        return values
    return numbers(values)


def _body_primitive_geoms(body_spec: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    result = []
    for geom in body_spec.get("geoms", ()):
        gtype = str(geom.get("type", "sphere"))
        if gtype in PRIMITIVE_GEOM_TYPES and geom.get("size") is not None:
            if str(geom.get("mass", "")) == "0" or str(geom.get("density", "")) == "0":
                continue
            result.append(geom)
    return result


def _geom_density_for_body(body_spec: Mapping[str, Any]) -> float | None:
    if "density_kg_m3" in body_spec and body_spec["density_kg_m3"] is not None:
        return float(body_spec["density_kg_m3"])
    target_mass = body_spec.get("target_mass_kg")
    if target_mass is None or float(target_mass) <= 0.0:
        return None
    prims = _body_primitive_geoms(body_spec)
    if not prims:
        return None
    return compute_uniform_density(float(target_mass), prims)


def _emit_geom(
    parent: ET.Element,
    geom: Mapping[str, Any],
    *,
    body_density: float | None,
) -> ET.Element:
    attrs: dict[str, str] = {}
    for key in (
        "name",
        "type",
        "class",
        "material",
        "mesh",
        "contype",
        "conaffinity",
        "condim",
        "group",
        "priority",
        "margin",
        "gap",
    ):
        if key in geom and geom[key] is not None:
            attrs[key] = str(geom[key])
    for key in ("pos", "quat", "fromto", "size", "rgba", "friction", "solref", "solimp"):
        if key in geom and geom[key] is not None:
            attrs[key] = _fmt(geom[key])

    gtype = attrs.get("type", "sphere")
    if "density" in geom and geom["density"] is not None:
        attrs["density"] = f"{float(geom['density']):.9g}"
    elif "mass" in geom and geom["mass"] is not None:
        attrs["mass"] = f"{float(geom['mass']):.9g}"
    elif body_density is not None and gtype in PRIMITIVE_GEOM_TYPES and "size" in attrs:
        attrs["density"] = f"{body_density:.9g}"
    elif gtype not in PRIMITIVE_GEOM_TYPES:
        attrs.setdefault("mass", "0")
    return ET.SubElement(parent, "geom", **attrs)


def _emit_raw_xml(parent: ET.Element, node: Mapping[str, Any]) -> ET.Element:
    el = ET.SubElement(
        parent,
        str(node["tag"]),
        **{
            str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
            for k, v in node.get("attrs", {}).items()
            if v is not None
        },
    )
    for child in node.get("children", ()):
        _emit_raw_xml(el, child)
    return el


def _extract_raw_xml(el: ET.Element) -> dict[str, Any]:
    out: dict[str, Any] = {"tag": el.tag, "attrs": dict(el.attrib)}
    children = [_extract_raw_xml(c) for c in el]
    if children:
        out["children"] = children
    return out


def _emit_body(
    parent: ET.Element,
    body_spec: Mapping[str, Any],
    *,
    include_visuals: bool,
) -> ET.Element:
    attrs: dict[str, str] = {"name": str(body_spec["name"])}
    if body_spec.get("pos") is not None:
        attrs["pos"] = _fmt(body_spec["pos"])
    if body_spec.get("quat") is not None:
        attrs["quat"] = _fmt(body_spec["quat"])
    if body_spec.get("childclass") is not None:
        attrs["childclass"] = str(body_spec["childclass"])
    body = ET.SubElement(parent, "body", **attrs)

    if body_spec.get("freejoint"):
        fj = body_spec["freejoint"]
        if isinstance(fj, Mapping):
            fj_attrs = {k: str(v) for k, v in fj.items() if v is not None}
            ET.SubElement(body, "freejoint", **fj_attrs)
        elif isinstance(fj, str):
            ET.SubElement(body, "freejoint", name=fj)
        else:
            ET.SubElement(body, "freejoint")

    for jnt in body_spec.get("joints", ()):
        j_attrs: dict[str, str] = {}
        for key in ("name", "type", "class", "limited", "armature", "damping", "stiffness", "frictionloss", "ref", "springref"):
            if key in jnt and jnt[key] is not None:
                j_attrs[key] = str(jnt[key]).lower() if isinstance(jnt[key], bool) else str(jnt[key])
        for key in ("pos", "axis", "range"):
            if key in jnt and jnt[key] is not None:
                j_attrs[key] = _fmt(jnt[key])
        ET.SubElement(body, "joint", **j_attrs)

    body_density = _geom_density_for_body(body_spec)
    prims = _body_primitive_geoms(body_spec)

    # Emit geometry-driven density on primitive collision geoms (no <inertial> tag).
    # Only fall back to a zero-collision density proxy geom if a body carries target_mass_kg
    # with zero primitive collision geoms (e.g. a virtual mass-only actuator hub).
    if body_density is None and body_spec.get("target_mass_kg") and not prims:
        mass_kg = float(body_spec["target_mass_kg"])
        proxy_r = 0.02
        proxy_density = mass_kg / compute_geom_volume("sphere", (proxy_r,))
        ET.SubElement(
            body,
            "geom",
            name=f"{body_spec['name']}_inertia_proxy",
            type="sphere",
            size=f"{proxy_r:.6g}",
            density=f"{proxy_density:.9g}",
            contype="0",
            conaffinity="0",
            group="3",
            rgba="0 0 0 0",
        )

    if include_visuals and body_spec.get("include_visual"):
        ET.SubElement(body, "include", file=f"visual_{body_spec['name']}.xml")

    for geom in body_spec.get("geoms", ()):
        _emit_geom(body, geom, body_density=body_density)

    for site in body_spec.get("sites", ()):
        s_attrs: dict[str, str] = {}
        for key in ("name", "type", "group"):
            if key in site and site[key] is not None:
                s_attrs[key] = str(site[key])
        for key in ("pos", "quat", "size", "rgba"):
            if key in site and site[key] is not None:
                s_attrs[key] = _fmt(site[key])
        ET.SubElement(body, "site", **s_attrs)

    for child in body_spec.get("children", ()):
        _emit_body(body, child, include_visuals=include_visuals)

    for extra in body_spec.get("extras", ()):
        _emit_raw_xml(body, extra)

    return body


def compile_spec_to_xml(
    spec: Mapping[str, Any],
    *,
    include_visuals: bool = False,
) -> ET.Element:
    """Compile a declarative appliance JSON spec into a MuJoCo 4.0 XML ElementTree."""
    app = ET.Element("mujoco", model=str(spec.get("title") or spec["name"]))
    compiler_attrs = {"angle": "radian"}
    for key, value in spec.get("compiler", {}).items():
        compiler_attrs[str(key)] = str(value)
    ET.SubElement(app, "compiler", **compiler_attrs)

    option = spec.get("option", {})
    opt_attrs: dict[str, str] = {
        "timestep": str(option.get("timestep", spec.get("timestep", 0.002))),
        "integrator": str(option.get("integrator", "implicitfast")),
    }
    for key, value in option.items():
        if key not in {"timestep", "integrator"} and value is not None:
            opt_attrs[str(key)] = _fmt(value) if isinstance(value, (list, tuple)) else str(value)
    ET.SubElement(app, "option", **opt_attrs)

    size_spec = spec.get("size", {})
    if size_spec:
        ET.SubElement(app, "size", **{str(k): str(v) for k, v in size_spec.items()})

    defaults_spec = spec.get("defaults", {})
    defaults = add_standard_defaults(
        app,
        friction=str(defaults_spec.get("friction", "0.60 0.015 0.003")),
        solref=str(defaults_spec.get("solref", "0.004 1")),
        solimp=str(defaults_spec.get("solimp", "0.95 0.99 0.001")),
        condim=str(defaults_spec.get("condim", "4")),
    )
    if defaults_spec.get("joint"):
        ET.SubElement(
            defaults,
            "joint",
            **{
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in defaults_spec["joint"].items()
            },
        )
    for sub_class in defaults_spec.get("classes", ()):
        cls_el = ET.SubElement(defaults, "default", **{"class": str(sub_class["name"])})
        for tag in ("geom", "joint", "position", "velocity", "motor", "general", "site"):
            if tag in sub_class and sub_class[tag]:
                ET.SubElement(
                    cls_el,
                    tag,
                    **{
                        str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                        for k, v in sub_class[tag].items()
                    },
                )

    asset_spec = spec.get("assets", {})
    if include_visuals or asset_spec:
        asset = ET.SubElement(app, "asset")
        if include_visuals:
            ET.SubElement(asset, "include", file="visual_assets.xml")
        for tag in ("texture", "material", "mesh"):
            for item in asset_spec.get(tag, ()):
                ET.SubElement(
                    asset,
                    tag,
                    **{
                        str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                        for k, v in item.items()
                    },
                )

    world = ET.SubElement(app, "worldbody")
    for w_geom in spec.get("world_geoms", ()):
        _emit_geom(world, w_geom, body_density=None)
    for w_site in spec.get("world_sites", ()):
        ET.SubElement(
            world,
            "site",
            **{
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in w_site.items()
            },
        )
    for body_spec in spec.get("bodies", ()):
        _emit_body(world, body_spec, include_visuals=include_visuals)
    for extra in spec.get("world_extras", ()):
        _emit_raw_xml(world, extra)

    excludes = spec.get("excludes", ())
    if excludes:
        add_adjacent_excludes(
            app,
            [(str(e[0]), str(e[1]), str(e[2])) for e in excludes],
        )

    equalities = spec.get("equalities", ())
    if equalities:
        eq_el = ET.SubElement(app, "equality")
        for eq in equalities:
            tag = str(eq["kind"])
            attrs = {
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in eq.items()
                if k != "kind" and v is not None
            }
            ET.SubElement(eq_el, tag, **attrs)

    tendons = spec.get("tendons", ())
    if tendons:
        ten_el = ET.SubElement(app, "tendon")
        for ten in tendons:
            tag = str(ten["kind"])
            attrs = {
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in ten.items()
                if k not in {"kind", "children"} and v is not None
            }
            t_node = ET.SubElement(ten_el, tag, **attrs)
            for child in ten.get("children", ()):
                c_tag = str(child["tag"])
                c_attrs = {
                    str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                    for k, v in child.items()
                    if k != "tag" and v is not None
                }
                ET.SubElement(t_node, c_tag, **c_attrs)

    actuators = spec.get("actuators", ())
    if actuators:
        act_el = ET.SubElement(app, "actuator")
        for act in actuators:
            tag = str(act.get("kind", "general"))
            attrs = {
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in act.items()
                if k != "kind" and v is not None
            }
            ET.SubElement(act_el, tag, **attrs)

    sensors = spec.get("sensors", ())
    if sensors:
        sen_el = ET.SubElement(app, "sensor")
        for sen in sensors:
            tag = str(sen["kind"])
            attrs = {
                str(k): _fmt(v) if isinstance(v, (list, tuple)) else str(v)
                for k, v in sen.items()
                if k != "kind" and v is not None
            }
            ET.SubElement(sen_el, tag, **attrs)

    return app


def _parse_floats(value: str | None) -> list[float] | None:
    if value is None:
        return None
    return [float(part) for part in value.split()]


def _extract_body_from_xml(body_el: ET.Element) -> dict[str, Any]:
    body: dict[str, Any] = {"name": body_el.get("name", "")}
    if body_el.get("pos"):
        body["pos"] = _parse_floats(body_el.get("pos"))
    if body_el.get("quat"):
        body["quat"] = _parse_floats(body_el.get("quat"))
    if body_el.get("childclass"):
        body["childclass"] = body_el.get("childclass")

    inertial = body_el.find("inertial")
    if inertial is not None and inertial.get("mass"):
        body["target_mass_kg"] = float(inertial.get("mass"))

    fj = body_el.find("freejoint")
    if fj is not None:
        body["freejoint"] = fj.get("name") if fj.get("name") else True

    joints = []
    for jnt in body_el.findall("joint"):
        if jnt.get("type") == "free":
            body["freejoint"] = jnt.get("name") if jnt.get("name") else True
            continue
        item: dict[str, Any] = {}
        for key, val in jnt.attrib.items():
            if key in {"pos", "axis", "range"}:
                item[key] = _parse_floats(val)
            else:
                item[key] = val
        joints.append(item)
    if joints:
        body["joints"] = joints

    geoms = []
    for geom in body_el.findall("geom"):
        item = {}
        for key, val in geom.attrib.items():
            if key in {"pos", "quat", "fromto", "size", "rgba", "friction", "solref", "solimp"}:
                item[key] = _parse_floats(val)
            else:
                item[key] = val
        geoms.append(item)
    if geoms:
        body["geoms"] = geoms

    sites = []
    for site in body_el.findall("site"):
        item = {}
        for key, val in site.attrib.items():
            if key in {"pos", "quat", "size", "rgba"}:
                item[key] = _parse_floats(val)
            else:
                item[key] = val
        sites.append(item)
    if sites:
        body["sites"] = sites

    children = [_extract_body_from_xml(child) for child in body_el.findall("body")]
    if children:
        body["children"] = children
    handled = {"inertial", "freejoint", "joint", "geom", "site", "body"}
    extras = [_extract_raw_xml(child) for child in body_el if child.tag not in handled]
    if extras:
        body["extras"] = extras
    return body


def extract_spec_from_native_xml(appliance_name: str, native_xml: Path) -> dict[str, Any]:
    """Extract a declarative JSON appliance spec (geometry/density-driven, no <inertial>) from native.xml."""
    root = ET.parse(native_xml).getroot()
    spec: dict[str, Any] = {
        "schemaVersion": 1,
        "name": appliance_name,
        "title": root.get("model") or appliance_name,
        "inertiaMode": "density-from-geometry",
    }

    opt = root.find("option")
    if opt is not None and opt.attrib:
        spec["option"] = dict(opt.attrib)

    size = root.find("size")
    if size is not None and size.attrib:
        spec["size"] = dict(size.attrib)

    default_root = root.find("default")
    if default_root is not None:
        defaults: dict[str, Any] = {}
        g0 = default_root.find("geom")
        if g0 is not None:
            defaults.update(g0.attrib)
        j0 = default_root.find("joint")
        if j0 is not None:
            defaults["joint"] = dict(j0.attrib)
        classes = []
        for sub in default_root.findall("default"):
            cls_name = sub.get("class")
            if not cls_name:
                continue
            cls_obj: dict[str, Any] = {"name": cls_name}
            for child in sub:
                if child.attrib:
                    cls_obj[child.tag] = dict(child.attrib)
            classes.append(cls_obj)
        if classes:
            defaults["classes"] = classes
        if defaults:
            spec["defaults"] = defaults

    asset = root.find("asset")
    if asset is not None:
        assets_obj: dict[str, list[dict[str, Any]]] = {}
        for tag in ("texture", "material", "mesh"):
            items = [dict(el.attrib) for el in asset.findall(tag)]
            if items:
                assets_obj[tag] = items
        if assets_obj:
            spec["assets"] = assets_obj

    world = root.find("worldbody")
    if world is not None:
        world_geoms = []
        for geom in world.findall("geom"):
            item: dict[str, Any] = {}
            for key, val in geom.attrib.items():
                if key in {"pos", "quat", "fromto", "size", "rgba", "friction", "solref", "solimp"}:
                    item[key] = _parse_floats(val)
                else:
                    item[key] = val
            world_geoms.append(item)
        if world_geoms:
            spec["world_geoms"] = world_geoms

        world_sites = []
        for site in world.findall("site"):
            item = {}
            for key, val in site.attrib.items():
                if key in {"pos", "quat", "size", "rgba"}:
                    item[key] = _parse_floats(val)
                else:
                    item[key] = val
            world_sites.append(item)
        if world_sites:
            spec["world_sites"] = world_sites

        spec["bodies"] = [_extract_body_from_xml(b) for b in world.findall("body")]
        world_extras = [_extract_raw_xml(c) for c in world if c.tag not in {"geom", "site", "body"}]
        if world_extras:
            spec["world_extras"] = world_extras

    contact = root.find("contact")
    if contact is not None:
        excludes = [
            [ex.get("name", ""), ex.get("body1", ""), ex.get("body2", "")]
            for ex in contact.findall("exclude")
        ]
        if excludes:
            spec["excludes"] = excludes

    equality = root.find("equality")
    if equality is not None:
        eqs = [{"kind": child.tag, **child.attrib} for child in equality]
        if eqs:
            spec["equalities"] = eqs

    tendon = root.find("tendon")
    if tendon is not None:
        tens = []
        for child in tendon:
            t_item: dict[str, Any] = {"kind": child.tag, **child.attrib}
            t_children = [{"tag": sub.tag, **sub.attrib} for sub in child]
            if t_children:
                t_item["children"] = t_children
            tens.append(t_item)
        if tens:
            spec["tendons"] = tens

    actuator = root.find("actuator")
    if actuator is not None:
        acts = [{"kind": child.tag, **child.attrib} for child in actuator]
        if acts:
            spec["actuators"] = acts

    sensor = root.find("sensor")
    if sensor is not None:
        sens = [{"kind": child.tag, **child.attrib} for child in sensor]
        if sens:
            spec["sensors"] = sens

    return spec


def _collect_expected_masses(bodies: Sequence[Mapping[str, Any]], out: dict[str, float]) -> None:
    for body in bodies:
        if body.get("target_mass_kg") is not None:
            out[str(body["name"])] = float(body["target_mass_kg"])
        _collect_expected_masses(body.get("children", ()), out)


def verify_spec_in_mujoco(
    spec_path: Path,
    *,
    assets_root: Path,
    settle_seconds: float = 0.25,
) -> dict[str, Any]:
    """Compile a declarative spec with geometry-derived density/inertia and verify against MuJoCo 4.0."""
    import mujoco
    import numpy as np

    spec = json.loads(spec_path.read_text())
    name = str(spec["name"])
    xml_el = compile_spec_to_xml(spec, include_visuals=False)

    # Point compiler meshdir at the appliance directory when native.xml references collision meshes.
    appliance_dir = assets_root / name
    compiler_el = xml_el.find("compiler")
    if compiler_el is not None and appliance_dir.is_dir():
        compiler_el.set("meshdir", str(appliance_dir))

    # Assert zero hand-typed <inertial> tags in generated XML
    inertial_tags = list(xml_el.iter("inertial"))
    if inertial_tags:
        raise RuntimeError(f"{name}: generated XML unexpectedly contains {len(inertial_tags)} <inertial> tags")

    ET.indent(xml_el, space="  ")
    xml_text = ET.tostring(xml_el, encoding="unicode") + "\n"
    model = mujoco.MjModel.from_xml_string(xml_text)
    data = mujoco.MjData(model)
    mujoco.mj_forward(model, data)

    expected_masses: dict[str, float] = {}
    _collect_expected_masses(spec.get("bodies", ()), expected_masses)

    max_mass_err = 0.0
    for body_name, target_mass in expected_masses.items():
        bid = model.body(body_name).id
        actual_mass = float(model.body_mass[bid])
        err = abs(actual_mass - target_mass)
        max_mass_err = max(max_mass_err, err)
        if err > 1e-3:
            raise RuntimeError(
                f"{name}.{body_name}: density-derived mass {actual_mass:.6f} != target {target_mass:.6f}"
            )
        ix, iy, iz = [float(v) for v in model.body_inertia[bid]]
        if not (math.isfinite(ix) and math.isfinite(iy) and math.isfinite(iz)):
            raise RuntimeError(f"{name}.{body_name}: non-finite inertia {(ix, iy, iz)}")
        if ix <= 0.0 or iy <= 0.0 or iz <= 0.0:
            raise RuntimeError(f"{name}.{body_name}: non-positive inertia {(ix, iy, iz)}")
        tri = sorted((ix, iy, iz))
        if tri[0] + tri[1] + 1e-9 < tri[2]:
            raise RuntimeError(f"{name}.{body_name}: inertia violates triangle inequality {tri}")

    # Step briefly under gravity to verify numerical stability
    steps = max(1, int(round(settle_seconds / float(model.opt.timestep))))
    for _ in range(steps):
        mujoco.mj_step(model, data)
    if not (np.all(np.isfinite(data.qpos)) and np.all(np.isfinite(data.qvel))):
        raise RuntimeError(f"{name}: unstable rollout (NaN/Inf in qpos/qvel)")

    # Cross-check structural parity against assets/<name>/native.xml when available
    native_xml = assets_root / name / "native.xml"
    parity = None
    if native_xml.is_file():
        ref = mujoco.MjModel.from_xml_path(str(native_xml))
        if (model.nq, model.nv, model.nu, model.nsensor) != (ref.nq, ref.nv, ref.nu, ref.nsensor):
            raise RuntimeError(
                f"{name}: DOF/actuator/sensor mismatch {(model.nq, model.nv, model.nu, model.nsensor)} "
                f"vs native.xml {(ref.nq, ref.nv, ref.nu, ref.nsensor)}"
            )
        ref_joints = [ref.joint(i).name for i in range(ref.njnt)]
        got_joints = [model.joint(i).name for i in range(model.njnt)]
        if ref_joints != got_joints:
            raise RuntimeError(f"{name}: joint list mismatch {got_joints} vs {ref_joints}")
        ref_acts = [ref.actuator(i).name for i in range(ref.nu)]
        got_acts = [model.actuator(i).name for i in range(model.nu)]
        if ref_acts != got_acts:
            raise RuntimeError(f"{name}: actuator list mismatch {got_acts} vs {ref_acts}")
        parity = "exact-dofs-joints-actuators-sensors"

    return {
        "name": name,
        "spec_lines": len(spec_path.read_text().splitlines()),
        "inertial_tags": 0,
        "bodies_verified": len(expected_masses),
        "max_mass_error_kg": round(max_mass_err, 8),
        "nq": int(model.nq),
        "nv": int(model.nv),
        "nu": int(model.nu),
        "nsensor": int(model.nsensor),
        "settle_steps": steps,
        "parity": parity,
    }


def build_from_spec(
    spec_path: Path,
    *,
    output_dir: Path,
    run_blender_export: bool = False,
) -> Path:
    """Emit appliance.xml, model.xml, and verified native.xml from a declarative spec."""
    import mujoco
    import numpy as np

    spec = json.loads(spec_path.read_text())
    name = str(spec["name"])
    output_dir.mkdir(parents=True, exist_ok=True)

    if run_blender_export and spec.get("blend"):
        blend_path = ROOT / str(spec["blend"])
        body_names = [str(b["name"]) for b in spec.get("bodies", ())]
        if "bpy" in sys.modules:
            prepare_blender_assembly(blend_path, body_names, output_dir)
        else:
            run_blender(
                Path(__file__).resolve(),
                [str(spec_path), "--output-dir", str(output_dir), "--blender-export-only"],
            )

    xml_el = compile_spec_to_xml(spec, include_visuals=run_blender_export)
    write_xml(output_dir / "appliance.xml", xml_el)

    defaults = xml_el.find("default")
    asset = xml_el.find("asset") or ET.Element("asset")
    world = xml_el.find("worldbody")
    first_body = world.find("body") if world is not None else None
    if defaults is not None and first_body is not None:
        emit_standalone_models(
            output_dir,
            model_name=name,
            defaults=defaults,
            asset=asset,
            root_body=first_body,
            contact=xml_el.find("contact"),
            sensors=xml_el.find("sensor"),
        )

    export_and_verify_native_xml(
        output_dir,
        name,
        mujoco,
        np,
        scene_file="appliance.xml",
    )
    return output_dir / "native.xml"


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", nargs="?", help="Path to an appliance spec JSON file")
    parser.add_argument("--extract-all", action="store_true", help="Extract specs/*.json from assets/bakery-mujoco/*/native.xml")
    parser.add_argument("--verify-all", action="store_true", help="Compile and verify every specs/*.json in MuJoCo 4.0")
    parser.add_argument("--assets-root", type=Path, default=ROOT / "assets/bakery-mujoco")
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--blender-export", action="store_true")
    parser.add_argument("--blender-export-only", action="store_true")
    parser.add_argument("--report", type=Path, default=None)

    raw_args = list(argv) if argv is not None else (
        sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    )
    args = parser.parse_args(raw_args)

    if args.blender_export_only:
        spec = json.loads(Path(args.spec).read_text())
        blend_path = ROOT / str(spec["blend"])
        body_names = [str(b["name"]) for b in spec.get("bodies", ())]
        prepare_blender_assembly(blend_path, body_names, args.output_dir)
        return 0

    if args.extract_all:
        SPECS_DIR.mkdir(parents=True, exist_ok=True)
        extracted = []
        for native_xml in sorted(args.assets_root.glob("*/native.xml")):
            appliance_name = native_xml.parent.name
            if appliance_name.endswith("-workcell"):
                continue
            spec = extract_spec_from_native_xml(appliance_name, native_xml)
            out_path = SPECS_DIR / f"{appliance_name}.json"
            out_path.write_text(_format_compact_json(spec) + "\n")
            extracted.append(appliance_name)
        print(f"Extracted {len(extracted)} appliance specs to {SPECS_DIR}")
        return 0

    if args.verify_all:
        results = []
        for spec_path in sorted(SPECS_DIR.glob("*.json")):
            res = verify_spec_in_mujoco(spec_path, assets_root=args.assets_root)
            results.append(res)
            print(
                f"OK {res['name']}: {res['bodies_verified']} bodies, "
                f"max_mass_err={res['max_mass_error_kg']:.2e} kg, "
                f"nq={res['nq']} nv={res['nv']} nu={res['nu']} nsensor={res['nsensor']}, "
                f"{res['spec_lines']} lines ({res['parity']})"
            )
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(json.dumps({"count": len(results), "results": results}, indent=2) + "\n")
        print(f"Verified {len(results)} declarative appliance specs with 0 hand-typed <inertial> tags.")
        return 0

    if not args.spec:
        parser.error("Provide a spec JSON path, --extract-all, or --verify-all")

    spec_path = Path(args.spec)
    out_dir = args.output_dir or (args.assets_root / json.loads(spec_path.read_text())["name"])
    native_path = build_from_spec(spec_path, output_dir=out_dir, run_blender_export=args.blender_export)
    print(f"Built {native_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

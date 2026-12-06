"""Rebuild the pinned FANUC arm with MuJoCo's URDF importer, entirely offline."""

from pathlib import Path
import sys
import tempfile
import xml.etree.ElementTree as ET

import mujoco
import xacro

sys.path.insert(0, str(Path(__file__).resolve().parent))
from appliance_physics_kit import write_xml as kit_write_xml


ASSETS = Path(__file__).resolve().parents[2] / "assets" / "bakery-mujoco"
NOTICE = """Modified for CafeOS: collision-only URDF/MJCF conversion.
Derived from FANUC-CORPORATION/fanuc_description at
fb40c9803a826ba68c7c8e28ba904a25efa7fcd2.
SPDX-FileCopyrightText: 2025-2026, FANUC America Corporation
SPDX-FileCopyrightText: 2025-2026, FANUC CORPORATION
SPDX-License-Identifier: Apache-2.0
See vendor/fanuc/Apache-2.0.txt and README.md.
"""


def prepare_model() -> None:
    if mujoco.__version__ != "4.0.0":
        raise RuntimeError("Rebuild requires the pinned MuJoCo 4.0.0 environment.")

    expanded = xacro.process_file(str(ASSETS / "crx10ia.xacro"))
    robot = ET.fromstring(expanded.toxml())
    for link in robot.findall("link"):
        for visual in link.findall("visual"):
            link.remove(visual)
    for mesh in robot.findall(".//mesh"):
        mesh.set("filename", Path(mesh.attrib["filename"]).name)

    extension = ET.SubElement(robot, "mujoco")
    ET.SubElement(
        extension,
        "compiler",
        meshdir="vendor/fanuc/collision",
        fusestatic="false",
        discardvisual="true",
        balanceinertia="false",
    )
    kit_write_xml(ASSETS / "crx10ia.urdf", robot, comment=NOTICE, xml_declaration=True)
    model = mujoco.MjModel.from_xml_path(str(ASSETS / "crx10ia.urdf"))
    with tempfile.TemporaryDirectory(prefix="cafeos-mjcf-") as directory:
        converted = Path(directory) / "arm.xml"
        mujoco.mj_saveLastXML(str(converted), model)
        mjcf = ET.parse(converted).getroot()

    compiler = mjcf.find("compiler")
    if compiler is None:
        raise RuntimeError("MuJoCo conversion did not emit a compiler element.")
    compiler.set("meshdir", "vendor/fanuc/collision")
    kit_write_xml(ASSETS / "crx10ia.xml", mjcf, comment=NOTICE, xml_declaration=True)
    print("Rebuilt crx10ia.urdf and crx10ia.xml from the pinned local source.")


if __name__ == "__main__":
    prepare_model()

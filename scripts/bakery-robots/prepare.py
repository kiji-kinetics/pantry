"""Prepare pinned manufacturer descriptions without ROS or hardware."""

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import xacro

ASSETS = Path(__file__).resolve().parents[2] / "assets" / "bakery-robots"
VENDOR = ASSETS / "vendor"
FAIRINO_REVISION = "5bed0b0263c8f1e95f51aa45079f904d463c5c50"
FANUC_REVISION = "fb40c9803a826ba68c7c8e28ba904a25efa7fcd2"
UR_REVISION = "6662e15f32c23c12ece57d0050aee9a716e4fc41"
DOBOT_REVISION = "34a9fceae35d7a131e8c6b6e96882faab7e80f0a"
FANUC_NOTICE = """Derived from FANUC-CORPORATION/fanuc_description.
SPDX-FileCopyrightText: 2025-2026, FANUC America Corporation
SPDX-FileCopyrightText: 2025-2026, FANUC CORPORATION
SPDX-License-Identifier: Apache-2.0
Source revision: fb40c9803a826ba68c7c8e28ba904a25efa7fcd2
Modified for Kitchen: Xacro expansion, local mesh paths, Collada-to-OBJ/GLB
conversion, food-appearance materials, joint rig and MuJoCo inspection scene.
Standard-arm geometry and dynamics; food-version equivalence is unverified.
License: ../vendor/fanuc-crx10ial/LICENSES/Apache-2.0.txt
"""
SERVO_KP = (1500, 1500, 1000, 300, 200, 100)
SERVO_KV = (100, 100, 60, 15, 10, 5)

# Official manual 3.9.4, tables 2.4-5 and 2.4-7: a, d (metres), alpha (radians).
# These nominal DH dimensions differ slightly from the pinned FR5 CAD frames.
FAIRINO_DH = {
    "fairino5_v6": (
        (0, 0.152, np.pi / 2),
        (-0.425, 0, 0),
        (-0.395, 0, 0),
        (0, 0.102, np.pi / 2),
        (0, 0.102, -np.pi / 2),
        (0, 0.100, 0),
    ),
    "fairino10_v6": (
        (0, 0.180, np.pi / 2),
        (-0.700, 0, 0),
        (-0.586, 0, 0),
        (0, 0.159, np.pi / 2),
        (0, 0.114, -np.pi / 2),
        (0, 0.106, 0),
    ),
}

# Official FAIRINO V6 flange d6 offsets along wrist3 +Z (ISO 9409-1-50-4-M6).
FAIRINO_FLANGE_D6 = {
    "fairino5_v6": 0.100,
    "fairino10_v6": 0.106,
}

# Official FAIRINO V6 joint working ranges (radians):
# J1: +/-175 deg, J2: -265..+85 deg, J3: +/-160 deg, J4: -265..+85 deg,
# J5: +/-175 deg, J6: +/-175 deg.
FAIRINO_JOINT_RANGES = (
    (-np.deg2rad(175.0), np.deg2rad(175.0)),
    (-np.deg2rad(265.0), np.deg2rad(85.0)),
    (-np.deg2rad(160.0), np.deg2rad(160.0)),
    (-np.deg2rad(265.0), np.deg2rad(85.0)),
    (-np.deg2rad(175.0), np.deg2rad(175.0)),
    (-np.deg2rad(175.0), np.deg2rad(175.0)),
)

# Official FAIRINO V6 max joint velocities (rad/s):
# FR5: 180 deg/s on J1-J6. FR10: 120 deg/s on J1-J2, 180 deg/s on J3-J6.
FAIRINO_JOINT_VELOCITIES = {
    "fairino5_v6": tuple(float(np.deg2rad(180.0)) for _ in range(6)),
    "fairino10_v6": (
        float(np.deg2rad(120.0)),
        float(np.deg2rad(120.0)),
        float(np.deg2rad(180.0)),
        float(np.deg2rad(180.0)),
        float(np.deg2rad(180.0)),
        float(np.deg2rad(180.0)),
    ),
}

# Provisional actuator torque caps (N*m). FAIRINO does not publish per-axis
# continuous motor torque ratings in public manuals; upstream URDFs copy-pasted
# UR5 limits (150/28 Nm) onto both FR5 and FR10 (which cannot hold FR10's rated
# 10 kg payload). These provisional caps cover each arm's rated payload envelope
# (FR5: 5-7 kg, FR10: 10-14 kg) and are marked unrated via effort_limit_status.
FAIRINO_PROVISIONAL_EFFORTS = {
    "fairino5_v6": (150.0, 150.0, 150.0, 28.0, 28.0, 28.0),
    "fairino10_v6": (330.0, 330.0, 180.0, 56.0, 56.0, 56.0),
}

# Canonical per-joint harmonic-drive dynamics (uncalibrated simulation estimates):
# (damping N*m*s/rad, armature kg*m^2, frictionloss N*m) for J1..J6.
FAIRINO_JOINT_DYNAMICS = {
    "fairino5_v6": (
        (3.8, 0.050, 0.70),
        (4.2, 0.060, 0.80),
        (3.2, 0.040, 0.55),
        (2.2, 0.025, 0.35),
        (1.8, 0.020, 0.28),
        (1.4, 0.015, 0.20),
    ),
    "fairino10_v6": (
        (6.5, 0.090, 1.20),
        (7.5, 0.110, 1.40),
        (5.5, 0.070, 1.00),
        (2.8, 0.035, 0.45),
        (2.4, 0.028, 0.35),
        (1.8, 0.022, 0.25),
    ),
}


def joint_dynamics(spec: "RobotSpec") -> tuple[tuple[float, float, float], ...]:
    """Return canonical (damping, armature, frictionloss) per joint for `spec`."""
    return FAIRINO_JOINT_DYNAMICS.get(
        spec.source_name,
        ((1.0, 0.02, 0.0),) * 6,
    )


@dataclass(frozen=True)
class RobotSpec:
    slug: str
    title: str
    source_name: str
    home: tuple[float, ...]
    payload_kg: float
    reach_m: float
    revision: str


ROBOTS = (
    RobotSpec(
        "dobot-cr10",
        "DOBOT CR10",
        "cr10",
        (0, 0.3296, -1.3436, -0.3643, 1.6134, 0),
        10,
        1.3,
        DOBOT_REVISION,
    ),
    RobotSpec(
        "universal-robots-ur5e",
        "Universal Robots UR5e",
        "ur5e",
        (0, -1.15, 1.65, -2.07, -1.5708, 0),
        5,
        0.85,
        UR_REVISION,
    ),
    RobotSpec(
        "fanuc-crx10ial",
        "FANUC CRX-10iA/L — food appearance study",
        "crx10ia_l",
        (0, 0.3, 0.5, 0, -0.2, 0),
        10,
        1.418,
        FANUC_REVISION,
    ),
    RobotSpec(
        "fairino-fr10",
        "FAIRINO FR10",
        "fairino10_v6",
        (0, -1.15, 1.65, -2.07, -1.5708, 0),
        10,
        1.4,
        FAIRINO_REVISION,
    ),
    RobotSpec(
        "fairino-fr5",
        "FAIRINO FR5",
        "fairino5_v6",
        (0, -1.15, 1.65, -2.07, -1.5708, 0),
        5,
        0.922,
        FAIRINO_REVISION,
    ),
)


def source_robot(spec: RobotSpec) -> ET.Element:
    if spec.source_name == "cr10":
        return ET.parse(VENDOR / "dobot-cr10/dobot_rviz/urdf/cr10_robot.urdf").getroot()
    if spec.source_name == "ur5e":
        directory = VENDOR / "universal-robots-ur5e"
        # Expand package paths in memory; preserve the archived manufacturer files.
        macro = (
            (directory / "urdf/ur_macro.xacro")
            .read_text()
            .replace("$(find ur_description)", str(directory))
        )
        source = ET.fromstring(macro)
        namespace = "{http://wiki.ros.org/xacro}"
        ET.register_namespace("xacro", "http://wiki.ros.org/xacro")
        parameters = {
            "name": "ur5e",
            "tf_prefix": "",
            "parent": "world",
            "joint_limits_parameters_file": str(
                directory / "config/ur5e/joint_limits.yaml"
            ),
            "kinematics_parameters_file": str(
                directory / "config/ur5e/default_kinematics.yaml"
            ),
            "physical_parameters_file": str(
                directory / "config/ur5e/physical_parameters.yaml"
            ),
            "visual_parameters_file": str(
                directory / "config/ur5e/visual_parameters.yaml"
            ),
        }
        invocation = ET.SubElement(source, namespace + "ur_robot", parameters)
        ET.SubElement(invocation, "origin", xyz="0 0 0", rpy="0 0 0")
        document = xacro.parse(ET.tostring(source, encoding="unicode"))
        xacro.process_doc(document)
        robot = ET.fromstring(document.toxml())
        robot.remove(robot.find("joint[@name='base_joint']"))
        return robot
    if spec.source_name == "crx10ia_l":
        macro = (
            VENDOR
            / "fanuc-crx10ial/fanuc_crx_description/urdf/crx10ia_l_urdf_macro.xacro"
        )
        wrapper = f'''<robot name="crx10ia_l" xmlns:xacro="http://www.ros.org/wiki/xacro">
          <xacro:include filename="{macro}"/>
          <xacro:crx10ia_l parent="world" child="tool">
            <origin xyz="0 0 0" rpy="0 0 0"/>
          </xacro:crx10ia_l>
        </robot>'''
        document = xacro.parse(wrapper)
        xacro.process_doc(document)
        robot = ET.fromstring(document.toxml())
        # External attachment joints belong to the workcell, not the bare arm.
        for label in ("base_joint", "child_joint"):
            robot.remove(robot.find(f"joint[@name='{label}']"))
        return robot
    return ET.parse(
        VENDOR / "fairino" / "urdf" / f"{spec.source_name}.urdf"
    ).getroot()


def source_exclusions(spec: RobotSpec) -> list[tuple[str, str]]:
    if spec.source_name == "cr10":
        root = ET.parse(
            VENDOR / "dobot-cr10/cr10_moveit/config/cr10_robot.srdf"
        ).getroot()
        return [
            (element.get("link1"), element.get("link2"))
            for element in root.iter("disable_collisions")
        ]
    if spec.source_name == "ur5e":
        # The fixed base welds to the world, so MuJoCo's parent filter does not
        # remove the 0.5 mm overlap at the adjoining shoulder bearing.
        return [("base_link_inertia", "shoulder_link")]
    if spec.source_name == "crx10ia_l":
        # No upstream SRDF was supplied. MuJoCo filters adjacent links itself.
        return []
    if spec.source_name in FAIRINO_DH:
        # The fixed base welds to the world, so MuJoCo's parent filter does not
        # remove the bearing-lip overlap at base_link/shoulder_link (~5-6 mm).
        # Upstream MoveIt SRDF files also exclude non-adjacent pairs (base/upperarm
        # and shoulder/wrist1-3) that physically penetrate inside valid joint limits;
        # keep only the verified adjacent bearing overlap so self-collisions are caught.
        return [("base_link", "shoulder_link")]
    root = ET.parse(
        VENDOR / "fairino" / "srdf" / f"{spec.source_name}_robot.srdf"
    ).getroot()
    pairs = []
    for element in root.iter("disable_collisions"):
        first = element.attrib["link1"].replace("${prefix}", "")
        second = element.attrib["link2"].replace("${prefix}", "")
        pairs.append((first, second))
    return pairs


def write_xml(root: ET.Element, path: Path) -> None:
    ET.indent(root, space="  ")
    ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def correct_fairino_inertials(spec: RobotSpec, robot: ET.Element) -> None:
    """Express the supplied DH-frame inertials in the CAD's joint-local frames."""
    for joint, (a, d, alpha) in zip(
        robot.findall("joint"), FAIRINO_DH[spec.source_name], strict=True
    ):
        child = joint.find("child").attrib["link"]
        inertial = robot.find(f"link[@name='{child}']/inertial")
        origin = inertial.find("origin")
        if origin.attrib["rpy"] != "0 0 0":
            raise ValueError(f"Unexpected source inertial rotation: {child}")
        center = np.fromstring(origin.attrib["xyz"], sep=" ")
        sine, cosine = np.sin(alpha), np.cos(alpha)
        axes = np.array(((1, 0, 0), (0, cosine, -sine), (0, sine, cosine)))
        center = axes @ center + (a, 0, d)
        origin.set("xyz", " ".join(format(value, ".12g") for value in center))

        inertia = inertial.find("inertia")
        values = inertia.attrib
        tensor = np.array(
            (
                (float(values["ixx"]), float(values["ixy"]), float(values["ixz"])),
                (float(values["ixy"]), float(values["iyy"]), float(values["iyz"])),
                (float(values["ixz"]), float(values["iyz"]), float(values["izz"])),
            )
        )
        # The tensor stays at the COM: rotate its basis without a parallel-axis shift.
        tensor = axes @ tensor @ axes.T
        for key, row, column in (
            ("ixx", 0, 0),
            ("iyy", 1, 1),
            ("izz", 2, 2),
            ("ixy", 0, 1),
            ("ixz", 0, 2),
            ("iyz", 1, 2),
        ):
            inertia.set(key, format(tensor[row, column], ".12g"))


def prepare(spec: RobotSpec) -> ET.Element:
    destination = ASSETS / spec.slug
    destination.mkdir(parents=True, exist_ok=True)
    robot = source_robot(spec)
    if spec.source_name == "cr10":
        # RViz limits are zero placeholders. The sibling Gazebo model supplies
        # a 300 Nm simulation cap. Speeds use the CR10 product specification.
        for index, joint in enumerate(robot.findall("joint[@type='revolute']")):
            limit = joint.find("limit")
            limit.set("effort", "300")
            limit.set("velocity", str(np.deg2rad(120 if index < 2 else 180)))
            if index == 2:
                limit.set("lower", str(-np.deg2rad(160)))
                limit.set("upper", str(np.deg2rad(160)))
        # CAD terminates at Link6 z=0. The alias is a provisional mounting frame.
        ET.SubElement(robot, "link", name="flange")
        joint = ET.SubElement(robot, "joint", name="tool_mount", type="fixed")
        ET.SubElement(joint, "parent", link="Link6")
        ET.SubElement(joint, "child", link="flange")
    if spec.source_name == "crx10ia_l":
        robot.insert(0, ET.Comment(FANUC_NOTICE))
        (destination / "NOTICE").write_text(FANUC_NOTICE)
    if spec.source_name in FAIRINO_DH:
        correct_fairino_inertials(spec, robot)
        # Fix upstream FR5 wrist2_link collision <origins> typo without mutating vendor/.
        for bad in robot.findall(".//collision/origins"):
            bad.tag = "origin"
        # Apply exact official V6 joint ranges (+/-160 deg J3) and velocities
        # (FR10 J1-J2: 120 deg/s, J3-J6: 180 deg/s; FR5: 180 deg/s), plus
        # provisional torque caps covering rated payload envelopes.
        velocities = FAIRINO_JOINT_VELOCITIES[spec.source_name]
        efforts = FAIRINO_PROVISIONAL_EFFORTS[spec.source_name]
        for index, joint in enumerate(robot.findall("joint[@type='revolute']")):
            lower, upper = FAIRINO_JOINT_RANGES[index]
            limit = joint.find("limit")
            limit.set("lower", format(lower, ".12g"))
            limit.set("upper", format(upper, ".12g"))
            limit.set("velocity", format(velocities[index], ".12g"))
            limit.set("effort", format(efforts[index], ".12g"))
            safety = joint.find("safety_controller")
            if safety is not None:
                safety.set("soft_lower_limit", format(lower, ".12g"))
                safety.set("soft_upper_limit", format(upper, ".12g"))
        # Add explicit nominal DH d6 flange frame (ISO 9409-1-50-4-M6).
        d6 = FAIRINO_FLANGE_D6[spec.source_name]
        ET.SubElement(robot, "link", name="flange")
        flange_joint = ET.SubElement(robot, "joint", name="tool_mount", type="fixed")
        ET.SubElement(flange_joint, "origin", xyz=f"0 0 {format(d6, '.12g')}", rpy="0 0 0")
        ET.SubElement(flange_joint, "parent", link="wrist3_link")
        ET.SubElement(flange_joint, "child", link="flange")
    for mesh in robot.findall(".//mesh"):
        original = mesh.attrib["filename"]
        original = original.replace(
            "package://fairino_description/", "../vendor/fairino/"
        )
        original = original.replace(
            "package://fanuc_crx_description/",
            "../vendor/fanuc-crx10ial/fanuc_crx_description/",
        )
        original = original.replace(
            "package://ur_description/", "../vendor/universal-robots-ur5e/"
        )
        original = original.replace(
            "package://dobot_rviz/", "../vendor/dobot-cr10/dobot_rviz/"
        )
        mesh.set("filename", original)
        if not (destination / original).is_file():
            raise FileNotFoundError(original)
    robot.insert(
        0,
        ET.Comment(
            f"Prepared from source revision {spec.revision}: local mesh paths and expanded Xacro. FAIRINO alone receives the documented inertial correction. See README documentation for uncertainties."
        ),
    )
    write_xml(robot, destination / "robot.urdf")
    return robot


if __name__ == "__main__":
    for robot_spec in ROBOTS:
        prepare(robot_spec)
        print(f"Prepared {robot_spec.title}")

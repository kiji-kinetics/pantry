"""Shared MuJoCo cell for the two inverted rail-mounted FR10s. Z is up."""

import hashlib
import json
import math
import subprocess
import xml.etree.ElementTree as ET
from copy import deepcopy
from pathlib import Path

import mujoco as mj
import numpy as np
from lift import PIE, TAB, TIN, TRAY, box, model_xml, tab_contacts
from tray_heat import TrayCooling

ROOT = Path(__file__).resolve().parents[3]
ROBOT = ROOT / "assets/bakery-robots/fairino-fr10"
OVEN = ROOT / "assets/bakery-mujoco/two-arm-workcell/native.xml"
ARMS = ("loader", "unloader")
SHELF = ("mbco4_rail_3_left_ledge_col", "mbco4_rail_3_right_ledge_col")
CENTRES = [(-0.12, 0), (0, 0), (0.12, 0)]
AXES = ("rail", "j1", "j2", "j3", "j4", "j5", "j6")
JOINTS = json.loads((ROBOT / "joints.json").read_text())["joint_order"]
VELOCITY = np.array([1.5, *[j["source_velocity_rad_s"] for j in JOINTS]])
EFFORT = np.array([1500, *[j["source_effort_nm"] for j in JOINTS]])
# Assumed closed-loop servo stiffness and damping. The first axis is linear.
KP = np.array([95000, 11500, 14500, 11000, 3800, 3200, 2100])
KV = np.array([3900, 490, 580, 325, 58, 46, 27])


def motor(drives, name, kp, kv, limit):
    ET.SubElement(
        drives,
        "position",
        name=name,
        joint=name,
        kp=str(kp),
        kv=str(kv),
        forcerange=f"{-limit} {limit}",
    )


def add_oven(world):
    oven = ET.parse(OVEN).find(".//body[@name='mbco4_oven']")
    for geom in oven.findall("geom"):
        name = geom.get("name")
        if not name.startswith(
            (
                "mbco4_rail_",
                "mbco4_chamber_",
                "mbco4_baffle_stop",
                "mbco4_left_wall",
                "mbco4_right_cabinet",
                "mbco4_rear_plenum",
            )
        ):
            continue
        x, y, z = map(float, geom.get("pos").split())
        ET.SubElement(
            world,
            "geom",
            name=name,
            type="box",
            size=geom.get("size"),
            pos=f"{-0.09 - x} {0.14 + y} {0.85 + z}",
        )


def add_door(world, equality, config):
    lever = config["ovenLever"]
    door = ET.SubElement(world, "body", name="door", pos=".25 -.198 1.166")
    ET.SubElement(
        door,
        "joint",
        name="door",
        axis="0 0 1",
        range="0 1.92",
        damping="2.2",
        armature=".025",
        frictionloss=".8",
    )
    door.append(
        ET.fromstring(
            box((-0.268, 0.0025, 0), (0.54, 0.028, 0.488), 'name="door" mass="5.45"')
        )
    )
    handle = ET.SubElement(door, "body", name="handle", pos="-.486 -.012 -.01")
    ET.SubElement(
        handle,
        "joint",
        name="latch",
        axis="0 1 0",
        range="0 .52",
        stiffness="1.2",
        springref="-.2",
        solreflimit=".0006 1",
        damping=".18",
        armature=".001",
    )
    extension = 0.0295 + lever["extension"]
    handle.append(
        ET.fromstring(
            box(
                (0, -extension / 2, 0),
                (0.023, extension, 0.023),
                'name="spindle" mass=".16"',
            )
        )
    )
    length = lever["length"]
    rod = ET.SubElement(
        handle, "body", pos=f"0 {-extension} 0", euler=f"0 {lever['rest']} 0"
    )
    rod.append(
        ET.fromstring(
            box((0, 0, length / 2), (0.023, 0.017, length), 'name="lever" mass=".16"')
        )
    )
    swivel = ET.SubElement(
        rod, "body", pos=f"0 0 {length}", euler=f"0 {-lever['rest']} 0"
    )
    ET.SubElement(swivel, "joint", name="swivel", axis="0 1 0", armature=".001")
    ET.SubElement(
        equality,
        "joint",
        joint1="swivel",
        joint2="latch",
        polycoef="0 -1 0 0 0",
        solref=".001 1",
    )
    # The latch has the same locking pocket as both trays.
    tab = ET.SubElement(
        swivel,
        "body",
        name="adapter",
        pos=f"{0.164 - config['leverEnd']} 0 -.019",
        euler=f"0 0 {-math.pi / 2}",
    )
    tab.append(
        ET.fromstring(
            box((0, -0.164, 0.019), (0.044, 0.022, 0.029), 'name="latch_tab"')
        )
    )
    for side in (-1, 1):
        for i, part in enumerate(tab_contacts(side, True)):
            geom = ET.fromstring(part)
            geom.set("name", f"latch_tab_{side}_{i}")
            tab.append(geom)


def add_arm(world, drives, equality, robot, bench, arm, config):
    rail = config["rail"]
    base = ET.SubElement(
        world, "body", name=arm, pos=f"0 {-rail['z']} {rail['height']}"
    )
    ET.SubElement(
        base,
        "joint",
        name=arm + "_rail",
        type="slide",
        axis="1 0 0",
        range=f"{rail['left'] + 0.175} {rail['right'] - 0.175}",
        armature="1.8",
        damping="65",
    )
    base.append(
        ET.fromstring(
            box((0, 0, 0.064), (0.35, 0.24, 0.127), f'name="{arm}_carriage" mass="14"')
        )
    )
    root = deepcopy(robot)
    root.set("quat", "0 1 0 0" if arm == "loader" else "0 0 1 0")
    base.append(root)
    for body in root.iter("body"):
        for geom in body.findall("geom"):
            if geom.get("contype") == "0":
                body.remove(geom)
    wrist = root.find(".//body[@name='fairino-fr10__wrist3_link']")
    stage = deepcopy(bench.find("body[@name='stage']"))
    for joint in stage.findall("joint"):
        stage.remove(joint)
    clock = config["parallelClock"]
    reach = config["forkOffset"]
    stage.set(
        "pos",
        f"{reach * math.sin(clock)} {reach * math.cos(clock)} {config['toolHeight']}",
    )
    stage.set("euler", f"{math.pi} 0 {clock + math.pi}")
    ET.SubElement(
        stage,
        "inertial",
        pos="0 -.3236 .1324",
        mass=".75",
        diaginertia=".009 .0085 .0023",
    )
    stage.append(ET.fromstring(box((0, -reach, 0.078), (0.061, 0.054, 0.15))))
    wrist.append(stage)
    for node in root.iter():
        if node.get("name"):
            node.set(
                "name", arm + "_" + node.get("name").removeprefix("fairino-fr10__")
            )
    for i, geom in enumerate(stage.iter("geom")):
        geom.set("name", f"{arm}_tool_{i}")
    for j in stage.iter("joint"):
        j.set("damping", "1250")
        # Estimated motor response. The jaw force approaches its command over
        # time, including at release. MuJoCo integrates the same filter at any dt.
        ET.SubElement(
            drives,
            "general",
            name=j.get("name"),
            joint=j.get("name"),
            dyntype="filterexact",
            dynprm="0.020",
            ctrlrange="-100 100",
            forcerange="-100 100",
        )
    # A spring-backed insert travels outwards in the jaw frame. Move its
    # contact box off the rigid jaw and keep the total finger mass at 160 g.
    for finger in stage.findall("body"):
        side = finger.find("joint").get("name").removeprefix(arm + "_jaw")
        pad = finger.find("geom[@priority='2']")
        finger.remove(pad)
        finger.find("inertial").set("mass", ".120")
        insert = ET.SubElement(
            finger, "body", name=f"{arm}_insert{side}", pos=pad.get("pos")
        )
        ET.SubElement(
            insert,
            "joint",
            name=f"{arm}_compression{side}",
            type="slide",
            axis=f"{side} 0 0",
            range="0 .0007",
            stiffness="350000",
            damping="190",
            solreflimit=".0006 1",
        )
        # The same insert can deflect vertically as the tray loads its face.
        ET.SubElement(
            insert,
            "joint",
            name=f"{arm}_shear{side}",
            type="slide",
            axis="0 0 1",
            range="-.0015 .0015",
            stiffness="30000",
            damping="65",
            solreflimit=".0006 1",
        )
        pad.set("name", f"{arm}_pad{side}")
        pad.set("mass", ".040")
        pad.set("solref", ".0008 1")
        pad.set("pos", "0 0 0")
        insert.append(pad)
    # Split the 1.05 kg tool at the bearing. The guide and both linked
    # fingers pivot about the centre of the pickup pocket.
    guide = ET.Element("body", name=arm + "_guide")
    ET.SubElement(
        guide,
        "joint",
        name=arm + "_trim",
        type="hinge",
        axis="0 1 0",
        pos="0 -.164 .019",
        range="-.012 .012",
        armature=".0003",
        solreflimit=".001 1",
    )
    ET.SubElement(
        guide,
        "inertial",
        pos="0 -.311 .019",
        mass=".30",
        diaginertia=".00021 .00063 .00063",
    )
    for part in [stage.find("geom"), *stage.findall("body")]:
        stage.remove(part)
        guide.append(part)
    stage.append(guide)
    ET.SubElement(
        drives,
        "position",
        name=arm + "_trim",
        joint=arm + "_trim",
        kp="650",
        kv="1.9",
        ctrlrange="-.008 .008",
        forcerange="-2.4 2.4",
    )
    ET.SubElement(
        equality,
        "joint",
        joint1=arm + "_jaw-1",
        joint2=arm + "_jaw1",
        polycoef="0 1 0 0 0",
        solref=".0006 1",
    )
    for name, kp, kv, limit in zip(AXES, KP, KV, EFFORT, strict=True):
        motor(drives, arm + "_" + name, kp, kv, limit)


def split_tray(body, kind):
    body.remove(body.find("inertial"))
    front, rear = [
        ET.SubElement(body, "body", name=f"{kind}_{part}") for part in ("front", "rear")
    ]
    for section, end, y in ((front, "front", -0.055), (rear, "rear", 0.055)):
        ET.SubElement(
            section,
            "joint",
            name=f"{kind}_bend_{end}",
            type="hinge",
            axis="1 0 0",
            pos=f"0 {y} .0015",
            stiffness="1200",
            damping="1.4",
        )
        ET.SubElement(
            section,
            "joint",
            name=f"{kind}_twist_{end}",
            type="hinge",
            axis="0 1 0",
            pos=f"0 {y} .0015",
            stiffness="850",
            damping="1.8",
        )
    deck = body.find("geom")
    sheet = []
    for geom in body.findall("geom"):
        pos = np.fromstring(geom.get("pos"), sep=" ")
        size = np.fromstring(geom.get("size"), sep=" ")
        body.remove(geom)
        if size[1] == 0.15:
            # Split the deck and both long lips at the same two seams.
            for section, y, half in (
                (front, -0.1025, 0.0475),
                (body, 0, 0.055),
                (rear, 0.1025, 0.0475),
            ):
                piece = deepcopy(geom)
                part = section.get("name")
                suffix = "_deck" if geom is deck else f"_rim_{int(np.sign(pos[0]))}"
                piece.set("name", part + suffix)
                piece.set("pos", f"{pos[0]} {y} {pos[2]}")
                piece.set("size", f"{size[0]} {half} {size[2]}")
                section.append(piece)
                sheet.append(piece)
        elif abs(pos[1]) == 0.148:
            (front if pos[1] < 0 else rear).append(geom)
            sheet.append(geom)
        else:
            front.append(geom)
            if pos[1] == -0.164 and pos[0] == 0:
                geom.set("name", kind + "_tab_core")
                geom.set("mass", str(TAB))
            else:
                geom.set("mass", "0")
    # MuJoCo computes each section's inertia from its share of sheet volume.
    volume = sum(8 * np.prod(np.fromstring(g.get("size"), sep=" ")) for g in sheet)
    for geom in sheet:
        geom.set("density", str(TRAY / volume))


def add_load(world, bench, kind, target):
    xyz = np.array([target[0], -target[2], target[1]])
    for part in ("tray", "pie0", "pie1", "pie2"):
        body = deepcopy(bench.find(f"body[@name='{part}']"))
        name = f"{kind}_{part}"
        body.set("name", name)
        offset = np.fromstring(body.get("pos", "0 0 0"), sep=" ")
        body.set("pos", " ".join(map(str, xyz + offset)))
        for i, geom in enumerate(body.findall("geom")):
            geom.set("name", f"{name}_{i}")
            if kind == "baked" and part != "tray":
                fraction = float(geom.get("mass")) / (PIE + TIN)
                geom.set("mass", str(fraction * (PIE + TIN - 0.025)))
        if part == "tray":
            for i, geom in enumerate(body.findall("geom")):
                if float(geom.get("pos").split()[1]) < -0.152:
                    geom.set("name", f"{kind}_tab_{i}")
                    # Select friction at the tray interface independently of
                    # the latch. Keep the existing pad contact response.
                    geom.set("priority", "3")
                    geom.set("solref", ".0008 1")
                    geom.set("friction", ".6 0 0")
            split_tray(body, kind)
        world.append(body)


def scene(config, hz):
    xml = ET.fromstring(model_xml(False, 0.6, 1 / hz, 0.0015, 100, True, 0, CENTRES))
    bench = xml.find("worldbody")
    xml.remove(bench)
    equality = xml.find("equality")
    equality.clear()
    world = ET.SubElement(xml, "worldbody")
    robot = ET.parse(ROBOT / "robot.xml")
    asset = ET.SubElement(xml, "asset")
    for mesh in robot.iter("mesh"):
        if mesh.get("name").endswith("__collision"):
            mesh.set("file", str(ROBOT / mesh.get("file")))
            asset.append(mesh)
    drives = ET.SubElement(xml, "actuator")
    ET.SubElement(world, "geom", name="floor", type="plane", size="0 0 .05")
    world.append(
        ET.fromstring(
            box((0, -config["wallZ"] + 0.05, 1.35), (24, 0.1, 2.7), 'name="wall"')
        )
    )
    for station in config["stations"].values():
        for part in station["parts"]:
            x, y, z = part["center"]
            w, h, d = part["size"]
            center = (station["x"] + x, -station["z"] - z, y)
            world.append(
                ET.fromstring(box(center, (w, d, h), f'name="{part["name"]}"'))
            )
    rail = config["rail"]
    world.append(
        ET.fromstring(
            box(
                (
                    (rail["left"] + rail["right"]) / 2,
                    -rail["z"],
                    rail["height"] + 0.184,
                ),
                (rail["right"] - rail["left"], 0.192, 0.092),
                'name="beam"',
            )
        )
    )
    add_oven(world)
    # A deck rests across several nearly coplanar contacts. Give the steel
    # supports a longer response than the tins to avoid impulsive edge loads.
    for surface in world.findall("geom"):
        if surface.get("name") in (*SHELF, "rack", "prep"):
            surface.set("priority", "1")
            surface.set("solref", ".003 1")
            surface.set("solimp", ".90 .99 .0002")
    add_door(world, equality, config)
    for arm in ARMS:
        add_arm(
            world, drives, equality, robot.find("worldbody/body"), bench, arm, config
        )
    add_load(world, bench, "fresh", config["targets"]["Prep"])
    add_load(world, bench, "baked", config["targets"]["Oven"])
    return xml


def expand_baked_tray(xml, profile):
    front, centre, rear = profile["scales"]
    for name, scale in (("front", front), ("tray", centre), ("rear", rear)):
        panel = xml.find(f".//body[@name='baked_{name}']")
        translation = np.zeros(3)
        for joint in panel.findall("joint"):
            pivot = np.fromstring(joint.get("pos"), sep=" ")
            joint.set("pos", " ".join(map(str, pivot * centre)))
            translation = pivot * (centre - scale)
        for geom in panel.findall("geom"):
            pos = np.fromstring(geom.get("pos"), sep=" ")
            size = np.fromstring(geom.get("size"), sep=" ")
            geom.set("pos", " ".join(map(str, pos * scale + translation)))
            geom.set("size", " ".join(map(str, size * scale)))
            # Keep the mass of each section constant as its volume changes.
            if "density" in geom.attrib:
                geom.set("density", str(float(geom.get("density")) / scale**3))


def bend_tab(xml, roll):
    # Rotate the pocket walls, flares and contact faces as one rigid part.
    front = xml.find(".//body[@name='baked_front']")
    core = front.find("geom[@name='baked_tab_core']")
    origin = np.fromstring(core.get("pos"), sep=" ")
    c, s = math.cos(roll), math.sin(roll)
    rotation = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    for geom in front.findall("geom"):
        if geom.get("name").startswith("baked_tab_"):
            pos = np.fromstring(geom.get("pos"), sep=" ")
            yaw = geom.get("euler", "0 0 0").split()[2]
            geom.set("pos", " ".join(map(str, origin + rotation @ (pos - origin))))
            geom.set("euler", f"0 {roll} {yaw}")


def build(config, hz, *, profile=None, tab_roll=0):
    xml = scene(config, hz)
    if profile is not None:
        expand_baked_tray(xml, profile)
    if tab_roll:
        bend_tab(xml, tab_roll)
    return mj.MjModel.from_xml_string(ET.tostring(xml, encoding="unicode"))


def empty_tin():
    # Uniform sheet thickness. Approximate the tin with a disk and an open
    # cylindrical wall. The model's first principal axis is vertical.
    radius = 0.048
    height = 0.033
    wall = TIN * (2 * height) / (radius + 2 * height)
    base = TIN - wall
    centre = wall * height / (2 * TIN)
    axial = (wall + base / 2) * radius**2
    transverse = (
        axial / 2
        + wall * (height**2 / 12 + (height / 2 - centre) ** 2)
        + base * centre**2
    )
    return {"mass": TIN, "height": centre, "inertia": [axial, transverse, transverse]}


def export():
    """Ship model inputs only. The native engine owns all measured poses."""
    folder = ROOT / "assets/bakery-mujoco/overhead-workcell"
    folder.mkdir(parents=True, exist_ok=True)
    path = json.loads(
        subprocess.check_output(["node", Path(__file__).with_name("overhead-path.mjs")])
    )
    xml = scene(path, 4000)
    files = [folder / "native.xml", folder / "setup.json"]
    for mesh in xml.iter("mesh"):
        source = Path(mesh.get("file"))
        files.append(source)
        mesh.set("file", "../../" + source.relative_to(ROOT / "assets").as_posix())
    ET.indent(xml)
    ET.ElementTree(xml).write(files[0], encoding="utf-8")
    for name in ("hot", "uneven", *path["tabRolls"]):
        heated = deepcopy(xml)
        expand_baked_tray(heated, path["hot" if name == "hot" else "uneven"])
        if name in path["tabRolls"]:
            bend_tab(heated, path["tabRolls"][name])
        file = folder / f"{name}.xml"
        ET.ElementTree(heated).write(file, encoding="utf-8")
        files.append(file)
    setup = {
        key: path[key]
        for key in (
            "hz",
            "loader",
            "unloader",
            "targets",
            "depth_gain",
            "rack_gain",
            "hot",
            "uneven",
            "cooling",
        )
    }
    setup["velocity"] = VELOCITY.tolist()
    setup["empty_tin"] = empty_tin()
    cold = mj.MjModel.from_xml_path(str(files[0]))
    setup["cycles"] = TrayCooling(
        cold, path["cooling"], [path["cooling"]["room"]] * 3
    ).condition(12)
    files[1].write_text(json.dumps(setup, separators=(",", ":"), allow_nan=False))
    manifest = {
        file.relative_to(ROOT).as_posix(): hashlib.sha256(file.read_bytes()).hexdigest()
        for file in files
    }
    (folder / "manifest.json").write_text(
        json.dumps(manifest, sort_keys=True, indent=2) + "\n"
    )
    print(folder)


if __name__ == "__main__":
    export()

import {
  gripInterface,
  toolHeight,
  forkOffset,
  leverEnd,
} from "./transfer.mjs";
const { tabHeight, tabDistance } = gripInterface;

export class ParallelGripper {
  constructor({ THREE, block, finish, lockingTab = true, grooved = false }) {
    this.THREE = THREE;
    this.block = block;
    this.finish = finish;
    this.lockingTab = lockingTab;
    this.grooved = grooved;
  }
  addGripTab(parent) {
    const { THREE, block, finish, lockingTab } = this;
    const tab = new THREE.Group();
    tab.name = lockingTab ? "Locking pickup tab" : "Ribbed pickup tab";
    parent.add(tab);
    const steel = finish(0xc7d1d6, 0.61, 0.29);
    const copper = finish(0xd47b35, 0.38, 0.36);
    block(tab, steel, gripInterface.core, 0.029, 0.022, 0, 0, 0, 0.002);
    for (const side of [-1, 1]) {
      if (!lockingTab) {
        block(tab, copper, 0.003, 0.005, 0.018, side * 0.0235, 0, 0, 0.0007);
        continue;
      }
      for (const end of [-1, 1]) {
        block(
          tab,
          copper,
          0.004,
          0.0025,
          0.022,
          side * 0.024,
          end * 0.016,
          0,
          0.0002,
        );
        block(
          tab,
          copper,
          0.002,
          0.0295,
          0.00125,
          side * 0.023,
          0,
          end * 0.010375,
          0.0002,
        );
        block(
          tab,
          copper,
          0.0024,
          0.0295,
          0.0011,
          side * 0.025,
          0,
          end * 0.010875,
          0.0002,
        ).rotation.y = -side * end * 0.49;
      }
    }
    block(tab, copper, 0.033, 0.002, 0.017, 0, 0.015, 0, 0.001);
    return tab;
  }
  gripLever(spindle, { rest, extension, length }) {
    const { THREE, block, finish } = this;

    const steel = finish(0xbac7ce, 0.66, 0.24);
    const navy = finish(0x152e45, 0.4, 0.31);
    const lever = new THREE.Group();
    lever.name = "Raised latch lever";
    lever.position.z = 0.0295 + extension;
    if (extension > 0)
      block(lever, steel, 0.023, 0.023, extension, 0, 0, -extension / 2, 0.003);
    lever.rotation.z = rest;
    spindle.add(lever);
    block(lever, steel, 0.023, length, 0.017, 0, length / 2, 0, 0.004);
    const bearing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.023, 0.03, 32),
      navy,
    );
    bearing.rotation.x = Math.PI / 2;
    bearing.position.y = length;
    lever.add(bearing);
    const swivel = new THREE.Group();
    swivel.name = "Level grip adapter";
    swivel.position.y = length;
    lever.add(swivel);
    block(swivel, steel, 0.046, 0.018, 0.018, 0.023, 0, 0);
    const tab = this.addGripTab(swivel);
    tab.position.x = leverEnd;
    tab.rotation.y = Math.PI / 2;
    return swivel;
  }

  fingertip(carrier, side) {
    const { THREE, block, finish, grooved: keyed } = this;
    const tip = new THREE.Group();
    tip.name = keyed ? "Grooved insert" : "Flat insert";
    carrier.add(tip);
    const face = finish(keyed ? 0xd5843a : 0x337e80, 0.18, 0.34);
    const pad = finish(0x20262b, 0, 0.91);
    const fastener = finish(0x7f8994, 0.9, 0.26);
    block(tip, face, 0.012, 0.036, 0.045, 0, 0, 0.0115, 0.002);
    for (const y of [-0.009, 0.009]) {
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0038, 0.0038, 0.003, 32),
        fastener,
      );
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(side * 0.007, y, -0.002);
      tip.add(bolt);
      const socket = new THREE.Mesh(new THREE.CircleGeometry(0.0019, 6), pad);
      socket.rotation.y = (side * Math.PI) / 2;
      socket.position.set(side * 0.00852, y, -0.002);
      tip.add(socket);
    }
    const insert = new THREE.Group();
    insert.name = "Grip pad";
    insert.position.set(-side * 0.006, 0, 0.025);
    tip.add(insert);
    const { padThickness, padHeight, padDepth } = gripInterface;
    for (const y of keyed ? [-0.009, 0.009] : [0]) {
      block(
        insert,
        pad,
        padThickness,
        keyed ? 0.011 : padHeight,
        padDepth,
        (-side * padThickness) / 2,
        y,
        0,
        0.0005,
      );
    }
    return insert;
  }

  parallelHead(tool, seat, steel, dark, orange) {
    const { THREE, block } = this;
    const head = new THREE.Group();
    head.name = "Parallel gripper";
    head.position.y = tabHeight - toolHeight;
    tool.add(head);
    block(head, dark, 0.143, 0.061, 0.068, 0, 0, 0.024, 0.009);
    block(head, steel, 0.141, 0.042, 0.01, 0, 0, 0.059, 0.002);
    block(head, dark, 0.124, 0.017, 0.004, 0, 0, 0.065, 0.001);
    block(head, orange, 0.055, 0.004, 0.032, 0, 0.031, 0.021, 0.002);
    const fingers = [];
    for (const side of [-1, 1]) {
      const jaw = new THREE.Group();
      jaw.name = side < 0 ? "Left jaw" : "Right jaw";
      head.add(jaw);
      block(jaw, dark, 0.027, 0.036, 0.019, 0, 0, 0.076, 0.003);
      block(jaw, steel, 0.015, 0.026, 0.065, 0, 0, 0.112, 0.003);
      const socket = new THREE.Group();
      socket.position.z = forkOffset - tabDistance - 0.025;
      jaw.add(socket);
      const pad = this.fingertip(socket, side);
      fingers.push({ side, jaw, pad });
    }
    seat.rotation.y = Math.PI;
    return fingers;
  }

  mountTool(wrist, flangeClock) {
    const { THREE, block, finish } = this;
    const mount = new THREE.Group();
    mount.rotation.x = Math.PI;
    wrist.add(mount);
    const tool = new THREE.Group();
    mount.add(tool);
    tool.rotation.y = flangeClock;
    const steel = finish(0xaebdc4, 0.65, 0.29);
    const dark = finish(0x22394c, 0.4, 0.32);
    const orange = finish(0xd8723f, 0.25, 0.42);
    block(tool, orange, 0.092, 0.025, 0.087, 0, -0.126, 0, 0.009);
    block(tool, dark, 0.061, 0.15, 0.054, 0, -0.212, 0, 0.006);
    const seat = new THREE.Group();
    seat.position.set(0, -toolHeight, forkOffset);
    tool.add(seat);
    return { mount, seat, tool, steel, dark, orange };
  }
  setJawGap(fingers, grip) {
    const { THREE, lockingTab, grooved } = this;
    const closed = lockingTab || grooved ? gripInterface.core : 0.05;
    const opening = THREE.MathUtils.lerp(gripInterface.open, closed, grip);
    for (const finger of fingers)
      finger.jaw.position.x = finger.side * (opening / 2 + 0.012);
    return Math.round(opening * 1000);
  }
}

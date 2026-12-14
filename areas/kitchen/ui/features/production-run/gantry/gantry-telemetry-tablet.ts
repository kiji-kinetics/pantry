import * as THREE from "three";
import type { GantrySample } from "@kiji-kinetics/production-simulation/recipes/gantry/sample";

const HISTORY_LEN = 72;
const MIN_REDRAW_MS = 80; // ~12.5 Hz cap so GPU texture uploads stay lightweight

/**
 * Diegetic wall-mounted Kiji Gantry telemetry tablet placed on the tiled
 * backsplash between the prep table and the Maruzen MBCO-4ME oven.
 * Renders real-time scrolling contact/tilt waveforms and phase diagnostics
 * onto an emissive glass-fronted CanvasTexture.
 */
export class GantryTelemetryTablet {
  readonly group: THREE.Group;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly screenMat: THREE.MeshStandardMaterial;
  private readonly touchHistory: number[] = [];
  private readonly tiltHistory: number[] = [];
  private readonly forceHistory: number[] = [];
  private lastDrawAt = -Infinity;
  private lastStep = -1;

  constructor(private readonly mountLabel: string) {
    this.group = new THREE.Group();
    this.group.name = "kiji_telemetry_tablet";

    const width = 0.34;
    const height = 0.22;
    const depth = 0.014;

    const bezelMat = new THREE.MeshStandardMaterial({
      color: 0x1c1f24,
      metalness: 0.72,
      roughness: 0.28,
    });
    const bracketMat = new THREE.MeshStandardMaterial({
      color: 0x8e959c,
      metalness: 0.85,
      roughness: 0.3,
    });

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.018, height + 0.018, depth),
      bezelMat,
    );
    body.castShadow = true;
    body.receiveShadow = true;
    this.group.add(body);

    const mountArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.022),
      bracketMat,
    );
    mountArm.position.set(0, 0, -0.016);
    this.group.add(mountArm);

    this.canvas = document.createElement("canvas");
    this.canvas.width = 512;
    this.canvas.height = 332;
    this.ctx = this.canvas.getContext("2d");

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    this.screenMat = new THREE.MeshStandardMaterial({
      map: this.texture,
      emissiveMap: this.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.72,
      roughness: 0.14,
      metalness: 0.08,
    });

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      this.screenMat,
    );
    screen.position.set(0, 0, depth * 0.5 + 0.0008);
    this.group.add(screen);

    // Subtle glass reflection sheen over the display
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 0.006, height + 0.006),
      glassMat,
    );
    glass.position.set(0, 0, depth * 0.5 + 0.0018);
    glass.userData.excludeFromAo = true;
    this.group.add(glass);

    // Mount on rear tiled wall (Y-up Three.js coords: x=-0.06, y=1.34, z=-0.995)
    // Clear of prep table (-0.88), oven (+0.58), and robot reach envelope.
    this.group.position.set(-0.08, 1.38, -0.99);
    this.group.rotation.y = 0.08;
    this.drawIdle();
  }

  update(sample: GantrySample, now: number): void {
    if (sample.step < this.lastStep) {
      this.touchHistory.length = 0;
      this.tiltHistory.length = 0;
      this.forceHistory.length = 0;
    }
    this.lastStep = sample.step;

    const totalTouch = sample.ovenRailTouchN.reduce((sum, n) => sum + n, 0);
    const wristMag =
      sample.wristForceN !== undefined
        ? Math.hypot(
            sample.wristForceN[0],
            sample.wristForceN[1],
            sample.wristForceN[2],
          )
        : sample.traySpeedMS * 20;

    this.pushValue(this.touchHistory, totalTouch);
    this.pushValue(this.tiltHistory, sample.trayTiltDeg);
    this.pushValue(this.forceHistory, wristMag);

    if (now - this.lastDrawAt < MIN_REDRAW_MS) return;
    this.lastDrawAt = now;
    this.draw(sample, totalTouch, wristMag);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    this.texture.dispose();
    this.group.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        if (Array.isArray(node.material)) {
          for (const m of node.material) m.dispose();
        } else {
          node.material.dispose();
        }
      }
    });
  }

  private pushValue(buf: number[], value: number): void {
    buf.push(Number.isFinite(value) ? value : 0);
    if (buf.length > HISTORY_LEN) buf.shift();
  }

  private drawIdle(): void {
    const ctx = this.ctx;
    if (ctx === null) return;
    ctx.fillStyle = "#101419";
    ctx.fillRect(0, 0, 512, 332);
    ctx.fillStyle = "#e8edf2";
    ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("KIJI GANTRY · READY", 20, 38);
    ctx.fillStyle = "#7c8b99";
    ctx.font = "14px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`${this.mountLabel} · 500 Hz MuJoCo WASM`, 20, 64);
    this.texture.needsUpdate = true;
  }

  private draw(sample: GantrySample, totalTouch: number, wristMag: number): void {
    const ctx = this.ctx;
    if (ctx === null) return;
    const W = 512;
    const H = 332;

    ctx.fillStyle = "#0e1217";
    ctx.fillRect(0, 0, W, H);

    // Header bar
    ctx.fillStyle = "#161d26";
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = "#e8eef5";
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("KIJI GANTRY", 16, 28);

    ctx.fillStyle = "#7e8ea0";
    ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(this.mountLabel, 136, 28);

    // Status pill
    const statusColor =
      sample.outcome?.kind === "failed"
        ? "#ef4444"
        : sample.outcome?.kind === "completed"
          ? "#22c55e"
          : sample.control.task === "idle"
            ? "#38bdf8"
            : "#f59e0b";
    const statusText =
      sample.outcome?.kind === "failed"
        ? "HALTED"
        : sample.outcome?.kind === "completed"
          ? "PASS"
          : sample.control.task === "idle"
            ? "READY"
            : "LIVE 500Hz";

    ctx.fillStyle = statusColor;
    ctx.beginPath();
    ctx.arc(W - 108, 23, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#eef3f8";
    ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(statusText, W - 96, 28);

    // Phase subtitle
    ctx.fillStyle = "#9fb0c2";
    ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";
    const phaseText = sample.control.phase.slice(0, 44);
    ctx.fillText(phaseText, 16, 70);

    // Scrolling oscilloscope chart box
    const gx = 16;
    const gy = 84;
    const gw = W - 32;
    const gh = 148;
    ctx.fillStyle = "#090c10";
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = "#1e2a38";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i += 1) {
      const y = gy + (gh * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx + gw, y);
      ctx.stroke();
    }
    for (let i = 1; i < 6; i += 1) {
      const x = gx + (gw * i) / 6;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x, gy + gh);
      ctx.stroke();
    }
    ctx.strokeStyle = "#2b3a4b";
    ctx.strokeRect(gx, gy, gw, gh);

    this.plotSeries(ctx, this.touchHistory, gx, gy, gw, gh, 40, "#f59e0b");
    this.plotSeries(ctx, this.tiltHistory, gx, gy, gw, gh, 8, "#2dd4bf");
    this.plotSeries(ctx, this.forceHistory, gx, gy, gw, gh, 45, "#fb7185");

    // Legend row
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#f59e0b";
    ctx.fillText(`RAIL ${totalTouch.toFixed(1)}N`, 20, 250);
    ctx.fillStyle = "#2dd4bf";
    ctx.fillText(`TILT ${sample.trayTiltDeg.toFixed(2)}°`, 160, 250);
    ctx.fillStyle = "#fb7185";
    const forceLabel =
      sample.wristForceN !== undefined
        ? `WRIST ${wristMag.toFixed(1)}N`
        : `VEL ${sample.traySpeedMS.toFixed(2)}m/s`;
    ctx.fillText(forceLabel, 300, 250);

    // Bottom KPI cards
    const doorDeg = (sample.doorRad * 180) / Math.PI;
    const kpis: readonly [string, string][] = [
      ["RAIL X", `${sample.railX.toFixed(3)} m`],
      ["DOOR", `${doorDeg.toFixed(0)}°`],
      ["TRAYS", `${sample.activeTrayIndex + 1}/${sample.trayCount}`],
      ["CONTACTS", `${sample.unexpectedArmContacts}`],
    ];
    const cardW = (W - 32 - 24) / 4;
    for (let i = 0; i < kpis.length; i += 1) {
      const [label, val] = kpis[i]!;
      const cx = 16 + i * (cardW + 8);
      const cy = 264;
      ctx.fillStyle = "#141b24";
      ctx.fillRect(cx, cy, cardW, 52);
      ctx.strokeStyle = "#233040";
      ctx.strokeRect(cx, cy, cardW, 52);
      ctx.fillStyle = "#7c8ea0";
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(label, cx + 8, cy + 18);
      ctx.fillStyle =
        label === "CONTACTS" && sample.unexpectedArmContacts > 0
          ? "#ef4444"
          : "#eef3f8";
      ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(val, cx + 8, cy + 40);
    }

    this.texture.needsUpdate = true;
  }

  private plotSeries(
    ctx: CanvasRenderingContext2D,
    values: readonly number[],
    x: number,
    y: number,
    w: number,
    h: number,
    maxVal: number,
    color: string,
  ): void {
    if (values.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < values.length; i += 1) {
      const px = x + (i / (HISTORY_LEN - 1)) * w;
      const norm = Math.max(0, Math.min(1, values[i]! / maxVal));
      const py = y + h - 6 - norm * (h - 12);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

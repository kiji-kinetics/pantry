import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { PhysicsModel } from "./physics-model";

const MESSAGES = defineMessages({
  en: {
    summary: "Inspect oven door",
    angle: "Preview door angle (degrees)",
    restore: "Return to recorded door pose",
    recorded: "Recorded door pose. Moving the slider pauses playback.",
    note: "Preview only. The dashed envelope shows the modeled door-opening space. An envelope overlap alone is unchecked; red findings require intersecting solids at an identified angle. Access space and manufacturer clearances remain unknown. This pose cannot become simulation evidence.",
    restored: "Recorded door pose restored.",
    preview: (degrees: number) =>
      `Door preview · ${degrees}° · Playback paused`,
  },
  ja: {
    summary: "オーブンの扉を確認",
    angle: "扉の角度をプレビュー（度）",
    restore: "記録された扉の位置に戻す",
    recorded: "記録された扉の位置です。スライダーを動かすと再生が止まります。",
    note: "プレビューだけです。破線の範囲は、モデルにある扉の開閉スペースです。範囲が重なるだけでは未確認です。赤い結果は、特定の角度で形状がぶつかる場合だけです。作業スペースとメーカーの必要な間隔はわかりません。この位置はシミュレーションの根拠にできません。",
    restored: "記録された扉の位置に戻しました。",
    preview: (degrees) => `扉のプレビュー · ${degrees}° · 再生を一時停止中`,
  },
});

/** Presentation-only articulation. The recorded model is restored on every exit. */
export class DoorInspection {
  readonly element = document.createElement("details");
  private readonly angle = document.createElement("input");
  private readonly status = document.createElement("p");
  private readonly restore = document.createElement("button");
  private readonly opening = document.createElement("p");
  private previewDegrees: number | null = null;

  constructor(
    private readonly model: PhysicsModel,
    private readonly pause: () => void,
    private readonly changed: () => void,
    private readonly control: ((degrees: number | null) => void) | null,
  ) {
    const text = MESSAGES[portalLanguage()];
    this.element.className = "spatial-door-inspection";
    const summary = document.createElement("summary");
    summary.textContent = text.summary;
    const label = document.createElement("label");
    label.append(text.angle);
    this.angle.type = "range";
    this.angle.min = "0";
    this.angle.max = "110";
    this.angle.step = "1";
    this.angle.value = String(
      Math.round(((model.recordedDoorAngle() ?? 0) * 180) / Math.PI),
    );
    this.angle.addEventListener("input", this.preview.bind(this));
    label.append(this.angle);
    this.restore.type = "button";
    this.restore.textContent = text.restore;
    this.restore.disabled = true;
    this.restore.addEventListener("click", this.restorePose.bind(this));
    this.status.setAttribute("role", "status");
    this.status.textContent = text.recorded;
    const note = document.createElement("p");
    note.textContent = text.note;
    this.element.append(
      summary,
      this.opening,
      label,
      this.status,
      this.restore,
      note,
    );
    this.element.addEventListener("toggle", this.toggled.bind(this));
  }

  private preview(): void {
    this.requestPreview(this.angle.valueAsNumber);
  }

  private toggled(): void {
    this.opening.textContent = this.model.inspectDoorOpening(this.element.open);
    if (!this.element.open) this.close();
    this.changed();
  }

  private restorePose(): void {
    this.requestPreview(null);
  }

  reset(): boolean {
    return this.setPreview(null);
  }

  close(): void {
    if (this.previewDegrees !== null) this.requestPreview(null);
  }

  setPreview(degrees: number | null): boolean {
    if (degrees === this.previewDegrees) return false;
    this.previewDegrees = degrees;
    this.model.previewDoor(degrees === null ? null : (degrees * Math.PI) / 180);
    if (degrees === null) {
      this.angle.value = String(
        Math.round(((this.model.recordedDoorAngle() ?? 0) * 180) / Math.PI),
      );
      this.status.textContent = MESSAGES[portalLanguage()].restored;
    } else {
      this.element.open = true;
      this.angle.value = String(degrees);
      this.status.textContent = MESSAGES[portalLanguage()].preview(degrees);
    }
    this.restore.disabled = degrees === null;
    return true;
  }

  private requestPreview(degrees: number | null): void {
    if (this.control !== null) this.control(degrees);
    else {
      if (degrees !== null && this.previewDegrees === null) this.pause();
      if (this.setPreview(degrees)) this.changed();
    }
  }
}

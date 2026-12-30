import * as THREE from "three";

const settleDelay = 150;

export class CanvasResize {
  private readonly buffer = new THREE.Vector2();
  private timer = 0;
  private pending: { width: number; height: number } | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly reallocated: () => void,
  ) {}

  resize(width: number, height: number): void {
    window.clearTimeout(this.timer);
    this.pending = null;
    this.renderer.getSize(this.buffer);
    if (this.buffer.x < width / 2 || this.buffer.y < height / 2) {
      this.renderer.setSize(width, height);
      return;
    }
    const style = this.renderer.domElement.style;
    style.width = `${width}px`;
    style.height = `${height}px`;
    if (this.buffer.x !== width || this.buffer.y !== height) {
      this.pending = { width, height };
      this.timer = window.setTimeout(
        this.reallocate.bind(this, width, height),
        settleDelay,
      );
    }
  }

  flush(): void {
    if (this.pending === null) return;
    window.clearTimeout(this.timer);
    this.reallocate(this.pending.width, this.pending.height);
  }

  dispose(): void {
    window.clearTimeout(this.timer);
  }

  private reallocate(width: number, height: number): void {
    this.pending = null;
    this.renderer.setSize(width, height);
    this.reallocated();
  }
}

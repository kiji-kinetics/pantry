import React from "react";
import { grainFieldSource, type GrainFieldName } from "./grain-field-data";
import { addGrainField, type GrainFieldHandle } from "./grain-field-renderer";
import "./grain-field.css";

type GrainFieldProps = {
  field: GrainFieldName;
  playing?: boolean;
  className?: string;
  flow?: number;
  pace?: number;
};

const MAX_PIXEL_RATIO = 2;

export function GrainField({
  field,
  playing = true,
  className,
  flow = 1,
  pace = 1,
}: GrainFieldProps): React.ReactNode {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const handleRef = React.useRef<GrainFieldHandle | null>(null);
  const source = grainFieldSource(field);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const handle = addGrainField(canvas, source, flow, pace);
    handleRef.current = handle;
    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
      handle.setSize(
        entry.contentRect.width * ratio,
        entry.contentRect.height * ratio,
      );
    });
    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        if (entry) handle.setVisible(entry.isIntersecting);
      },
      { rootMargin: "120px" },
    );
    resizeObserver.observe(canvas);
    intersectionObserver.observe(canvas);
    return () => {
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      handle.dispose();
      handleRef.current = null;
    };
  }, [source, flow, pace]);

  React.useEffect(() => {
    handleRef.current?.setPlaying(playing);
  }, [playing, source]);

  return (
    <canvas
      ref={canvasRef}
      className={
        className ? `pantry-grain-field ${className}` : "pantry-grain-field"
      }
      style={{ backgroundColor: source.base }}
      aria-hidden
    />
  );
}

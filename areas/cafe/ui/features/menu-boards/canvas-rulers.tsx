import React from "react";
import type { MenuBoardRect } from "@kiji-kinetics/menu-board-crdt/board";
import type { BoardSize } from "./board-view";
import "./canvas-rulers.css";

export type MeasuredBox = Readonly<{
  key: string;
  who: string;
  rect: MenuBoardRect;
  elementIds: ReadonlySet<string>;
  size: boolean;
}>;

type Gap = Readonly<{
  side: "left" | "right" | "top" | "bottom";
  from: Readonly<{ x: number; y: number }>;
  to: Readonly<{ x: number; y: number }>;
  distance: number;
}>;

function boxGaps(
  box: MenuBoardRect,
  others: readonly MenuBoardRect[],
  design: BoardSize,
): Gap[] {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const middleX = box.x + box.width / 2;
  const middleY = box.y + box.height / 2;
  const across = (other: MenuBoardRect, axis: "x" | "y"): boolean => axis === "x"
    ? other.y < bottom && other.y + other.height > box.y
    : other.x < right && other.x + other.width > box.x;
  const nearest = (distances: readonly number[], edge: number): number =>
    distances.length === 0 ? edge : Math.min(...distances);
  const gaps: Gap[] = [];
  const left = nearest(others.filter((other) => across(other, "x") && other.x + other.width <= box.x)
    .map((other) => box.x - (other.x + other.width)), box.x);
  if (left > 0) gaps.push({ side: "left", from: { x: box.x - left, y: middleY }, to: { x: box.x, y: middleY }, distance: left });
  const rightGap = nearest(others.filter((other) => across(other, "x") && other.x >= right)
    .map((other) => other.x - right), design.width - right);
  if (rightGap > 0) gaps.push({ side: "right", from: { x: right, y: middleY }, to: { x: right + rightGap, y: middleY }, distance: rightGap });
  const top = nearest(others.filter((other) => across(other, "y") && other.y + other.height <= box.y)
    .map((other) => box.y - (other.y + other.height)), box.y);
  if (top > 0) gaps.push({ side: "top", from: { x: middleX, y: box.y - top }, to: { x: middleX, y: box.y }, distance: top });
  const bottomGap = nearest(others.filter((other) => across(other, "y") && other.y >= bottom)
    .map((other) => other.y - bottom), design.height - bottom);
  if (bottomGap > 0) gaps.push({ side: "bottom", from: { x: middleX, y: bottom }, to: { x: middleX, y: bottom + bottomGap }, distance: bottomGap });
  return gaps;
}

export function CanvasMeasures(props: Readonly<{
  boxes: readonly MeasuredBox[];
  rects: ReadonlyMap<string, MenuBoardRect>;
  design: BoardSize;
  scale: number;
}>): React.ReactNode {
  const inverse = props.scale === 0 ? 1 : 1 / props.scale;
  return props.boxes.map((box) => {
    const others = [...props.rects].filter(([id]) => !box.elementIds.has(id)).map(([, rect]) => rect);
    const line = Math.max(1, inverse);
    return <div key={box.key} className="menu-canvas-measure" data-who={box.who}>
      {boxGaps(box.rect, others, props.design).map((gap) => {
        const horizontal = gap.side === "left" || gap.side === "right";
        return <React.Fragment key={gap.side}>
          <span
            className="menu-canvas-spacing-line"
            data-side={gap.side}
            style={horizontal
              ? { left: gap.from.x, top: gap.from.y - line / 2, width: gap.distance, height: line }
              : { left: gap.from.x - line / 2, top: gap.from.y, width: line, height: gap.distance }}
          />
          <span
            className="menu-canvas-spacing"
            data-side={gap.side}
            data-distance={Math.round(gap.distance)}
            style={{
              left: (gap.from.x + gap.to.x) / 2,
              top: (gap.from.y + gap.to.y) / 2,
              transform: `translate(-50%, -50%) scale(${inverse})`,
            }}
          >
            {Math.round(gap.distance)}
          </span>
        </React.Fragment>;
      })}
      {box.size ? <span
        className="menu-canvas-measure-size"
        style={{
          left: box.rect.x + box.rect.width / 2,
          top: box.rect.y + box.rect.height + 8 * inverse,
          transform: `translate(-50%, 0) scale(${inverse})`,
        }}
      >
        {Math.round(box.rect.width)} × {Math.round(box.rect.height)}
      </span> : null}
    </div>;
  });
}

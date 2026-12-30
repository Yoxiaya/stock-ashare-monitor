import type { Point, Rectangle } from 'electron';
type Edge = 'left' | 'right';
export const stripWidth = 3;
const snapDistance = 12;
const hideDelayMs = 800;
const showDelayMs = 300;
export function contains(bounds: Rectangle, point: Point) {
  return (
    point.x >= bounds.x &&
    point.x < bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y < bounds.y + bounds.height
  );
}
export function snapEdge(bounds: Rectangle, area: Rectangle): Edge | null {
  if (bounds.width >= area.width) return null;
  if (Math.abs(bounds.x - area.x) <= snapDistance) return 'left';
  if (Math.abs(bounds.x + bounds.width - area.x - area.width) <= snapDistance) return 'right';
  return null;
}
export function clampBounds(bounds: Rectangle, area: Rectangle) {
  const width = Math.min(bounds.width, area.width),
    height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  };
}
export function strip(bounds: Rectangle, edge: Edge) {
  return {
    x: edge === 'left' ? 0 : bounds.width - stripWidth,
    y: 0,
    width: stripWidth,
    height: bounds.height,
  };
}

export class EdgeTimer {
  private since: number | null = null;
  private hidden = false;
  get collapsed() {
    return this.hidden;
  }
  reset() {
    this.since = null;
    this.hidden = false;
  }
  update(bounds: Rectangle, edge: Edge, cursor: Point, now: number) {
    const trigger = strip(bounds, edge);
    const inside = contains(
      this.hidden ? { ...trigger, x: bounds.x + trigger.x, y: bounds.y } : bounds,
      cursor,
    );
    if (inside !== this.hidden) {
      this.since = null;
      return;
    }
    this.since ??= now;
    if (now - this.since < (this.hidden ? showDelayMs : hideDelayMs)) return;
    this.hidden = !this.hidden;
    this.since = null;
  }
}

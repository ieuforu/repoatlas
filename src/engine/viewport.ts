import type { Rect } from '../data/types';

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export const MIN_SCALE = 0.06;
export const MAX_SCALE = 40;

export function screenToWorld(vp: Viewport, sx: number, sy: number) {
  return {
    x: (sx - vp.x) / vp.scale,
    y: (sy - vp.y) / vp.scale,
  };
}

export function worldToScreen(vp: Viewport, wx: number, wy: number) {
  return {
    x: wx * vp.scale + vp.x,
    y: wy * vp.scale + vp.y,
  };
}

export function visibleWorldBounds(vp: Viewport, screenWidth: number, screenHeight: number): Rect {
  const tl = screenToWorld(vp, 0, 0);
  const br = screenToWorld(vp, screenWidth, screenHeight);
  return {
    x: tl.x,
    y: tl.y,
    w: br.x - tl.x,
    h: br.y - tl.y,
  };
}

export function zoomAt(vp: Viewport, sx: number, sy: number, factor: number) {
  const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, vp.scale * factor));
  vp.x = sx - ((sx - vp.x) * nextScale) / vp.scale;
  vp.y = sy - ((sy - vp.y) * nextScale) / vp.scale;
  vp.scale = nextScale;
}

export function computeFitViewport(
  target: Rect,
  screenWidth: number,
  screenHeight: number,
  paddingTop = screenWidth < 1420 ? 130 : 100,
  paddingBottom = 68,
  paddingSide = 32,
): Viewport {
  const availW = Math.max(120, screenWidth - paddingSide * 2);
  const availH = Math.max(120, screenHeight - paddingTop - paddingBottom);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(availW / target.w, availH / target.h)));
  const x = paddingSide + (availW - target.w * scale) * 0.5 - target.x * scale;
  const y = paddingTop + (availH - target.h * scale) * 0.5 - target.y * scale;
  return { x, y, scale };
}

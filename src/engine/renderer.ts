import type { TreeChanges } from '../data/snapshots';
import { formatBytes } from '../data/languages';
import type { DirRect, FileRect, PerfStats, Rect } from '../data/types';
import { rectIntersects } from './quadtree';
import { DIE_PALETTE, getDieLanguageColor } from './themes';
import { tileMotion } from './tileMotion';
import type { AtlasLayout } from './treemap';
import {
  computeFitViewport,
  screenToWorld,
  type Viewport,
  visibleWorldBounds,
  worldToScreen,
  zoomAt,
} from './viewport';

export interface AtlasRendererCallbacks {
  onSelectFile?: (file: FileRect | null) => void;
  onPerfUpdate?: (stats: PerfStats) => void;
}

export interface PointerLike {
  clientX: number;
  clientY: number;
  pointerId?: number;
  pointerType?: string;
  button?: number;
}

const MINIMAP_W = 168;
const MINIMAP_H = 105;
const MINIMAP_MARGIN = 14;
const ATLAS_CACHE_W = 3200;
const ATLAS_CACHE_PAD_PX = 16;

export class AtlasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private layout: AtlasLayout | null = null;
  private callbacks: AtlasRendererCallbacks;

  private viewport: Viewport = { x: 0, y: 0, scale: 0.25 };
  private targetViewport: Viewport | null = null;

  private screenW = 1280;
  private screenH = 800;
  private dpr = 1;

  private xray = false;
  private showMinimap = true;
  private timeIndex?: number;
  private transition?: { start: number; tiles: ReturnType<typeof tileMotion> };
  private changes?: TreeChanges;
  private reducedMotion = false;
  private searchQuery = '';
  private languageFilter: string | null = null;

  private selectedFileId: number | null = null;
  private hoveredFile: FileRect | null = null;

  private visibleFiles: FileRect[] = [];
  private minimapCache: HTMLCanvasElement | null = null;
  private atlasCache: HTMLCanvasElement | null = null;
  private atlasCacheScale = 1;

  private draggingCanvas = false;
  private draggingMinimap = false;
  private dragMoved = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private started = false;
  private pendingWhenHidden = false;
  private rafId: number | null = null;
  private perfFlushTimer: number | null = null;
  private perfDirty = false;
  private lastFrameTs = 0;
  private lastPerfEmitTs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastFrameMs = 0;
  private lastQueryMs = 0;
  private lastNodesVisited = 0;

  private motionQuery: MediaQueryList | null = null;
  private readonly handleMotionChange = (ev: MediaQueryListEvent) => {
    this.reducedMotion = ev.matches;
  };

  private readonly handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && !document.hidden) {
      if (this.targetViewport !== null || this.transition || this.pendingWhenHidden) {
        this.pendingWhenHidden = false;
        this.lastFrameTs = 0;
        this.scheduleFrame(this.targetViewport !== null);
      }
    }
  };

  private readonly runFrame = (now: number) => {
    this.rafId = null;
    if (!this.started) return;

    const rawDeltaMs = this.lastFrameTs > 0 ? now - this.lastFrameTs : 16.67;
    const isContinuous = this.lastFrameTs > 0 && rawDeltaMs <= 100;
    const dt = isContinuous ? Math.min(0.05, Math.max(0.001, rawDeltaMs / 1000)) : 1 / 60;
    this.lastFrameTs = now;

    const wasAnimating = this.targetViewport !== null;
    if (wasAnimating) {
      this.stepCamera(dt);
      this.perfDirty = true;
    }

    const t0 = performance.now();
    this.render();
    const renderElapsed = performance.now() - t0;

    this.lastFrameMs = this.lastFrameMs === 0 ? renderElapsed : this.lastFrameMs * 0.8 + renderElapsed * 0.2;
    if (isContinuous) {
      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.35) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }
    } else {
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.perfDirty) {
      const finishedAnimation = wasAnimating && this.targetViewport === null;
      if (finishedAnimation || now - this.lastPerfEmitTs >= 250) {
        this.clearPerfFlushTimer();
        this.perfDirty = false;
        this.lastPerfEmitTs = now;
        this.emitPerf();
      } else if (this.targetViewport === null && this.perfFlushTimer === null && typeof window !== 'undefined') {
        const delay = Math.max(16, 250 - (now - this.lastPerfEmitTs));
        this.perfFlushTimer = window.setTimeout(() => {
          this.perfFlushTimer = null;
          if (this.started && this.perfDirty) {
            this.perfDirty = false;
            this.lastPerfEmitTs = performance.now();
            this.emitPerf();
          }
        }, delay);
      }
    }

    if ((this.targetViewport !== null || this.transition) && (typeof document === 'undefined' || !document.hidden)) {
      this.rafId = requestAnimationFrame(this.runFrame);
    }
  };

  constructor(canvas: HTMLCanvasElement, callbacks: AtlasRendererCallbacks = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
    this.callbacks = callbacks;

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.motionQuery = mq;
      this.reducedMotion = mq.matches;
      mq.addEventListener?.('change', this.handleMotionChange);
    }

    this.resize();
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.scheduleFrame(true);
  }

  destroy() {
    this.started = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearPerfFlushTimer();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.motionQuery?.removeEventListener?.('change', this.handleMotionChange);
  }

  scheduleFrame(trackPerf = false) {
    if (trackPerf) {
      this.perfDirty = true;
    }
    if (!this.started) return;
    if (typeof document !== 'undefined' && document.hidden) {
      this.pendingWhenHidden = true;
      return;
    }
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.runFrame);
  }

  private clearPerfFlushTimer() {
    if (this.perfFlushTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.perfFlushTimer);
      this.perfFlushTimer = null;
    }
  }

  setLayout(layout: AtlasLayout | null, frame?: { index: number; changes?: TreeChanges } | null) {
    const previous = this.layout;
    const previousIndex = this.timeIndex;
    const keepCamera = previousIndex !== undefined && !!frame;
    this.timeIndex = frame?.index;
    this.transition = undefined;
    this.changes = frame?.changes;
    this.layout = layout;
    this.selectedFileId = null;
    this.hoveredFile = null;
    this.visibleFiles.length = 0;

    if (!layout) {
      this.minimapCache = null;
      this.atlasCache = null;
      this.targetViewport = null;
      this.scheduleFrame();
      return;
    }

    this.buildMinimapCache(layout);
    this.buildAtlasCache();
    if (!keepCamera) this.viewport = this.fitViewport(layout.bounds);
    // Avoid interpolating arbitrary long jumps, or bypassing the cached LOD
    // for large trees. Scrubbing always lands on the requested snapshot.
    if (previous && keepCamera && Math.abs(frame.index - previousIndex) === 1
      && !this.reducedMotion && previous.files.length <= 900 && layout.files.length <= 900) {
      this.transition = { start: performance.now(), tiles: tileMotion(previous.files, layout.files) };
    }
    this.targetViewport = null;

    if (typeof document !== 'undefined' && document.hidden) {
      this.scheduleFrame(true);
      return;
    }

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const t0 = performance.now();
    this.render();
    if (this.transition) this.scheduleFrame();
    this.lastFrameMs = performance.now() - t0;
    this.clearPerfFlushTimer();
    this.perfDirty = false;
    this.lastPerfEmitTs = performance.now();
    this.emitPerf();
  }

  setXRay(enabled: boolean) {
    if (this.xray === enabled) return;
    this.xray = enabled;
    this.scheduleFrame();
  }

  setMinimapVisible(visible: boolean) {
    if (this.showMinimap === visible) return;
    this.showMinimap = visible;
    this.scheduleFrame();
  }

  setFilters(searchQuery: string, languageFilter: string | null) {
    const nextSearch = searchQuery.trim().toLowerCase();
    if (this.searchQuery === nextSearch && this.languageFilter === languageFilter) {
      return;
    }
    this.searchQuery = nextSearch;
    this.languageFilter = languageFilter;
    this.scheduleFrame();
  }

  setSelectedFileId(id: number | null) {
    if (this.selectedFileId === id) return;
    this.selectedFileId = id;
    this.scheduleFrame();
  }

  async exportDieShotPng(meta: {
    repoSlug: string;
    fileCount: number;
    languages: Array<{ language: string; count: number }>;
    footer?: string;
  }): Promise<Blob | null> {
    if (!this.layout) return null;
    if (!this.atlasCache) {
      this.buildAtlasCache();
    }
    if (!this.atlasCache) return null;

    const outW = 2400;
    const outH = 1560;
    const padX = 72;
    const topPad = 56;
    const footerH = 88;
    const availW = outW - padX * 2;
    const availH = outH - topPad - footerH - 24;

    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const octx = off.getContext('2d', { alpha: false });
    if (!octx) return null;

    octx.fillStyle = DIE_PALETTE.backdrop;
    octx.fillRect(0, 0, outW, outH);

    // Subtle wafer dots
    octx.fillStyle = DIE_PALETTE.gridDot;
    for (let x = 24; x < outW; x += 48) {
      for (let y = 24; y < outH; y += 48) {
        octx.fillRect(x, y, 2, 2);
      }
    }

    const b = this.layout.bounds;
    const fitScale = Math.min(availW / b.w, availH / b.h);
    const drawW = Math.round(b.w * fitScale);
    const drawH = Math.round(b.h * fitScale);
    const drawX = Math.round((outW - drawW) / 2);
    const drawY = Math.round(topPad + (availH - drawH) / 2);

    const scaleX = drawW / b.w;
    const scaleY = drawH / b.h;
    const padWorld = ATLAS_CACHE_PAD_PX / this.atlasCacheScale;
    octx.drawImage(
      this.atlasCache,
      drawX - padWorld * scaleX,
      drawY - padWorld * scaleY,
      (this.atlasCache.width / this.atlasCacheScale) * scaleX,
      (this.atlasCache.height / this.atlasCacheScale) * scaleY,
    );

    if (this.xray) {
      octx.save();
      octx.translate(drawX - b.x * fitScale, drawY - b.y * fitScale);
      octx.scale(fitScale, fitScale);
      this.layout.quadTree.drawDebug(octx, b, fitScale, DIE_PALETTE.xrayRgb);
      octx.restore();
    }

    // Silkscreen footer strip
    const barY = outH - footerH;
    octx.strokeStyle = 'rgba(212, 163, 89, 0.28)';
    octx.lineWidth = 1.5;
    octx.beginPath();
    octx.moveTo(padX, barY);
    octx.lineTo(outW - padX, barY);
    octx.stroke();

    const midY = barY + footerH * 0.52;
    octx.fillStyle = '#d4a359';
    octx.fillRect(padX, midY - 6, 12, 12);

    octx.textBaseline = 'middle';
    octx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    octx.fillStyle = '#f3efe6';
    const heading = `DIE // ${meta.repoSlug}`;
    octx.fillText(heading, padX + 24, midY);

    let cursorX = padX + 24 + Math.ceil(octx.measureText(heading).width) + 28;
    octx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    octx.fillStyle = '#9ca3af';
    const filesText = `${meta.fileCount.toLocaleString()} FILES`;
    octx.fillText(filesText, cursorX, midY);
    cursorX += Math.ceil(octx.measureText(filesText).width) + 32;

    for (const lang of meta.languages.slice(0, 4)) {
      if (cursorX > outW - padX - 420) break;
      octx.fillStyle = getDieLanguageColor(lang.language);
      octx.fillRect(cursorX, midY - 5, 10, 10);
      cursorX += 18;
      octx.fillStyle = '#cbd5e1';
      octx.fillText(lang.language, cursorX, midY);
      cursorX += Math.ceil(octx.measureText(lang.language).width) + 22;
    }

    const watermark = meta.footer ?? 'atlas.selena.ink';
    octx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    octx.fillStyle = '#d4a359';
    const wmW = Math.ceil(octx.measureText(watermark).width);
    octx.fillText(watermark, outW - padX - wmW, midY);

    return new Promise<Blob | null>((resolve) => {
      off.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  private fitViewport(bounds: Rect) {
    if (this.timeIndex === undefined) return computeFitViewport(bounds, this.screenW, this.screenH);
    const narrow = this.screenW <= 600;
    const top = narrow ? 240 : this.screenW <= 1100 ? 170 : 136;
    return computeFitViewport(bounds, this.screenW, this.screenH,
      Math.min(top, this.screenH * 0.4), Math.min(narrow ? 200 : 154, this.screenH * 0.4), narrow ? 12 : 32,
    );
  }

  fitAll(instant = false) {
    if (!this.layout) return;
    const target = this.fitViewport(this.layout.bounds);
    if (instant || this.reducedMotion) {
      this.viewport = target;
      this.targetViewport = null;
    } else {
      this.targetViewport = target;
    }
    this.scheduleFrame(true);
  }

  flyToRect(rect: Rect) {
    const target = computeFitViewport(rect, this.screenW, this.screenH, 108, 72, 48);
    if (this.reducedMotion) {
      this.viewport = target;
      this.targetViewport = null;
    } else {
      this.targetViewport = target;
    }
    this.scheduleFrame(true);
  }

  flyToMatches(matches: FileRect[]) {
    if (matches.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of matches) {
      if (m.x < minX) minX = m.x;
      if (m.y < minY) minY = m.y;
      if (m.x + m.w > maxX) maxX = m.x + m.w;
      if (m.y + m.h > maxY) maxY = m.y + m.h;
    }
    this.flyToRect({
      x: minX,
      y: minY,
      w: Math.max(80, maxX - minX),
      h: Math.max(80, maxY - minY),
    });
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const prevFit = this.layout && this.timeIndex !== undefined ? this.fitViewport(this.layout.bounds) : null;
    this.screenW = Math.max(320, rect.width || window.innerWidth);
    this.screenH = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (prevFit && this.layout && prevFit.scale === this.viewport.scale &&
      prevFit.x === this.viewport.x && prevFit.y === this.viewport.y) {
      this.viewport = this.fitViewport(this.layout.bounds);
    }

    const nextW = Math.round(this.screenW * this.dpr);
    const nextH = Math.round(this.screenH * this.dpr);
    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }
    this.scheduleFrame(true);
  }

  handlePointerDown(e: PointerLike) {
    // Hit testing uses the final QuadTree.
    this.transition = undefined;
    if (e.pointerType === 'mouse' && (e.button ?? 0) !== 0) return;
    if (this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) {
      return;
    }

    if (e.pointerId !== undefined) {
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // Synthetic pointer events may not hold an active browser pointer ID
      }
    }

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    this.lastPointerX = sx;
    this.lastPointerY = sy;
    this.dragMoved = false;
    this.targetViewport = null;

    if (this.isInsideMinimap(sx, sy)) {
      this.draggingMinimap = true;
      this.panViaMinimap(sx, sy);
      this.scheduleFrame(true);
      return;
    }

    this.draggingCanvas = true;
    this.canvas.style.cursor = 'grabbing';
  }

  handlePointerMove(e: PointerLike) {
    if (this.transition && this.activePointerId === null) return;
    if (
      (this.draggingCanvas || this.draggingMinimap) &&
      this.activePointerId !== null &&
      e.pointerId !== undefined &&
      e.pointerId !== this.activePointerId
    ) {
      return;
    }

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (this.draggingMinimap) {
      this.dragMoved = true;
      this.panViaMinimap(sx, sy);
      this.scheduleFrame(true);
      return;
    }

    if (this.draggingCanvas) {
      const dx = sx - this.lastPointerX;
      const dy = sy - this.lastPointerY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        this.dragMoved = true;
      }
      if (dx !== 0 || dy !== 0) {
        this.viewport.x += dx;
        this.viewport.y += dy;
        this.lastPointerX = sx;
        this.lastPointerY = sy;
        this.scheduleFrame(true);
      }
      return;
    }

    if (this.isInsideMinimap(sx, sy)) {
      if (this.hoveredFile !== null) {
        this.hoveredFile = null;
        this.scheduleFrame();
      }
      this.canvas.style.cursor = 'crosshair';
      return;
    }

    if (!this.layout) return;
    const world = screenToWorld(this.viewport, sx, sy);
    const hit = this.layout.quadTree.hitTest(world.x, world.y);
    if (hit !== this.hoveredFile) {
      this.hoveredFile = hit;
      this.scheduleFrame();
    }
    this.canvas.style.cursor = hit ? 'pointer' : 'grab';
  }

  handlePointerUp(e: PointerLike) {
    if (e.pointerType === 'mouse' && (e.button ?? 0) !== 0) return;
    if (this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) {
      return;
    }

    const wasDraggingCanvas = this.draggingCanvas;
    const wasDraggingMinimap = this.draggingMinimap;
    const wasMoved = this.dragMoved;

    this.draggingCanvas = false;
    this.draggingMinimap = false;
    this.dragMoved = false;
    this.activePointerId = null;
    this.canvas.style.cursor = this.hoveredFile ? 'pointer' : 'grab';

    if (e.pointerId !== undefined && this.canvas.hasPointerCapture?.(e.pointerId)) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
    }

    if (!wasDraggingCanvas && !wasDraggingMinimap) return;
    if (wasDraggingCanvas && this.hoveredFile !== null) {
      this.scheduleFrame();
    }

    if (wasDraggingMinimap || wasMoved || !this.layout) return;

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (this.isInsideMinimap(sx, sy)) return;

    const world = screenToWorld(this.viewport, sx, sy);
    const hit = this.layout.quadTree.hitTest(world.x, world.y);
    const nextSelectedId = hit ? hit.id : null;
    if (this.selectedFileId !== nextSelectedId) {
      this.selectedFileId = nextSelectedId;
      this.scheduleFrame();
    }
    this.callbacks.onSelectFile?.(hit);
  }

  handlePointerCancel(pointerId?: number) {
    if (this.activePointerId !== null && pointerId !== undefined && pointerId !== this.activePointerId) {
      return;
    }
    const wasDraggingCanvas = this.draggingCanvas;
    this.draggingCanvas = false;
    this.draggingMinimap = false;
    this.dragMoved = false;
    this.activePointerId = null;
    this.canvas.style.cursor = this.hoveredFile ? 'pointer' : 'grab';
    if (wasDraggingCanvas && this.hoveredFile !== null) {
      this.scheduleFrame();
    }
  }

  handleDoubleClick(clientX: number, clientY: number) {
    if (!this.layout) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    if (this.isInsideMinimap(sx, sy)) return;

    const world = screenToWorld(this.viewport, sx, sy);
    const parent = this.findSmallestDirAt(world.x, world.y);
    const hitFile = this.layout.quadTree.hitTest(world.x, world.y);

    if (parent && parent.w * this.viewport.scale < this.screenW * 0.55) {
      this.flyToRect(parent);
    } else if (hitFile) {
      this.flyToRect(hitFile);
    } else if (parent) {
      this.flyToRect(parent);
    }
  }

  handleWheel(clientX: number, clientY: number, deltaY: number, deltaX: number, ctrlKey: boolean) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    this.targetViewport = null;

    if (ctrlKey || Math.abs(deltaY) >= Math.abs(deltaX)) {
      const clamped = Math.max(-180, Math.min(180, deltaY));
      const factor = Math.exp(-clamped * (ctrlKey ? 0.01 : 0.0022));
      zoomAt(this.viewport, sx, sy, factor);
    } else {
      this.viewport.x -= deltaX;
      this.viewport.y -= deltaY;
    }
    this.scheduleFrame(true);
  }

  private findSmallestDirAt(wx: number, wy: number): DirRect | null {
    if (!this.layout) return null;
    let best: DirRect | null = null;
    for (const d of this.layout.dirs) {
      if (wx >= d.x && wx <= d.x + d.w && wy >= d.y && wy <= d.y + d.h) {
        if (!best || d.depth >= best.depth) {
          best = d;
        }
      }
    }
    return best;
  }

  private stepCamera(dt: number) {
    if (!this.targetViewport) return;
    const t = 1 - Math.exp(-12 * dt);
    this.viewport.x += (this.targetViewport.x - this.viewport.x) * t;
    this.viewport.y += (this.targetViewport.y - this.viewport.y) * t;
    this.viewport.scale += (this.targetViewport.scale - this.viewport.scale) * t;

    if (
      Math.abs(this.targetViewport.x - this.viewport.x) < 0.4 &&
      Math.abs(this.targetViewport.y - this.viewport.y) < 0.4 &&
      Math.abs(this.targetViewport.scale - this.viewport.scale) < 0.001
    ) {
      this.viewport = this.targetViewport;
      this.targetViewport = null;
    }
  }

  private isFilterActive(): boolean {
    return this.searchQuery.length > 0 || this.languageFilter !== null;
  }

  private matchesFilter(file: FileRect): boolean {
    if (this.languageFilter && file.language !== this.languageFilter) {
      return false;
    }
    if (this.searchQuery && !file.lowerPath.includes(this.searchQuery)) {
      return false;
    }
    return true;
  }

  private buildAtlasCache() {
    if (!this.layout) return;
    const b = this.layout.bounds;
    if (b.w <= 0 || b.h <= 0) return;

    const cacheScale = Math.min(ATLAS_CACHE_W / b.w, ATLAS_CACHE_W / b.h);
    const cacheW = Math.max(1, Math.ceil(b.w * cacheScale)) + ATLAS_CACHE_PAD_PX * 2;
    const cacheH = Math.max(1, Math.ceil(b.h * cacheScale)) + ATLAS_CACHE_PAD_PX * 2;

    if (!this.atlasCache) {
      this.atlasCache = document.createElement('canvas');
    }
    if (this.atlasCache.width !== cacheW || this.atlasCache.height !== cacheH) {
      this.atlasCache.width = cacheW;
      this.atlasCache.height = cacheH;
    }
    const cctx = this.atlasCache.getContext('2d');
    if (!cctx) return;

    this.atlasCacheScale = cacheScale;
    const padWorld = ATLAS_CACHE_PAD_PX / cacheScale;
    const cacheViewBounds: Rect = {
      x: b.x - padWorld,
      y: b.y - padWorld,
      w: cacheW / cacheScale,
      h: cacheH / cacheScale,
    };

    cctx.save();
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    cctx.clearRect(0, 0, cacheW, cacheH);
    cctx.translate(ATLAS_CACHE_PAD_PX - b.x * cacheScale, ATLAS_CACHE_PAD_PX - b.y * cacheScale);
    cctx.scale(cacheScale, cacheScale);

    this.drawDieFrameAndBlocks(cctx, cacheViewBounds, cacheScale);
    this.drawDieCells(cctx, this.layout.files, cacheScale, false, false);
    cctx.restore();
  }

  private render() {
    const ctx = this.ctx;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    ctx.fillStyle = DIE_PALETTE.backdrop;
    ctx.fillRect(0, 0, this.screenW, this.screenH);

    if (!this.layout) {
      ctx.restore();
      return;
    }

    const viewBounds = visibleWorldBounds(this.viewport, this.screenW, this.screenH);
    const scale = this.viewport.scale;

    this.drawWaferGrid(ctx, viewBounds, scale);
    let movingTiles: FileRect[] | undefined;
    if (this.transition) {
      const progress = (performance.now() - this.transition.start) / 340;
      if (progress >= 1 || this.reducedMotion) this.transition = undefined;
      else movingTiles = this.transition.tiles(progress);
    }

    const qStart = performance.now();
    this.lastNodesVisited = this.layout.quadTree.queryRange(viewBounds, this.visibleFiles);
    const queryElapsed = performance.now() - qStart;
    this.lastQueryMs = this.lastQueryMs === 0 ? queryElapsed : this.lastQueryMs * 0.7 + queryElapsed * 0.3;

    ctx.save();
    ctx.translate(this.viewport.x, this.viewport.y);
    ctx.scale(scale, scale);

    // Hybrid LOD: single-blit cached silicon overview when zoomed out on unfiltered large repos, live QuadTree vector LOD otherwise.
    const useOverviewCache = Boolean(
      this.atlasCache && !this.isFilterActive() && this.visibleFiles.length > 900 && scale < 0.75,
    );
    if (useOverviewCache && this.atlasCache) {
      const b = this.layout.bounds;
      const padWorld = ATLAS_CACHE_PAD_PX / this.atlasCacheScale;
      ctx.drawImage(
        this.atlasCache,
        b.x - padWorld,
        b.y - padWorld,
        this.atlasCache.width / this.atlasCacheScale,
        this.atlasCache.height / this.atlasCacheScale,
      );
    } else {
      this.drawDieFrameAndBlocks(ctx, viewBounds, scale);
      this.drawDieCells(ctx, movingTiles ?? this.visibleFiles, scale, true, true);
    }

    if (this.hoveredFile) {
      const h = this.hoveredFile;
      ctx.strokeStyle = DIE_PALETTE.hoverStroke;
      ctx.lineWidth = 2 / scale;
      ctx.strokeRect(h.x, h.y, h.w, h.h);
    }
    if (this.selectedFileId !== null) {
      const sel = this.layout.files[this.selectedFileId - 1];
      if (sel) {
        ctx.strokeStyle = DIE_PALETTE.selectedStroke;
        ctx.lineWidth = 2.5 / scale;
        ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
      }
    }

    if (this.xray) {
      this.layout.quadTree.drawDebug(ctx, viewBounds, scale, DIE_PALETTE.xrayRgb);
    }

    ctx.restore();

    if (this.hoveredFile && !this.draggingCanvas) {
      this.drawHoverChip(ctx, this.hoveredFile);
    }

    if (this.showMinimap) {
      this.drawMinimap(ctx, viewBounds);
    }

    ctx.restore();
  }

  private drawWaferGrid(ctx: CanvasRenderingContext2D, viewBounds: Rect, scale: number) {
    const stepWorld = scale < 0.25 ? 240 : scale < 1 ? 120 : 48;
    const startX = Math.floor(viewBounds.x / stepWorld) * stepWorld;
    const startY = Math.floor(viewBounds.y / stepWorld) * stepWorld;
    const endX = viewBounds.x + viewBounds.w;
    const endY = viewBounds.y + viewBounds.h;

    ctx.fillStyle = DIE_PALETTE.gridDot;
    for (let wx = startX; wx <= endX; wx += stepWorld) {
      const sx = wx * scale + this.viewport.x;
      for (let wy = startY; wy <= endY; wy += stepWorld) {
        const sy = wy * scale + this.viewport.y;
        ctx.fillRect(Math.round(sx), Math.round(sy), 1.5, 1.5);
      }
    }
  }

  private drawDieFrameAndBlocks(ctx: CanvasRenderingContext2D, viewBounds: Rect, scale: number) {
    if (!this.layout) return;
    const b = this.layout.bounds;

    ctx.fillStyle = DIE_PALETTE.frameFill;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = DIE_PALETTE.frameBorder;
    ctx.lineWidth = 1.8 / scale;
    ctx.strokeRect(b.x, b.y, b.w, b.h);

    // Perimeter pin-ticks
    const tickStep = 140;
    const tickLen = 10 / scale;
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.35)';
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    for (let x = b.x + tickStep; x < b.x + b.w - tickStep * 0.5; x += tickStep) {
      ctx.moveTo(x, b.y - tickLen);
      ctx.lineTo(x, b.y);
      ctx.moveTo(x, b.y + b.h);
      ctx.lineTo(x, b.y + b.h + tickLen);
    }
    for (let y = b.y + tickStep; y < b.y + b.h - tickStep * 0.5; y += tickStep) {
      ctx.moveTo(b.x - tickLen, y);
      ctx.lineTo(b.x, y);
      ctx.moveTo(b.x + b.w, y);
      ctx.lineTo(b.x + b.w + tickLen, y);
    }
    ctx.stroke();

    for (let i = 0; i < this.layout.dirs.length; i++) {
      const dir = this.layout.dirs[i];
      if (!rectIntersects(dir, viewBounds)) continue;
      const sw = dir.w * scale;
      const sh = dir.h * scale;
      if (sw < 28 || sh < 20) continue;

      ctx.fillStyle = dir.depth === 1 ? DIE_PALETTE.districtTopFill : DIE_PALETTE.districtSubFill;
      ctx.fillRect(dir.x, dir.y, dir.w, dir.h);

      ctx.strokeStyle = dir.depth === 1 ? DIE_PALETTE.districtTopStroke : DIE_PALETTE.districtSubStroke;
      ctx.lineWidth = (dir.depth === 1 ? 1.2 : 0.75) / scale;
      ctx.strokeRect(dir.x, dir.y, dir.w, dir.h);

      if (dir.headerH > 0 && sw >= 76 && dir.headerH * scale >= 9) {
        const fontSize = Math.min(11.5 / scale, dir.headerH * 0.64);
        const topPad = (dir.headerH - fontSize) * 0.45;
        const accent = getDieLanguageColor(dir.dominantLanguage);

        ctx.fillStyle = accent;
        ctx.fillRect(dir.x + 4 / scale, dir.y + topPad, 3 / scale, fontSize);

        ctx.fillStyle = dir.depth === 1 ? DIE_PALETTE.districtTopLabel : DIE_PALETTE.districtSubLabel;
        ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textBaseline = 'top';

        const prefix =
          dir.blockIndex !== undefined ? `BLK-${String(dir.blockIndex).padStart(2, '0')} · ` : '';
        const text = `${prefix}${dir.name.toUpperCase()} (${dir.fileCount})`;
        const label = fitText(ctx, text, dir.w - 14 / scale);
        if (label) {
          ctx.fillText(label, dir.x + 10 / scale, dir.y + topPad);
        }
      }
    }
  }

  private drawDieCells(
    ctx: CanvasRenderingContext2D,
    list: FileRect[],
    scale: number,
    allowLabels: boolean,
    applyFilter = true,
  ) {
    const filterOn = applyFilter && this.isFilterActive();

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const sw = f.w * scale;
      const sh = f.h * scale;
      const matched = !filterOn || this.matchesFilter(f);
      const tileColor = getDieLanguageColor(f.language);

      ctx.globalAlpha = matched ? 0.94 : 0.14;
      ctx.fillStyle = tileColor;
      ctx.fillRect(f.x, f.y, f.w, f.h);

      if (sw >= 8 && sh >= 8 && matched) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(f.x, f.y, f.w, 1 / scale);
        ctx.fillRect(f.x, f.y, 1 / scale, f.h);
      }

      if (sw >= 8 && sh >= 8) {
        ctx.strokeStyle = filterOn && matched ? DIE_PALETTE.tileMatchedStroke : DIE_PALETTE.tileStroke;
        ctx.lineWidth = (filterOn && matched ? 1.3 : 0.8) / scale;
        ctx.strokeRect(f.x, f.y, f.w, f.h);
      }

      // Bake change outlines into the overview too, so panning still
      // uses one cached blit when thousands of files change at once.
      if (this.changes && matched && sw >= 3 && sh >= 3) {
        const added = this.changes.added.has(f.path);
        if (added || this.changes.resized.has(f.path)) {
          ctx.strokeStyle = added ? '#80e6bc' : '#ffd07e';
          ctx.lineWidth = 2 / scale;
          ctx.strokeRect(f.x, f.y, f.w, f.h);
        }
      }

      if (allowLabels && sw >= 48 && sh >= 18 && (!filterOn || matched)) {
        ctx.globalAlpha = 1;
        const labelPx = Math.min(12, Math.max(9.5, Math.min(sw * 0.14, sh * 0.34)));
        const worldFont = labelPx / scale;
        ctx.font = `600 ${worldFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = DIE_PALETTE.tileLabelInk;
        ctx.textBaseline = 'top';

        const padX = 4 / scale;
        const padY = 3 / scale;
        const title = fitText(ctx, f.name, f.w - padX * 2.8);
        if (title) {
          ctx.fillText(title, f.x + padX, f.y + padY);
        }

        if (sh >= 34 && sw >= 58) {
          const subPx = Math.max(8.5, labelPx - 2);
          ctx.font = `500 ${subPx / scale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillStyle = DIE_PALETTE.tileSubLabelInk;
          ctx.fillText(formatBytes(f.size), f.x + padX, f.y + padY + (labelPx + 2) / scale);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawHoverChip(ctx: CanvasRenderingContext2D, file: FileRect) {
    const screen = worldToScreen(this.viewport, file.x + file.w * 0.5, file.y);
    const label = `${file.path} · ${formatBytes(file.size)}`;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const textW = Math.ceil(ctx.measureText(label).width);
    const chipW = textW + 18;
    const chipH = 24;
    const cx = Math.max(12, Math.min(this.screenW - chipW - 12, Math.round(screen.x - chipW / 2)));
    const cy = Math.max(98, Math.round(screen.y - chipH - 10));

    ctx.fillStyle = DIE_PALETTE.hoverChipBg;
    ctx.beginPath();
    ctx.roundRect(cx, cy, chipW, chipH, 6);
    ctx.fill();
    ctx.strokeStyle = DIE_PALETTE.hoverChipBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = getDieLanguageColor(file.language);
    ctx.fillRect(cx + 7, cy + 8, 7, 7);

    ctx.fillStyle = DIE_PALETTE.hoverChipText;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx + 18, cy + chipH / 2 + 0.5);
  }

  private buildMinimapCache(layout: AtlasLayout) {
    const off = document.createElement('canvas');
    off.width = MINIMAP_W * 2;
    off.height = MINIMAP_H * 2;
    const octx = off.getContext('2d');
    if (!octx) return;

    octx.fillStyle = DIE_PALETTE.frameFill;
    octx.fillRect(0, 0, off.width, off.height);

    const sx = off.width / layout.bounds.w;
    const sy = off.height / layout.bounds.h;
    for (let i = 0; i < layout.files.length; i++) {
      const f = layout.files[i];
      octx.fillStyle = getDieLanguageColor(f.language);
      octx.fillRect(
        (f.x - layout.bounds.x) * sx,
        (f.y - layout.bounds.y) * sy,
        Math.max(1, f.w * sx),
        Math.max(1, f.h * sy),
      );
    }
    this.minimapCache = off;
  }

  private minimapRect(): Rect {
    return {
      x: this.screenW - MINIMAP_W - MINIMAP_MARGIN,
      y: this.screenH - MINIMAP_H - MINIMAP_MARGIN,
      w: MINIMAP_W,
      h: MINIMAP_H,
    };
  }

  private isInsideMinimap(sx: number, sy: number): boolean {
    if (!this.showMinimap) return false;
    const m = this.minimapRect();
    return sx >= m.x && sx <= m.x + m.w && sy >= m.y && sy <= m.y + m.h;
  }

  private panViaMinimap(sx: number, sy: number) {
    if (!this.layout) return;
    const m = this.minimapRect();
    const nx = Math.max(0, Math.min(1, (sx - m.x) / m.w));
    const ny = Math.max(0, Math.min(1, (sy - m.y) / m.h));
    const worldX = this.layout.bounds.x + nx * this.layout.bounds.w;
    const worldY = this.layout.bounds.y + ny * this.layout.bounds.h;

    this.viewport.x = this.screenW * 0.5 - worldX * this.viewport.scale;
    this.viewport.y = this.screenH * 0.5 - worldY * this.viewport.scale;
  }

  private drawMinimap(ctx: CanvasRenderingContext2D, viewBounds: Rect) {
    if (!this.layout || !this.minimapCache) return;
    const m = this.minimapRect();

    ctx.save();
    ctx.fillStyle = DIE_PALETTE.minimapBg;
    ctx.beginPath();
    ctx.roundRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4, 8);
    ctx.fill();

    ctx.drawImage(this.minimapCache, m.x, m.y, m.w, m.h);

    ctx.strokeStyle = DIE_PALETTE.minimapFrame;
    ctx.lineWidth = 1;
    ctx.strokeRect(m.x, m.y, m.w, m.h);

    ctx.beginPath();
    ctx.rect(m.x, m.y, m.w, m.h);
    ctx.clip();

    const rx = m.x + ((viewBounds.x - this.layout.bounds.x) / this.layout.bounds.w) * m.w;
    const ry = m.y + ((viewBounds.y - this.layout.bounds.y) / this.layout.bounds.h) * m.h;
    const rw = (viewBounds.w / this.layout.bounds.w) * m.w;
    const rh = (viewBounds.h / this.layout.bounds.h) * m.h;

    ctx.fillStyle = DIE_PALETTE.minimapViewportFill;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = DIE_PALETTE.minimapViewportStroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.restore();
  }

  private emitPerf() {
    if (!this.layout) return;
    const total = this.layout.files.length;
    const drawn = this.visibleFiles.length;
    const culledPct = total > 0 ? Math.max(0, Math.min(100, ((total - drawn) / total) * 100)) : 0;
    this.callbacks.onPerfUpdate?.({
      fps: this.currentFps,
      frameMs: Number(this.lastFrameMs.toFixed(2)),
      queryMs: Number(this.lastQueryMs.toFixed(3)),
      drawnFiles: drawn,
      totalFiles: total,
      culledPct: Number(culledPct.toFixed(1)),
      zoom: Number(this.viewport.scale.toFixed(2)),
      quadNodesVisited: this.lastNodesVisited,
    });
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWorldWidth: number): string {
  if (maxWorldWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWorldWidth) return text;
  if (text.length <= 3) return '';
  let lo = 1;
  let hi = text.length - 1;
  let best = '';
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = `${text.slice(0, mid)}…`;
    if (ctx.measureText(candidate).width <= maxWorldWidth) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

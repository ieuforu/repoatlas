import { formatBytes } from '../data/languages';
import type { DirRect, FileRect, PerfStats, Rect } from '../data/types';
import { rectIntersects } from './quadtree';
import {
  CITY_HIGHLIGHT_SHADE,
  getCityShade,
  getLanguageColor,
  STYLE_PALETTES,
  type VisualStyle,
} from './themes';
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

const MINIMAP_W = 168;
const MINIMAP_H = 105;
const MINIMAP_MARGIN = 14;
const ATLAS_CACHE_W = 3200;
const ATLAS_CACHE_H = 2000;

export class AtlasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private layout: AtlasLayout | null = null;
  private callbacks: AtlasRendererCallbacks;

  private style: VisualStyle = 'die';
  private viewport: Viewport = { x: 0, y: 0, scale: 0.25 };
  private targetViewport: Viewport | null = null;

  private screenW = 1280;
  private screenH = 800;
  private dpr = 1;

  private xray = false;
  private showMinimap = true;
  private reducedMotion = false;
  private searchQuery = '';
  private languageFilter: string | null = null;

  private selectedFileId: number | null = null;
  private hoveredFile: FileRect | null = null;

  private visibleFiles: FileRect[] = [];
  private minimapCache: HTMLCanvasElement | null = null;
  private atlasCache: HTMLCanvasElement | null = null;

  private draggingCanvas = false;
  private draggingMinimap = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private rafId: number | null = null;
  private lastFrameTs = 0;
  private lastPerfEmitTs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastFrameMs = 0;
  private lastQueryMs = 0;
  private lastNodesVisited = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: AtlasRendererCallbacks = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
    this.callbacks = callbacks;

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      mq.addEventListener?.('change', (ev) => {
        this.reducedMotion = ev.matches;
      });
    }

    this.resize();
  }

  start() {
    if (this.rafId !== null) return;
    this.lastFrameTs = performance.now();
    this.lastPerfEmitTs = this.lastFrameTs;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;

      this.stepCamera(dt);
      const t0 = performance.now();
      this.render();
      const renderElapsed = performance.now() - t0;

      this.lastFrameMs = this.lastFrameMs * 0.8 + renderElapsed * 0.2;
      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.4) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      if (now - this.lastPerfEmitTs >= 250) {
        this.lastPerfEmitTs = now;
        this.emitPerf();
      }

      this.rafId = requestAnimationFrame(frame);
    };

    this.rafId = requestAnimationFrame(frame);
  }

  destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setLayout(layout: AtlasLayout) {
    this.layout = layout;
    this.selectedFileId = null;
    this.hoveredFile = null;
    this.visibleFiles.length = 0;
    this.buildMinimapCache(layout);
    this.buildAtlasCache();
    this.fitAll(true);
    this.render();
    this.emitPerf();
  }

  setStyle(style: VisualStyle) {
    if (this.style === style) return;
    this.style = style;
    if (this.layout) {
      this.buildMinimapCache(this.layout);
      this.buildAtlasCache();
      this.render();
    }
  }

  setXRay(enabled: boolean) {
    this.xray = enabled;
  }

  setMinimapVisible(visible: boolean) {
    this.showMinimap = visible;
  }

  setFilters(searchQuery: string, languageFilter: string | null) {
    const nextSearch = searchQuery.trim().toLowerCase();
    if (this.searchQuery === nextSearch && this.languageFilter === languageFilter) {
      return;
    }
    this.searchQuery = nextSearch;
    this.languageFilter = languageFilter;
    if (this.layout) {
      this.buildAtlasCache();
    }
  }

  setSelectedFileId(id: number | null) {
    this.selectedFileId = id;
  }

  fitAll(instant = false) {
    if (!this.layout) return;
    const target = computeFitViewport(this.layout.bounds, this.screenW, this.screenH);
    if (instant || this.reducedMotion) {
      this.viewport = target;
      this.targetViewport = null;
    } else {
      this.targetViewport = target;
    }
  }

  flyToRect(rect: Rect) {
    const target = computeFitViewport(rect, this.screenW, this.screenH, 112, 72, 48);
    if (this.reducedMotion) {
      this.viewport = target;
      this.targetViewport = null;
    } else {
      this.targetViewport = target;
    }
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
    this.screenW = Math.max(320, rect.width || window.innerWidth);
    this.screenH = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    this.canvas.width = Math.round(this.screenW * this.dpr);
    this.canvas.height = Math.round(this.screenH * this.dpr);
  }

  handlePointerDown(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;

    this.lastPointerX = sx;
    this.lastPointerY = sy;
    this.dragMoved = false;
    this.targetViewport = null;

    if (this.isInsideMinimap(sx, sy)) {
      this.draggingMinimap = true;
      this.panViaMinimap(sx, sy);
      return;
    }

    this.draggingCanvas = true;
    this.canvas.style.cursor = 'grabbing';
  }

  handlePointerMove(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;

    if (this.draggingMinimap) {
      this.dragMoved = true;
      this.panViaMinimap(sx, sy);
      return;
    }

    if (this.draggingCanvas) {
      const dx = sx - this.lastPointerX;
      const dy = sy - this.lastPointerY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        this.dragMoved = true;
      }
      this.viewport.x += dx;
      this.viewport.y += dy;
      this.lastPointerX = sx;
      this.lastPointerY = sy;
      return;
    }

    if (this.isInsideMinimap(sx, sy)) {
      this.hoveredFile = null;
      this.canvas.style.cursor = 'crosshair';
      return;
    }

    if (!this.layout) return;
    const world = screenToWorld(this.viewport, sx, sy);
    const hit = this.layout.quadTree.hitTest(world.x, world.y);
    this.hoveredFile = hit;
    this.canvas.style.cursor = hit ? 'pointer' : 'grab';
  }

  handlePointerUp(clientX: number, clientY: number) {
    const wasDraggingMinimap = this.draggingMinimap;
    const wasMoved = this.dragMoved;
    this.draggingCanvas = false;
    this.draggingMinimap = false;
    this.canvas.style.cursor = this.hoveredFile ? 'pointer' : 'grab';

    if (wasDraggingMinimap || wasMoved || !this.layout) return;

    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    if (this.isInsideMinimap(sx, sy)) return;

    const world = screenToWorld(this.viewport, sx, sy);
    const hit = this.layout.quadTree.hitTest(world.x, world.y);
    this.selectedFileId = hit ? hit.id : null;
    this.callbacks.onSelectFile?.(hit);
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
    if (this.searchQuery && !file.path.toLowerCase().includes(this.searchQuery)) {
      return false;
    }
    return true;
  }

  private buildAtlasCache() {
    if (!this.layout) return;
    if (!this.atlasCache) {
      this.atlasCache = document.createElement('canvas');
      this.atlasCache.width = ATLAS_CACHE_W;
      this.atlasCache.height = ATLAS_CACHE_H;
    }
    const cctx = this.atlasCache.getContext('2d', { alpha: false });
    if (!cctx) return;

    const pal = STYLE_PALETTES[this.style];
    const b = this.layout.bounds;
    const cacheScale = ATLAS_CACHE_W / b.w;

    cctx.save();
    cctx.fillStyle = pal.backdrop;
    cctx.fillRect(0, 0, ATLAS_CACHE_W, ATLAS_CACHE_H);
    cctx.scale(cacheScale, cacheScale);

    this.drawFrameAndDistricts(cctx, b, cacheScale);
    if (this.style === 'city') {
      const sortedAll = [...this.layout.files];
      this.drawCityBuildings(cctx, sortedAll, cacheScale, false, false);
    } else {
      this.drawFlatFiles(cctx, this.layout.files, cacheScale, false);
    }
    cctx.restore();
  }

  private render() {
    const ctx = this.ctx;
    const pal = STYLE_PALETTES[this.style];

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    ctx.fillStyle = pal.backdrop;
    ctx.fillRect(0, 0, this.screenW, this.screenH);

    if (!this.layout) {
      ctx.restore();
      return;
    }

    const viewBounds = visibleWorldBounds(this.viewport, this.screenW, this.screenH);
    const scale = this.viewport.scale;

    this.drawBackdropGrid(ctx, viewBounds, scale, pal.gridDot);

    const qStart = performance.now();
    this.lastNodesVisited = this.layout.quadTree.queryRange(viewBounds, this.visibleFiles);
    this.lastQueryMs = this.lastQueryMs * 0.7 + (performance.now() - qStart) * 0.3;

    ctx.save();
    ctx.translate(this.viewport.x, this.viewport.y);
    ctx.scale(scale, scale);

    // Hybrid LOD: use single-blit cached bitmap for dense overviews, vector QuadTree LOD when zoomed in.
    const useOverviewCache = Boolean(this.atlasCache && this.visibleFiles.length > 900 && scale < 0.75);
    if (useOverviewCache && this.atlasCache) {
      const b = this.layout.bounds;
      if (this.style === 'city') {
        ctx.fillStyle = 'rgba(28, 27, 24, 0.14)';
        ctx.fillRect(b.x + 26, b.y + 30, b.w, b.h);
      }
      ctx.drawImage(this.atlasCache, b.x, b.y, b.w, b.h);

      // Keep hover & selection responsive on top of cached overview.
      if (this.style === 'city') {
        const sel = this.selectedFileId !== null ? this.layout.files[this.selectedFileId - 1] : null;
        if (sel) this.drawSingleCityBuilding(ctx, sel, scale, true, false, false);
        if (this.hoveredFile && (!sel || this.hoveredFile.id !== sel.id)) {
          this.drawSingleCityBuilding(ctx, this.hoveredFile, scale, true, false, false);
        }
      }
    } else {
      this.drawFrameAndDistricts(ctx, viewBounds, scale);
      if (this.style === 'city') {
        this.drawCityBuildings(ctx, this.visibleFiles, scale, true, true);
      } else {
        this.drawFlatFiles(ctx, this.visibleFiles, scale, true);
      }
    }

    if (this.style !== 'city') {
      if (this.hoveredFile) {
        const h = this.hoveredFile;
        ctx.strokeStyle = pal.hoverStroke;
        ctx.lineWidth = 2 / scale;
        ctx.strokeRect(h.x, h.y, h.w, h.h);
      }
      if (this.selectedFileId !== null) {
        const sel = this.layout.files[this.selectedFileId - 1];
        if (sel) {
          ctx.strokeStyle = pal.selectedStroke;
          ctx.lineWidth = 2.5 / scale;
          ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
        }
      }
    }

    if (this.xray) {
      this.layout.quadTree.drawDebug(ctx, viewBounds, scale, pal.xrayRgb);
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

  private drawBackdropGrid(ctx: CanvasRenderingContext2D, viewBounds: Rect, scale: number, dotColor: string) {
    const stepWorld = scale < 0.25 ? 240 : scale < 1 ? 120 : 48;
    const startX = Math.floor(viewBounds.x / stepWorld) * stepWorld;
    const startY = Math.floor(viewBounds.y / stepWorld) * stepWorld;
    const endX = viewBounds.x + viewBounds.w;
    const endY = viewBounds.y + viewBounds.h;

    if (this.style === 'blueprint') {
      ctx.strokeStyle = 'rgba(23, 22, 20, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let wx = startX; wx <= endX; wx += stepWorld) {
        const sx = Math.round(wx * scale + this.viewport.x) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.screenH);
      }
      for (let wy = startY; wy <= endY; wy += stepWorld) {
        const sy = Math.round(wy * scale + this.viewport.y) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(this.screenW, sy);
      }
      ctx.stroke();
      return;
    }

    ctx.fillStyle = dotColor;
    for (let wx = startX; wx <= endX; wx += stepWorld) {
      const sx = wx * scale + this.viewport.x;
      for (let wy = startY; wy <= endY; wy += stepWorld) {
        const sy = wy * scale + this.viewport.y;
        ctx.fillRect(Math.round(sx), Math.round(sy), 1.5, 1.5);
      }
    }
  }

  private drawFrameAndDistricts(ctx: CanvasRenderingContext2D, viewBounds: Rect, scale: number) {
    if (!this.layout) return;
    const pal = STYLE_PALETTES[this.style];
    const b = this.layout.bounds;

    if (this.style === 'city') {
      ctx.fillStyle = 'rgba(28, 27, 24, 0.14)';
      ctx.fillRect(b.x + 26, b.y + 30, b.w, b.h);
    }

    ctx.fillStyle = pal.frameFill;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = pal.frameBorder;
    ctx.lineWidth = (this.style === 'blueprint' ? 1.5 : 1.8) / scale;
    ctx.strokeRect(b.x, b.y, b.w, b.h);

    if (this.style === 'die') {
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
    }

    let blkNum = 0;
    for (let i = 0; i < this.layout.dirs.length; i++) {
      const dir = this.layout.dirs[i];
      if (!rectIntersects(dir, viewBounds)) continue;
      const sw = dir.w * scale;
      const sh = dir.h * scale;
      if (sw < 28 || sh < 20) continue;

      if (dir.depth === 1) blkNum += 1;

      ctx.fillStyle = dir.depth === 1 ? pal.districtTopFill : pal.districtSubFill;
      ctx.fillRect(dir.x, dir.y, dir.w, dir.h);

      ctx.strokeStyle = dir.depth === 1 ? pal.districtTopStroke : pal.districtSubStroke;
      ctx.lineWidth = (dir.depth === 1 ? 1.2 : 0.75) / scale;
      ctx.strokeRect(dir.x, dir.y, dir.w, dir.h);

      if (this.style === 'blueprint' && dir.depth === 1 && sw >= 100) {
        const arm = 5 / scale;
        ctx.strokeStyle = '#171614';
        ctx.lineWidth = 0.9 / scale;
        ctx.beginPath();
        for (const [cx, cy] of [
          [dir.x, dir.y],
          [dir.x + dir.w, dir.y],
          [dir.x, dir.y + dir.h],
          [dir.x + dir.w, dir.y + dir.h],
        ]) {
          ctx.moveTo(cx - arm, cy);
          ctx.lineTo(cx + arm, cy);
          ctx.moveTo(cx, cy - arm);
          ctx.lineTo(cx, cy + arm);
        }
        ctx.stroke();
      }

      if (dir.headerH > 0 && sw >= 76 && dir.headerH * scale >= 9) {
        const fontSize = Math.min(11.5 / scale, dir.headerH * 0.64);
        const topPad = (dir.headerH - fontSize) * 0.45;
        const accent = getLanguageColor(languageNameFromColor(dir.accentColor), this.style);

        ctx.fillStyle = this.style === 'blueprint' ? '#171614' : accent;
        ctx.fillRect(dir.x + 4 / scale, dir.y + topPad, 3 / scale, fontSize);

        ctx.fillStyle = dir.depth === 1 ? pal.districtTopLabel : pal.districtSubLabel;
        ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textBaseline = 'top';

        const prefix =
          this.style === 'die' && dir.depth === 1
            ? `BLK-${String(blkNum).padStart(2, '0')} · `
            : this.style === 'blueprint' && dir.depth === 1
              ? `SEC ${String(blkNum).padStart(2, '0')} — `
              : '';
        const text =
          this.style === 'die'
            ? `${prefix}${dir.name.toUpperCase()} (${dir.fileCount})`
            : `${prefix}${dir.name} (${dir.fileCount})`;

        const label = fitText(ctx, text, dir.w - 14 / scale);
        if (label) {
          ctx.fillText(label, dir.x + 10 / scale, dir.y + topPad);
        }
      }
    }
  }

  private drawFlatFiles(ctx: CanvasRenderingContext2D, list: FileRect[], scale: number, allowLabels: boolean) {
    const pal = STYLE_PALETTES[this.style];
    const filterOn = this.isFilterActive();

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const sw = f.w * scale;
      const sh = f.h * scale;
      const matched = !filterOn || this.matchesFilter(f);
      const tileColor = getLanguageColor(f.language, this.style);

      ctx.globalAlpha = matched ? (this.style === 'blueprint' ? 0.88 : 0.94) : 0.14;
      ctx.fillStyle = tileColor;
      ctx.fillRect(f.x, f.y, f.w, f.h);

      if (this.style === 'die' && sw >= 8 && sh >= 8 && matched) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(f.x, f.y, f.w, 1 / scale);
        ctx.fillRect(f.x, f.y, 1 / scale, f.h);
      }

      if (this.style === 'blueprint' && f.size >= 24000 && sw >= 16 && sh >= 16 && matched) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(f.x, f.y, f.w, f.h);
        ctx.clip();
        ctx.strokeStyle = 'rgba(23, 22, 20, 0.18)';
        ctx.lineWidth = 0.75 / scale;
        const step = 8 / scale;
        ctx.beginPath();
        for (let d = -f.h; d < f.w + f.h; d += step) {
          ctx.moveTo(f.x + d, f.y + f.h);
          ctx.lineTo(f.x + d + f.h, f.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (sw >= 8 && sh >= 8) {
        ctx.strokeStyle = filterOn && matched ? pal.tileMatchedStroke : pal.tileStroke;
        ctx.lineWidth = (filterOn && matched ? 1.3 : this.style === 'blueprint' ? 0.75 : 0.8) / scale;
        ctx.strokeRect(f.x, f.y, f.w, f.h);
      }

      if (allowLabels && sw >= 48 && sh >= 18 && (!filterOn || matched)) {
        ctx.globalAlpha = 1;
        const labelPx = Math.min(12, Math.max(9.5, Math.min(sw * 0.14, sh * 0.34)));
        const worldFont = labelPx / scale;
        ctx.font = `600 ${worldFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = pal.tileLabelInk;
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
          ctx.fillStyle = pal.tileSubLabelInk;
          ctx.fillText(formatBytes(f.size), f.x + padX, f.y + padY + (labelPx + 2) / scale);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCityBuildings(
    ctx: CanvasRenderingContext2D,
    list: FileRect[],
    scale: number,
    allowLabels: boolean,
    checkInteractive: boolean,
  ) {
    const filterOn = this.isFilterActive();
    list.sort((a, b) => a.y + a.h - (b.y + b.h));

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const matched = !filterOn || this.matchesFilter(f);
      const isActive =
        (checkInteractive &&
          ((this.hoveredFile && this.hoveredFile.id === f.id) || this.selectedFileId === f.id)) ||
        (filterOn && matched);
      this.drawSingleCityBuilding(ctx, f, scale, isActive, filterOn && !matched, allowLabels);
    }
    ctx.globalAlpha = 1;
  }

  private drawSingleCityBuilding(
    ctx: CanvasRenderingContext2D,
    f: FileRect,
    scale: number,
    isActive: boolean,
    dimmed: boolean,
    allowLabels: boolean,
  ) {
    const sw = f.w * scale;
    const sh = f.h * scale;
    const shade = isActive ? CITY_HIGHLIGHT_SHADE : getCityShade(f.language);

    const rawExtrude = Math.min(34, Math.max(2.5, Math.log2(Math.max(f.size, 256) / 180) * 4.4));
    const maxForTile = Math.max(2, Math.min(rawExtrude, Math.min(f.w, f.h) * 0.72 + 10));
    const extrude = isActive ? maxForTile * 1.15 : maxForTile;
    const dx = extrude * 0.42;
    const dy = extrude * 0.68;

    ctx.globalAlpha = dimmed ? 0.2 : 1;

    if (sw < 3.6 && sh < 3.6) {
      ctx.fillStyle = shade.side;
      ctx.fillRect(f.x + 1 / scale, f.y + 1 / scale, f.w, f.h);
      ctx.fillStyle = shade.top;
      ctx.fillRect(f.x - dx * 0.4, f.y - dy * 0.4, f.w, f.h);
      return;
    }

    ctx.fillStyle = 'rgba(28, 27, 24, 0.16)';
    ctx.fillRect(f.x + dx * 0.65, f.y + dy * 0.35, f.w, f.h);

    const rx = f.x - dx;
    const ry = f.y - dy;

    ctx.fillStyle = shade.side;
    ctx.beginPath();
    ctx.moveTo(rx + f.w, ry);
    ctx.lineTo(f.x + f.w, f.y);
    ctx.lineTo(f.x + f.w, f.y + f.h);
    ctx.lineTo(rx + f.w, ry + f.h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = shade.front;
    ctx.beginPath();
    ctx.moveTo(rx, ry + f.h);
    ctx.lineTo(rx + f.w, ry + f.h);
    ctx.lineTo(f.x + f.w, f.y + f.h);
    ctx.lineTo(f.x, f.y + f.h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = shade.top;
    ctx.fillRect(rx, ry, f.w, f.h);

    if (sw >= 8 && sh >= 8) {
      ctx.strokeStyle = isActive ? '#1c1b18' : 'rgba(28, 27, 24, 0.32)';
      ctx.lineWidth = (isActive ? 1.2 : 0.7) / scale;
      ctx.strokeRect(rx, ry, f.w, f.h);
    }

    if (allowLabels && sw >= 48 && sh >= 18 && !dimmed) {
      const labelPx = Math.min(11.5, Math.max(9.5, Math.min(sw * 0.14, sh * 0.34)));
      ctx.font = `600 ${labelPx / scale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = isActive ? '#ffffff' : '#1c1b18';
      ctx.textBaseline = 'top';

      const padX = 4 / scale;
      const padY = 3 / scale;
      const title = fitText(ctx, f.name, f.w - padX * 2.8);
      if (title) {
        ctx.fillText(title, rx + padX, ry + padY);
      }
      if (sh >= 34 && sw >= 58) {
        const subPx = Math.max(8.5, labelPx - 2);
        ctx.font = `500 ${subPx / scale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = isActive ? 'rgba(255,255,255,0.86)' : 'rgba(28, 27, 24, 0.65)';
        ctx.fillText(formatBytes(f.size), rx + padX, ry + padY + (labelPx + 2) / scale);
      }
    }
  }

  private drawHoverChip(ctx: CanvasRenderingContext2D, file: FileRect) {
    const pal = STYLE_PALETTES[this.style];
    let anchorX = file.x + file.w * 0.5;
    let anchorY = file.y;
    if (this.style === 'city') {
      const rawExtrude = Math.min(34, Math.max(2.5, Math.log2(Math.max(file.size, 256) / 180) * 4.4));
      const extrude = Math.max(2, Math.min(rawExtrude, Math.min(file.w, file.h) * 0.72 + 10)) * 1.15;
      anchorX -= extrude * 0.42;
      anchorY -= extrude * 0.68;
    }
    const screen = worldToScreen(this.viewport, anchorX, anchorY);
    const label = `${file.path} · ${formatBytes(file.size)}`;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const textW = Math.ceil(ctx.measureText(label).width);
    const chipW = textW + 18;
    const chipH = 24;
    const cx = Math.max(12, Math.min(this.screenW - chipW - 12, Math.round(screen.x - chipW / 2)));
    const cy = Math.max(98, Math.round(screen.y - chipH - 10));

    ctx.fillStyle = pal.hoverChipBg;
    ctx.beginPath();
    ctx.roundRect(cx, cy, chipW, chipH, this.style === 'blueprint' ? 2 : 6);
    ctx.fill();
    ctx.strokeStyle = pal.hoverChipBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = this.style === 'city' ? '#ff4d00' : getLanguageColor(file.language, this.style);
    ctx.fillRect(cx + 7, cy + 8, 7, 7);

    ctx.fillStyle = pal.hoverChipText;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx + 18, cy + chipH / 2 + 0.5);
  }

  private buildMinimapCache(layout: AtlasLayout) {
    const off = document.createElement('canvas');
    off.width = MINIMAP_W * 2;
    off.height = MINIMAP_H * 2;
    const octx = off.getContext('2d');
    if (!octx) return;

    const pal = STYLE_PALETTES[this.style];
    octx.fillStyle = pal.frameFill;
    octx.fillRect(0, 0, off.width, off.height);

    const sx = off.width / layout.bounds.w;
    const sy = off.height / layout.bounds.h;
    for (let i = 0; i < layout.files.length; i++) {
      const f = layout.files[i];
      octx.fillStyle = getLanguageColor(f.language, this.style);
      octx.fillRect(f.x * sx, f.y * sy, Math.max(1, f.w * sx), Math.max(1, f.h * sy));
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
    const pal = STYLE_PALETTES[this.style];
    const m = this.minimapRect();

    ctx.save();
    ctx.fillStyle = pal.minimapBg;
    ctx.beginPath();
    ctx.roundRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4, this.style === 'blueprint' ? 2 : 8);
    ctx.fill();

    ctx.drawImage(this.minimapCache, m.x, m.y, m.w, m.h);

    ctx.strokeStyle = pal.minimapFrame;
    ctx.lineWidth = 1;
    ctx.strokeRect(m.x, m.y, m.w, m.h);

    ctx.beginPath();
    ctx.rect(m.x, m.y, m.w, m.h);
    ctx.clip();

    const rx = m.x + ((viewBounds.x - this.layout.bounds.x) / this.layout.bounds.w) * m.w;
    const ry = m.y + ((viewBounds.y - this.layout.bounds.y) / this.layout.bounds.h) * m.h;
    const rw = (viewBounds.w / this.layout.bounds.w) * m.w;
    const rh = (viewBounds.h / this.layout.bounds.h) * m.h;

    ctx.fillStyle = pal.minimapViewportFill;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = pal.minimapViewportStroke;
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

const COLOR_TO_LANG: Record<string, string> = {
  '#3b82f6': 'TypeScript',
  '#eab308': 'JavaScript',
  '#06b6d4': 'Go',
  '#f97316': 'Swift',
  '#e11d48': 'Rust',
  '#84cc16': 'Python',
  '#a855f7': 'CSS',
  '#ec4899': 'HTML',
  '#64748b': 'Config',
  '#94a3b8': 'Markdown',
  '#10b981': 'C / Systems',
  '#14b8a6': 'Shell',
};

function languageNameFromColor(hex: string): string {
  return COLOR_TO_LANG[hex] ?? 'Other';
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

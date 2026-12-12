import type { Rect } from '../data/types';

export interface SpatialItem extends Rect {
  id: number;
  _lastQueryId?: number;
}

export function rectIntersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectContainsPoint(r: Rect, px: number, py: number): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

export class QuadTree<T extends SpatialItem> {
  readonly bounds: Rect;
  readonly capacity: number;
  readonly maxDepth: number;
  readonly depth: number;

  private items: T[] = [];
  private children: [QuadTree<T>, QuadTree<T>, QuadTree<T>, QuadTree<T>] | null = null;
  private static globalQueryId = 0;

  constructor(bounds: Rect, capacity = 24, maxDepth = 9, depth = 0) {
    this.bounds = bounds;
    this.capacity = capacity;
    this.maxDepth = maxDepth;
    this.depth = depth;
  }

  insert(item: T): boolean {
    if (!rectIntersects(this.bounds, item)) {
      return false;
    }

    if (!this.children && (this.items.length < this.capacity || this.depth >= this.maxDepth)) {
      this.items.push(item);
      return true;
    }

    if (!this.children) {
      this.subdivide();
    }

    if (this.items.length > 0) {
      for (let i = 0; i < this.items.length; i++) {
        const existing = this.items[i];
        for (let c = 0; c < 4; c++) {
          this.children![c].insert(existing);
        }
      }
      this.items.length = 0;
    }

    let inserted = false;
    for (let c = 0; c < 4; c++) {
      if (this.children![c].insert(item)) {
        inserted = true;
      }
    }
    return inserted;
  }

  private subdivide() {
    const { x, y, w, h } = this.bounds;
    const midX = x + w * 0.5;
    const midY = y + h * 0.5;
    const leftW = midX - x;
    const rightW = x + w - midX;
    const topH = midY - y;
    const bottomH = y + h - midY;
    const nextDepth = this.depth + 1;
    this.children = [
      new QuadTree<T>({ x, y, w: leftW, h: topH }, this.capacity, this.maxDepth, nextDepth),
      new QuadTree<T>({ x: midX, y, w: rightW, h: topH }, this.capacity, this.maxDepth, nextDepth),
      new QuadTree<T>({ x, y: midY, w: leftW, h: bottomH }, this.capacity, this.maxDepth, nextDepth),
      new QuadTree<T>({ x: midX, y: midY, w: rightW, h: bottomH }, this.capacity, this.maxDepth, nextDepth),
    ];
  }

  private clearQueryStamps() {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i]._lastQueryId = 0;
    }
    if (this.children) {
      for (let i = 0; i < 4; i++) {
        this.children[i].clearQueryStamps();
      }
    }
  }

  // Zero-allocation range query: caller reuses `out` array across frames.
  queryRange(range: Rect, out: T[]): number {
    out.length = 0;
    if (QuadTree.globalQueryId >= Number.MAX_SAFE_INTEGER) {
      this.clearQueryStamps();
      QuadTree.globalQueryId = 0;
    }
    QuadTree.globalQueryId += 1;
    const qid = QuadTree.globalQueryId;
    return this.queryInternal(range, out, qid);
  }

  private queryInternal(range: Rect, out: T[], qid: number): number {
    if (!rectIntersects(this.bounds, range)) {
      return 0;
    }

    let visited = 1;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (item._lastQueryId !== qid) {
        item._lastQueryId = qid;
        if (rectIntersects(item, range)) {
          out.push(item);
        }
      }
    }

    if (this.children) {
      for (let i = 0; i < 4; i++) {
        visited += this.children[i].queryInternal(range, out, qid);
      }
    }
    return visited;
  }

  hitTest(px: number, py: number): T | null {
    if (!rectContainsPoint(this.bounds, px, py)) {
      return null;
    }
    if (this.children) {
      for (let i = 3; i >= 0; i--) {
        const hit = this.children[i].hitTest(px, py);
        if (hit) return hit;
      }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (rectContainsPoint(item, px, py)) {
        return item;
      }
    }
    return null;
  }

  drawDebug(ctx: CanvasRenderingContext2D, viewBounds: Rect, scale: number, rgbColor = '34, 211, 238') {
    if (!rectIntersects(this.bounds, viewBounds)) {
      return;
    }

    const alpha = 0.2 + (this.depth / this.maxDepth) * 0.5;
    ctx.strokeStyle = `rgba(${rgbColor}, ${alpha})`;
    ctx.lineWidth = 1 / scale;
    ctx.strokeRect(this.bounds.x, this.bounds.y, this.bounds.w, this.bounds.h);

    if (this.depth > 0 && this.bounds.w * scale > 84 && this.bounds.h * scale > 28) {
      ctx.fillStyle = `rgba(${rgbColor}, ${Math.min(0.92, alpha + 0.18)})`;
      ctx.font = `600 ${10 / scale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textBaseline = 'top';
      ctx.fillText(
        `d${this.depth}${this.children ? '' : ` · ${this.items.length}`}`,
        this.bounds.x + 5 / scale,
        this.bounds.y + 4 / scale,
      );
    }

    if (this.children) {
      for (let i = 0; i < 4; i++) {
        this.children[i].drawDebug(ctx, viewBounds, scale, rgbColor);
      }
    }
  }
}

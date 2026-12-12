import { describe, expect, it } from 'vitest';
import { QuadTree, type SpatialItem } from './quadtree';

describe('QuadTree', () => {
  it('inserts items, culls out-of-bounds queries, and deduplicates across quadrants', () => {
    const qt = new QuadTree<SpatialItem>({ x: 0, y: 0, w: 1000, h: 1000 }, 4, 6);

    // Insert 200 small items + 1 straddling center boundary item
    for (let i = 1; i <= 200; i++) {
      const col = i % 20;
      const row = Math.floor(i / 20);
      qt.insert({ id: i, x: col * 48 + 4, y: row * 48 + 4, w: 20, h: 20 });
    }
    qt.insert({ id: 999, x: 490, y: 490, w: 40, h: 40 });

    const out: SpatialItem[] = [];
    qt.queryRange({ x: 0, y: 0, w: 100, h: 100 }, out);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThan(20);

    // Query covering the center straddling item must return id 999 exactly once
    qt.queryRange({ x: 480, y: 480, w: 60, h: 60 }, out);
    const straddlers = out.filter((s) => s.id === 999);
    expect(straddlers).toHaveLength(1);
  });

  it('performs accurate point hit testing', () => {
    const qt = new QuadTree<SpatialItem>({ x: 0, y: 0, w: 500, h: 500 }, 2, 5);
    qt.insert({ id: 1, x: 10, y: 10, w: 40, h: 40 });
    qt.insert({ id: 2, x: 300, y: 300, w: 80, h: 80 });

    expect(qt.hitTest(25, 25)?.id).toBe(1);
    expect(qt.hitTest(340, 340)?.id).toBe(2);
    expect(qt.hitTest(200, 200)).toBeNull();
  });

  it('does not miss outer-boundary points after subdividing fractional IEEE-754 bounds', () => {
    // In IEEE-754, 3 + 0.6 === 3.6, whereas (3 + 0.3) + 0.3 === 3.5999999999999996 < 3.6
    const qt = new QuadTree<SpatialItem>({ x: 3, y: 3, w: 0.6, h: 0.6 }, 2, 6);
    qt.insert({ id: 1, x: 3.05, y: 3.05, w: 0.1, h: 0.1 });
    qt.insert({ id: 2, x: 3.2, y: 3.2, w: 0.1, h: 0.1 });
    qt.insert({ id: 42, x: 3.4, y: 3.4, w: 0.2, h: 0.2 });

    expect(qt.hitTest(3.6, 3.6)?.id).toBe(42);
  });

  it('recovers cleanly when monotonic query stamp reaches Number.MAX_SAFE_INTEGER', () => {
    const qt = new QuadTree<SpatialItem>({ x: 0, y: 0, w: 400, h: 400 }, 2, 5);
    qt.insert({ id: 1, x: 10, y: 10, w: 40, h: 40 });
    qt.insert({ id: 2, x: 180, y: 180, w: 40, h: 40 });
    qt.insert({ id: 3, x: 320, y: 320, w: 40, h: 40 });

    const qtStatic = QuadTree as unknown as { globalQueryId: number };
    const prevId = qtStatic.globalQueryId;
    try {
      qtStatic.globalQueryId = Number.MAX_SAFE_INTEGER - 1;
      const out: SpatialItem[] = [];

      qt.queryRange({ x: 0, y: 0, w: 400, h: 400 }, out);
      expect(out.map((i) => i.id).sort()).toEqual([1, 2, 3]);

      // Crosses MAX_SAFE_INTEGER threshold — must reset stamps and still return all 3 items without duplicates
      qt.queryRange({ x: 0, y: 0, w: 400, h: 400 }, out);
      expect(out.map((i) => i.id).sort()).toEqual([1, 2, 3]);

      qt.queryRange({ x: 170, y: 170, w: 60, h: 60 }, out);
      expect(out.map((i) => i.id)).toEqual([2]);
    } finally {
      qtStatic.globalQueryId = prevId + 10;
    }
  });
});

import { describe, expect, it } from 'vitest';
import { PRESET_DATASETS } from '../data/presets';
import { buildAtlasLayout } from './treemap';

describe('buildAtlasLayout', () => {
  it('lays out all 5,000 preset files within world bounds with valid coordinates', () => {
    const dataset = PRESET_DATASETS[0];
    expect(dataset.files.length).toBe(5000);

    const layout = buildAtlasLayout(dataset, 4800, 3000);
    expect(layout.files.length).toBe(5000);
    expect(layout.dirs.length).toBeGreaterThan(5);

    const langTotal = layout.languages.reduce((sum, l) => sum + l.count, 0);
    expect(langTotal).toBe(5000);

    for (const f of layout.files) {
      expect(Number.isFinite(f.x)).toBe(true);
      expect(Number.isFinite(f.y)).toBe(true);
      expect(f.w).toBeGreaterThan(0);
      expect(f.h).toBeGreaterThan(0);
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(4800.01);
      expect(f.y + f.h).toBeLessThanOrEqual(3000.01);
    }
  });

  it('builds authentic repository presets cleanly', () => {
    const sim = PRESET_DATASETS.find((d) => d.repo === 'simulator-re')!;
    const layout = buildAtlasLayout(sim, 4800, 3000);
    expect(layout.files.length).toBe(sim.files.length);
    expect(layout.quadTree.hitTest(layout.files[0].x + 1, layout.files[0].y + 1)).not.toBeNull();
  });
});

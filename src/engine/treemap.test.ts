import { describe, expect, it } from 'vitest';
import { PRESET_DATASETS } from '../data/presets';
import { buildAtlasLayout } from './treemap';

describe('buildAtlasLayout', () => {
  it('lazily generates and memoizes synthetic preset file lists on first access', () => {
    const megaDescriptor = Object.getOwnPropertyDescriptor(PRESET_DATASETS[1], 'files');
    expect(typeof megaDescriptor?.get).toBe('function');

    const firstAccess = PRESET_DATASETS[0].files;
    const secondAccess = PRESET_DATASETS[0].files;
    expect(firstAccess).toBe(secondAccess);
    expect(firstAccess.length).toBe(5000);
  });

  it('lays out all 5,000 preset files within world bounds with valid coordinates and lowerPath', () => {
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
      expect(f.lowerPath).toBe(f.path.toLowerCase());
    }
  });

  it('assigns deterministic 1-based blockIndex on top-level dirs and dominantLanguage on all dirs', () => {
    const sim = PRESET_DATASETS.find((d) => d.repo === 'simulator-re')!;
    const layout = buildAtlasLayout(sim, 4800, 3000);
    expect(layout.files.length).toBe(sim.files.length);
    expect(layout.quadTree.hitTest(layout.files[0].x + 1, layout.files[0].y + 1)).not.toBeNull();

    const topDirs = layout.dirs.filter((d) => d.depth === 1);
    expect(topDirs.length).toBeGreaterThan(0);
    expect(topDirs.map((d) => d.blockIndex)).toEqual(topDirs.map((_, idx) => idx + 1));

    for (const dir of layout.dirs) {
      expect(dir.dominantLanguage.length).toBeGreaterThan(0);
      if (dir.depth > 1) {
        expect(dir.blockIndex).toBeUndefined();
      }
    }

    const coreSim = layout.files.find((f) => f.path === 'Sources/simre/CoreSim.swift');
    expect(coreSim?.lowerPath).toBe('sources/simre/coresim.swift');
  });
});

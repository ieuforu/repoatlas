import { describe, expect, it } from 'vitest';
import { PRESET_DATASETS } from '../data/presets';
import type { RepoDataset } from '../data/types';
import { rectIntersects } from './quadtree';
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
      expect(f.x + f.w).toBeLessThanOrEqual(4800);
      expect(f.y + f.h).toBeLessThanOrEqual(3000);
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

  it('handles all-zero-byte repos and non-finite file sizes without NaN coordinates or dropped siblings', () => {
    const zeroAndMalformed: RepoDataset = {
      id: 'gh:acme/empty-files@main',
      owner: 'acme',
      repo: 'empty-files',
      branch: 'main',
      source: 'github',
      files: [
        { path: 'pkg/__init__.py', size: 0 },
        { path: 'pkg/.gitkeep', size: 0 },
        { path: 'pkg/broken-nan.ts', size: Number.NaN },
        { path: 'pkg/broken-inf.ts', size: Number.POSITIVE_INFINITY },
        { path: 'pkg/broken-neg.ts', size: -42 },
      ],
    };

    const layout = buildAtlasLayout(zeroAndMalformed, 1200, 800);
    expect(layout.files).toHaveLength(5);
    for (const f of layout.files) {
      expect(f.size).toBe(0);
      expect(Number.isFinite(f.x)).toBe(true);
      expect(Number.isFinite(f.y)).toBe(true);
      expect(f.w).toBeGreaterThan(0);
      expect(f.h).toBeGreaterThan(0);
    }
    expect(layout.dirs.every((d) => d.totalBytes === 0 && Number.isFinite(d.w) && Number.isFinite(d.h))).toBe(true);
    expect(layout.languages.every((l) => l.bytes === 0)).toBe(true);
  });

  it('keeps narrow cells strictly non-overlapping under extreme file weight skew', () => {
    const skewedFiles = [
      { path: 'giant/bundle.js', size: 50_000_000 },
      ...Array.from({ length: 40 }, (_, i) => ({
        path: `tiny/file-${i}.ts`,
        size: 0,
      })),
    ];
    const skewedRepo: RepoDataset = {
      id: 'gh:acme/skewed@main',
      owner: 'acme',
      repo: 'skewed',
      branch: 'main',
      source: 'github',
      files: skewedFiles,
    };

    const layout = buildAtlasLayout(skewedRepo, 400, 300);
    expect(layout.files.length).toBeGreaterThan(10);
    for (let i = 0; i < layout.files.length; i++) {
      for (let j = i + 1; j < layout.files.length; j++) {
        expect(rectIntersects(layout.files[i], layout.files[j])).toBe(false);
      }
    }
  });
});

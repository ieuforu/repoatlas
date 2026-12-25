import { expect, it } from 'vitest';
import { buildShareableRepoUrl } from './github';
import { compareTrees, SnapshotCache } from './snapshots';
import { replay } from './replay';

it('compares file paths and sizes in the direction of travel', () => {
  const before = replay[0].dataset;
  const after = replay[1].dataset;
  const forward = compareTrees(before, after)!;
  expect(forward.added).toEqual(new Set(['src/engine/themes.ts']));
  expect(forward.resized.has('src/App.tsx')).toBe(true);
  expect(forward.removed).toBe(0);
  expect(compareTrees(after, before)?.removed).toBe(1);
  expect(compareTrees({ ...before, truncated: true }, after)).toBeUndefined();
  expect(compareTrees(before, { ...after, truncated: true })).toBeUndefined();
});

it('bounds retained files and pins links to each commit when trees are reused', () => {
  const cache = new SnapshotCache(40);
  const [a, b] = replay;
  cache.remember(a.dataset);
  const reused = cache.lookup({ ...a.revision, sha: 'different' })!;
  expect(reused.files).toBe(a.dataset.files);
  expect(reused.branch).toBe('different');
  expect(reused.id).toContain('@different');
  cache.remember(b.dataset);
  expect(cache.lookup(a.revision)).toBeUndefined();
  expect(cache.lookup(b.revision)).toEqual(b.dataset);
});

it('shares replay positions without leaking the previous repo or stale demo parameters', () => {
  const url = buildShareableRepoUrl('https://atlas.selena.ink/?repo=a/b', replay[0].dataset, true);
  expect(url).toBe('https://atlas.selena.ink/?replay=e0912fb');
  expect(buildShareableRepoUrl(url, { source: 'github', owner: 'a', repo: 'b' }))
    .toBe('https://atlas.selena.ink/?repo=a%2Fb');
});

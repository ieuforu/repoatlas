import { expect, it } from 'vitest';
import { replay } from './replay';

it('reconstructs the original RepoAtlas trees in order, including deleted files', () => {
  expect(replay).toHaveLength(12);
  expect(replay[0].revision.sha).toMatch(/^e0912fb/);
  expect(replay.at(-1)?.revision.sha).toMatch(/^f94b2bf/);

  for (const { revision, dataset } of replay) {
    expect(dataset.branch).toBe(revision.sha);
    expect(dataset.treeSha).toBe(revision.treeSha);
  }
  expect(replay[3].dataset.files).toContainEqual({ path: '.github/workflows/pages.yml', size: 848 });
  expect(replay[4].dataset.files.some((file) => file.path === '.github/workflows/pages.yml')).toBe(false);
  expect(replay.map(({ dataset }) => dataset.files.reduce((bytes, file) => bytes + file.size, 0)))
    .toEqual([137919, 157460, 159089, 143802, 143683, 542598, 526689, 543963, 545724, 545869, 545923, 565072]);
});

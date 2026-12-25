import { expect, it } from 'vitest';
import { replay } from '../data/replay';
import { buildAtlasLayout } from './treemap';
import { tileMotion } from './tileMotion';

it('moves surviving paths and grows or shrinks tiles without mutating either layout', () => {
  const [a, b, c] = buildAtlasLayout(replay[1].dataset, 4800, 3000).files;
  const from = { ...a, x: 0 };
  const to = { ...a, x: 100 };
  const tween = tileMotion([from, b], [c, to]);
  expect(tween(0).map((file) => file.w)).toEqual([0, a.w, b.w]);
  expect(tween(0.5)[1].x).toBe(50);
  expect(tween(1).map((file) => file.w)).toEqual([c.w, a.w, 0]);
  expect(from.x).toBe(0);
  expect(to.x).toBe(100);
});

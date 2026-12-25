import type { FileRect, Rect } from '../data/types';

function center(rect: Rect): Rect {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: 0, h: 0 };
}

// Keep both QuadTrees and the export cache immutable. Only the temporary
// drawing rectangles change during a transition, with no per-frame copies.
export function tileMotion(before: FileRect[], after: FileRect[]) {
  const prior = new Map(before.map((file) => [file.path, file]));
  const moves = after.map((file) => {
    const from = prior.get(file.path) ?? center(file);
    prior.delete(file.path);
    return { from, to: file as Rect, tile: { ...file } };
  });
  for (const file of prior.values()) {
    moves.push({ from: file, to: center(file), tile: { ...file } });
  }
  const tiles = moves.map(({ tile }) => tile);
  return (progress: number) => {
    const t = progress * progress * (3 - 2 * progress);
    for (const { from, to, tile } of moves) {
      tile.x = from.x + (to.x - from.x) * t;
      tile.y = from.y + (to.y - from.y) * t;
      tile.w = from.w + (to.w - from.w) * t;
      tile.h = from.h + (to.h - from.h) * t;
    }
    return tiles;
  };
}

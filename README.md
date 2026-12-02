# RepoAtlas

**120fps infinite-canvas explorer for any GitHub repository** — powered by a Squarified Treemap layout, zero-allocation QuadTree spatial indexing, semantic zoom, and live GitHub Trees API loading.

## Features

- **Three Visual Styles (`1` / `2` / `3`)**:
  - **Die Shot (`1`)**: Silicon wafer photolithography palette, bus lanes, perimeter pin ticks, and `BLK-01` silkscreen captions.
  - **Blueprint (`2`)**: Warm archival drafting paper, millimeter grid, mineral ink washes, corner `+` registration marks, and diagonal CAD hatching on large files.
  - **2.5D City (`3`)**: Architectural white-model extruded towers scaled logarithmically by file byte size, with international orange (`#ff4d00`) highlights.
- **Any Public GitHub Repo**: Paste `owner/repo` or a GitHub URL to map its entire file tree into directory neighborhoods colored by language and sized by byte weight.
- **Zero-Allocation QuadTree Spatial Index**: `queryRange` reuses a single array with monotonically increasing query IDs (`_lastQueryId`) to cull off-screen tiles in sub-millisecond time—even on 25,000-file monorepos.
- **QuadTree X-Ray (`Q`)**: Toggle the live spatial subdivision overlay to watch the QuadTree prune quadrants outside the viewport in real time.
- **Semantic Zoom (Multi-LOD)**: Overview zooms render crisp color districts; zooming in reveals directory headers, filenames, and file sizes without overlapping labels.
- **Interactive Minimap & Search**: Drag inside the bottom-right minimap to pan, filter paths with `/`, click `Fly (N)` to jump to matching files, or press `H` for a clean `Record View`.
- **Built-in Instant Presets**: Explore `5k Monorepo`, `25k Stress`, `ieuforu/simulator-re`, and `ieuforu/deskclub` offline with zero API calls.

## Architecture

```
GitHub Trees API / Presets
         │
         ▼
Squarified Treemap (src/engine/treemap.ts)
         │  builds FileRect[] + DirRect[] + QuadTree<FileRect>
         ▼
AtlasRenderer (src/engine/renderer.ts)
  ├── Independent requestAnimationFrame loop (zero per-frame React state)
  ├── QuadTree.queryRange(viewBounds, reusedBuffer)
  ├── Semantic LOD rendering + search/language dimming
  └── Cached overview Minimap + throttled 4 Hz Perf HUD
```

## Quickstart

```sh
pnpm install
pnpm dev
```

Run checks and production build:

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm preview
```

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `1` / `2` / `3` | Switch between Die Shot, Blueprint, and 2.5D City |
| `Q` | Toggle QuadTree X-Ray overlay |
| `0` | Fit entire repository |
| `/` | Focus path search filter |
| `H` | Toggle clean Record View (hides HUD overlays) |

## Measuring Performance

The bottom-left HUD reports observed live metrics from the current frame loop (`FPS`, `FRAME` render duration in ms, `QT QUERY` time, `VISIBLE / TOTAL` tiles, `CULLED %`, `ZOOM`, and `LAYOUT` build duration).

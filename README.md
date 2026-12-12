# RepoAtlas

[![CI](https://github.com/ieuforu/repoatlas/actions/workflows/ci.yml/badge.svg)](https://github.com/ieuforu/repoatlas/actions/workflows/ci.yml)

**Turn any GitHub repository into an interactive 120fps silicon die shot** — powered by a Squarified Treemap layout, zero-allocation QuadTree spatial indexing, semantic zoom, and live GitHub Trees API loading.

**Live demo:** [https://atlas.selena.ink](https://atlas.selena.ink)

![RepoAtlas silicon die-shot preview](public/og.png)

## Features

- **Silicon Die Shot Aesthetic**: Photolithography metallic palette, perimeter pin-ticks, `BLK-01` silkscreen district headers, and laser-gold QuadTree X-Ray overlay (`Q`).
- **Any Public GitHub Repo**: Paste `owner/repo` or a GitHub URL to map its entire file tree into directory blocks colored by language and scaled by byte weight.
- **Zero-Allocation QuadTree + Hybrid LOD**: Combines an offscreen overview cache with live `QuadTree.queryRange` culling so massive 25,000-file repositories pan and zoom smoothly with sub-millisecond query times.
- **Semantic Zoom & Inspector**: Zooming in reveals crisp filenames and file sizes; clicking any tile opens path, language, size, GitHub link, and on-demand source preview.
- **Interactive Minimap, Shareable URLs & PNG Export**: Drag inside the bottom-right minimap to navigate, filter paths with `/`, press `H` for clean `Record View`, press `S` to export a high-res PNG die shot, share direct links via `?repo=owner/repo`, or test offline presets (`5k Monorepo`, `25k Stress`, `ieuforu/simulator-re`, `ieuforu/deskclub`).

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
  ├── Hybrid LOD: offscreen silicon overview cache ↔ QuadTree vector zoom
  ├── Semantic LOD labels + search/language filtering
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
| `Q` | Toggle QuadTree X-Ray overlay |
| `0` | Fit entire repository |
| `/` | Focus path search filter |
| `H` | Toggle clean Record View (hides HUD overlays) |
| `S` | Save high-res PNG die shot |

## Measuring Performance

The bottom-left HUD reports live observed metrics from the active render loop (`FPS`, `FRAME` render time in ms, `QT QUERY` time, `VISIBLE / TOTAL` tiles, `CULLED %`, `ZOOM`, and `LAYOUT` build time).

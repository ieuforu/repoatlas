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

## Git Time Travel

Choose **Git Time Travel · Demo** on any preset to replay RepoAtlas’s first 12 commits offline. Press ▶ or scrub the timeline. The demo uses real Git file paths and sizes from `e0912fb` through `f94b2bf`. Only source previews need a network request.

To explore another repository, map an `owner/repo` or GitHub branch URL and choose **Git Time Travel**. The timeline opens at the latest commit. Press ▶ to replay from the beginning, use the step buttons or arrow keys on the slider, or choose **Latest**. Closing the panel restores the original map.

- The panel compares each map to the **last displayed snapshot**, identified by its short SHA. Mint outlines show new paths, gold outlines show files whose byte sizes changed, and the red count shows removed paths. A rename counts as removal and addition. Edits with unchanged size are invisible. Partial trees skip comparisons.
- Selecting a tile pauses playback. File links, source previews, PNG exports and **Copy Link** follow the displayed revision. A shared live snapshot opens at its pinned SHA. A demo link such as `?replay=e0912fb` restores the offline timeline.
- GitHub returns commits reachable from the chosen ref, including merged history. RepoAtlas shows every commit up to 24, then samples 24 evenly spaced positions through 1,000 commits or 12 for longer histories. Both endpoints are included. The slider follows GitHub’s commit order.
- History discovery uses up to 12 GitHub API requests. Trees load on demand and are cached in memory for the session. Each uncached tree can cost another request. Use **Token / Keys** to supply an optional read-only token if GitHub limits requests.

## Architecture

```
GitHub Commits + Trees APIs / Presets / Offline replay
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

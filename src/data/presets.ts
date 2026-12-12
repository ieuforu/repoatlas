import type { RawRepoFile, RepoDataset } from './types';

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

interface ZoneSpec {
  dir: string;
  exts: string[];
  subdirs: string[];
  stems: string[];
}

const SYNTHETIC_ZONES: ZoneSpec[] = [
  {
    dir: 'apps/studio/src',
    exts: ['tsx', 'ts', 'css'],
    subdirs: ['components', 'hooks', 'panels', 'routes', 'state', 'toolbar'],
    stems: ['CanvasShell', 'Inspector', 'Toolbar', 'Palette', 'ZoomHud', 'Minimap', 'SearchPanel', 'Theme'],
  },
  {
    dir: 'apps/docs/content',
    exts: ['md', 'mdx', 'tsx'],
    subdirs: ['guides', 'architecture', 'api', 'benchmarks', 'tutorials'],
    stems: ['overview', 'spatial-index', 'treemap', 'workers', 'rendering', 'shortcuts'],
  },
  {
    dir: 'packages/canvas-engine/src',
    exts: ['ts', 'ts', 'ts'],
    subdirs: ['spatial', 'camera', 'lod', 'hit-test', 'geometry', 'batcher'],
    stems: ['quadtree', 'aabb', 'viewport', 'projection', 'culler', 'scheduler', 'tileCache'],
  },
  {
    dir: 'packages/ui/src',
    exts: ['tsx', 'css', 'ts'],
    subdirs: ['primitives', 'dialog', 'inputs', 'tokens', 'icons'],
    stems: ['Button', 'Dialog', 'Pill', 'TokenBadge', 'CommandBar', 'Surface'],
  },
  {
    dir: 'services/gateway-go/internal',
    exts: ['go', 'go', 'sql'],
    subdirs: ['httpapi', 'hub', 'protocol', 'auth', 'ratelimit', 'metrics'],
    stems: ['server', 'router', 'handler', 'middleware', 'websocket', 'store', 'limiter'],
  },
  {
    dir: 'services/indexer-rs/src',
    exts: ['rs', 'rs', 'toml'],
    subdirs: ['parser', 'tree', 'walker', 'cache', 'proto'],
    stems: ['lib', 'scanner', 'tokenizer', 'walker', 'arena', 'hasher'],
  },
  {
    dir: 'native/macos-swift/Sources',
    exts: ['swift', 'swift', 'm'],
    subdirs: ['App', 'Core', 'MenuBar', 'Bridge', 'Window'],
    stems: ['StudioApp', 'SessionScanner', 'ProcessProbe', 'StatusOverlay', 'Hotkeys'],
  },
  {
    dir: 'scripts',
    exts: ['sh', 'ts', 'py'],
    subdirs: ['ci', 'bench', 'release', 'lint'],
    stems: ['build', 'verify', 'capture', 'package', 'embed', 'profile'],
  },
  {
    dir: 'tests',
    exts: ['ts', 'go', 'py'],
    subdirs: ['unit', 'integration', 'bench', 'fixtures'],
    stems: ['quadtree', 'layout', 'protocol', 'roundtrip', 'culling', 'snapshot'],
  },
];

function generateSyntheticFiles(targetCount: number, seed: number): RawRepoFile[] {
  const rng = makeRng(seed);
  const files: RawRepoFile[] = [
    { path: 'README.md', size: 8420 },
    { path: 'package.json', size: 2140 },
    { path: 'pnpm-workspace.yaml', size: 320 },
    { path: 'tsconfig.json', size: 780 },
    { path: 'Makefile', size: 1240 },
    { path: '.github/workflows/ci.yml', size: 1920 },
  ];

  const zoneCount = targetCount > 10000 ? 16 : SYNTHETIC_ZONES.length;
  for (let i = 0; files.length < targetCount; i++) {
    const zIdx = i % zoneCount;
    const baseZone = SYNTHETIC_ZONES[zIdx % SYNTHETIC_ZONES.length];
    const zonePrefix =
      zIdx < SYNTHETIC_ZONES.length ? baseZone.dir : `packages/module-${zIdx}/src`;
    const sub = baseZone.subdirs[Math.floor(rng() * baseZone.subdirs.length)];
    const sub2 = targetCount > 10000 ? `/layer-${Math.floor(rng() * 5)}` : '';
    const stem = baseZone.stems[Math.floor(rng() * baseZone.stems.length)];
    const ext = baseZone.exts[Math.floor(rng() * baseZone.exts.length)];
    const suffix = i >= zoneCount * 8 ? `_${Math.floor(i / zoneCount)}` : '';
    const size = Math.round(350 + Math.pow(rng(), 2.2) * 38000);

    files.push({
      path: `${zonePrefix}/${sub}${sub2}/${stem}${suffix}.${ext}`,
      size,
    });
  }

  return files;
}

function createLazySyntheticRepo(
  id: string,
  owner: string,
  repo: string,
  description: string,
  targetCount: number,
  seed: number,
): RepoDataset {
  let cachedFiles: RawRepoFile[] | null = null;
  return {
    id,
    owner,
    repo,
    branch: 'main',
    description,
    source: 'preset',
    get files(): RawRepoFile[] {
      if (!cachedFiles) {
        cachedFiles = generateSyntheticFiles(targetCount, seed);
      }
      return cachedFiles;
    },
  };
}

const SIMULATOR_RE_FILES: RawRepoFile[] = [
  { path: 'README.md', size: 9600 },
  { path: 'README.zh-CN.md', size: 8900 },
  { path: 'AGENTS.md', size: 4200 },
  { path: 'Package.swift', size: 680 },
  { path: 'Sources/simre/CoreSim.swift', size: 14200 },
  { path: 'Sources/simre/main.swift', size: 7800 },
  { path: 'apps/StatusBarLab/StatusBarLab/ContentView.swift', size: 9400 },
  { path: 'apps/StatusBarLab/StatusBarLab/Overrides.swift', size: 6200 },
  { path: 'apps/StatusBarLab/StatusBarLab/StatusBarBridge.h', size: 1800 },
  { path: 'apps/StatusBarLab/StatusBarLab/StatusBarBridge.m', size: 11200 },
  { path: 'apps/StatusBarLab/StatusBarLab/StatusBarLabApp.swift', size: 2400 },
  { path: 'apps/StatusBarLab/StatusBarLabUITests/StatusBarLabUITests.swift', size: 5100 },
  { path: 'notes/01-architecture.md', size: 6400 },
  { path: 'notes/02-status-bar.md', size: 7900 },
  { path: 'notes/03-battery-view.md', size: 9200 },
  { path: 'notes/04-legacy-battery.md', size: 11800 },
  { path: 'notes/05-ios27-battery.md', size: 10400 },
  { path: 'notes/06-legacy-geometry.md', size: 13600 },
  { path: 'notes/07-signal-geometry.md', size: 14200 },
  { path: 'notes/08-provider-selection.md', size: 15100 },
  { path: 'notes/09-sketch-status-bars.md', size: 12900 },
  { path: 'notes/10-statusbar-modes.md', size: 16800 },
  { path: 'notes/evidence/battery-geometry-ios17.4.asm', size: 24500 },
  { path: 'notes/evidence/battery-geometry-ios17.4.json', size: 18200 },
  { path: 'notes/evidence/providers-ios17.4.asm', size: 32000 },
  { path: 'notes/evidence/providers-ios17.4.json', size: 21000 },
  { path: 'notes/evidence/signals-ios17.4.asm', size: 28000 },
  { path: 'notes/evidence/signals-ios17.4.json', size: 17500 },
  { path: 'notes/evidence/sketch-status-bars.json', size: 14800 },
  { path: 'notes/evidence/statusbar-17-methods.asm', size: 29400 },
  { path: 'notes/evidence/statusbar-27-methods.asm', size: 34200 },
  { path: 'notes/evidence/statusbar-27-rules.json', size: 16400 },
  { path: 'notes/evidence/statusbar-modes.json', size: 22100 },
  { path: 'tools/battery/BatteryGeometry.h', size: 3200 },
  { path: 'tools/battery/batovr.m', size: 6800 },
  { path: 'tools/battery/batrender.m', size: 9100 },
  { path: 'tools/battery/compare.swift', size: 5400 },
  { path: 'tools/battery/geometry-figure.swift', size: 8700 },
  { path: 'tools/battery/sbbattery.m', size: 7300 },
  { path: 'tools/battery/build.sh', size: 1100 },
  { path: 'tools/signals/SignalGeometry.h', size: 4200 },
  { path: 'tools/signals/sbsignals.m', size: 8400 },
  { path: 'tools/signals/signalrender.m', size: 9600 },
  { path: 'tools/signals/figures.swift', size: 10200 },
  { path: 'tools/signals/verify.swift', size: 6100 },
  { path: 'tools/providers/ProviderRules.h', size: 5800 },
  { path: 'tools/providers/ProviderRules27.h', size: 6900 },
  { path: 'tools/providers/providerprobe.m', size: 8900 },
  { path: 'tools/providers/sbproviders.m', size: 11400 },
  { path: 'tools/providers/verify.py', size: 7400 },
  { path: 'tools/sketch/extract.py', size: 9800 },
  { path: 'tools/sketch/compare.py', size: 6500 },
  { path: 'tools/statusbar/Cellular27.h', size: 4900 },
  { path: 'tools/statusbar/WifiIcon27.h', size: 5300 },
  { path: 'tools/statusbar/observer.m', size: 7600 },
  { path: 'tools/statusbar/runtimeprobe.m', size: 12100 },
  { path: 'tools/statusbar/figures.swift', size: 11800 },
  { path: 'tools/lldb/annotate.py', size: 4800 },
  { path: 'tools/sbtrace/sbtrace.m', size: 5600 },
  { path: 'tools/simprobe/probe.m', size: 4400 },
];

const DESKCLUB_FILES: RawRepoFile[] = [
  { path: 'README.md', size: 2800 },
  { path: 'Makefile', size: 480 },
  { path: 'package.json', size: 280 },
  { path: 'pnpm-workspace.yaml', size: 80 },
  { path: 'scripts/dev.mjs', size: 1100 },
  { path: 'scripts/embed.mjs', size: 940 },
  { path: 'server/go.mod', size: 160 },
  { path: 'server/cmd/deskclub/main.go', size: 7200 },
  { path: 'server/internal/assets/assets.go', size: 190 },
  { path: 'server/internal/protocol/model.go', size: 4800 },
  { path: 'server/internal/watcher/paths.go', size: 3400 },
  { path: 'server/internal/watcher/activity.go', size: 3100 },
  { path: 'server/internal/watcher/parser.go', size: 12400 },
  { path: 'server/internal/watcher/watcher.go', size: 1300 },
  { path: 'server/internal/watcher/parser_test.go', size: 5100 },
  { path: 'server/internal/demo/simulator.go', size: 6900 },
  { path: 'server/internal/hub/hub.go', size: 6400 },
  { path: 'server/internal/hub/hub_test.go', size: 2100 },
  { path: 'server/internal/httpapi/server.go', size: 5400 },
  { path: 'server/internal/httpapi/server_test.go', size: 2900 },
  { path: 'web/index.html', size: 780 },
  { path: 'web/package.json', size: 520 },
  { path: 'web/src/main.tsx', size: 240 },
  { path: 'web/src/App.tsx', size: 9800 },
  { path: 'web/src/styles.css', size: 6800 },
  { path: 'web/src/protocol/types.ts', size: 940 },
  { path: 'web/src/protocol/useRoom.ts', size: 2400 },
  { path: 'web/src/studio/palette.ts', size: 2900 },
  { path: 'web/src/studio/layout.ts', size: 1800 },
  { path: 'web/src/studio/layout.test.ts', size: 960 },
  { path: 'web/src/studio/particles.ts', size: 1200 },
  { path: 'web/src/studio/sprites.ts', size: 9400 },
  { path: 'web/src/studio/renderer.ts', size: 14800 },
];

export const PRESET_DATASETS: RepoDataset[] = [
  createLazySyntheticRepo(
    'preset:monorepo-5k',
    'atlas',
    'monorepo-5k',
    '5,000-file full-stack monorepo preset demonstrating Squarified Treemap districts & QuadTree culling',
    5000,
    1337,
  ),
  createLazySyntheticRepo(
    'preset:megarepo-25k',
    'atlas',
    'megarepo-25k',
    '25,000-file stress benchmark showcasing ~99% viewport culling and sub-millisecond spatial queries',
    25000,
    9001,
  ),
  {
    id: 'preset:simulator-re',
    owner: 'ieuforu',
    repo: 'simulator-re',
    branch: 'main',
    description: 'Reverse engineering the iOS Simulator: CoreSimulator, SpringBoard status bar, and StatusBarLab',
    source: 'preset',
    files: SIMULATOR_RE_FILES,
  },
  {
    id: 'preset:deskclub',
    owner: 'ieuforu',
    repo: 'deskclub',
    branch: 'main',
    description: 'Cozy lo-fi pixel studio for Claude Code & Codex agents',
    source: 'preset',
    files: DESKCLUB_FILES,
  },
];

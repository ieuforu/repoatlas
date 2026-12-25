import { useCallback, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  buildShareableRepoUrl,
  encodePathSegments,
  fetchGitHubRepo,
  fetchRawFilePreview,
  parseRepoInput,
  parseRepoQueryParam,
} from './data/github';
import { formatBytes } from './data/languages';
import { replay } from './data/replay';
import { TimeTravel, TimeTravelButton } from './TimeTravel';
import { useTimeTravel } from './useTimeTravel';
import { PRESET_DATASETS } from './data/presets';
import type { FileRect, PerfStats, RepoDataset } from './data/types';
import { AtlasRenderer } from './engine/renderer';
import { getDieLanguageColor } from './engine/themes';
import { type AtlasLayout, buildAtlasLayout } from './engine/treemap';

const DEFAULT_PERF: PerfStats = {
  fps: 60,
  frameMs: 0,
  queryMs: 0,
  drawnFiles: 0,
  totalFiles: 0,
  culledPct: 0,
  zoom: 0.25,
  quadNodesVisited: 0,
};

const DEFAULT_TITLE = 'RepoAtlas — 120fps Infinite Canvas GitHub Repository Explorer';

export type AtlasShortcutAction = 'blur' | 'search' | 'xray' | 'fit' | 'zen' | 'save';

export function resolveAtlasShortcut(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'isComposing' | 'defaultPrevented'>,
  target: { tagName?: string; isContentEditable?: boolean } | null,
  dialogOpen: boolean,
): AtlasShortcutAction | null {
  if (dialogOpen || e.defaultPrevented || e.isComposing) return null;
  const tag = target?.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
    return e.key === 'Escape' ? 'blur' : null;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return null;

  const lower = e.key.toLowerCase();
  if (e.key === '/') return 'search';
  if (lower === 'q') return 'xray';
  if (e.key === '0') return 'fit';
  if (lower === 'h') return 'zen';
  if (lower === 's') return 'save';
  return null;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<AtlasRenderer | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef('');
  const initialRepoTarget = useMemo(() => parseRepoQueryParam(window.location.search), []);
  const pendingInitialRepoRef = useRef<boolean>(initialRepoTarget !== null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);

  const initialReplayIndex = useMemo(() => {
    const ref = new URLSearchParams(window.location.search).get('replay');
    return initialRepoTarget ? -1 : replay.findIndex(({ revision }) => revision.sha.slice(0, 7) === ref);
  }, [initialRepoTarget]);

  const [baseRepo, setBaseRepo] = useState<RepoDataset | null>(() =>
    initialRepoTarget ? null : PRESET_DATASETS[0],
  );
  const [repoInput, setRepoInput] = useState(() => {
    if (!initialRepoTarget) return initialReplayIndex >= 0 ? 'ieuforu/repoatlas' : 'facebook/react';
    return initialRepoTarget.branch
      ? `${initialRepoTarget.owner}/${initialRepoTarget.repo}/tree/${initialRepoTarget.branch}`
      : `${initialRepoTarget.owner}/${initialRepoTarget.repo}`;
  });
  const [token, setToken] = useState('');
  const travel = useTimeTravel(baseRepo, token, initialReplayIndex);
  const frame = travel.frame;
  const dataset = frame?.dataset ?? baseRepo;
  const isReplay = travel.demo && !!frame;
  const [loadingRepo, setLoadingRepo] = useState<boolean>(initialRepoTarget !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [copyMessage, setCopyMessage] = useState('');

  const [xray, setXray] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const activeSearchQuery = searchQuery.trim() ? deferredSearchQuery : '';
  const [languageFilter, setLanguageFilter] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<FileRect | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const pauseForInspection = useEffectEvent(travel.pause);
  const [perf, setPerf] = useState<PerfStats>(DEFAULT_PERF);

  const layout: AtlasLayout | null = useMemo(
    () => (dataset ? buildAtlasLayout(dataset, 4800, 3000) : null),
    [dataset],
  );

  const matchingFiles = useMemo(() => {
    if (!layout) return [];
    const q = activeSearchQuery.trim().toLowerCase();
    if (!q && !languageFilter) return layout.files;
    return layout.files.filter((f) => {
      if (languageFilter && f.language !== languageFilter) return false;
      if (q && !f.lowerPath.includes(q)) return false;
      return true;
    });
  }, [layout, activeSearchQuery, languageFilter]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new AtlasRenderer(canvas, {
      onSelectFile: (file) => {
        if (file) pauseForInspection();
        previewAbortRef.current?.abort();
        previewAbortRef.current = null;
        setSelectedFile(file);
        setPreviewLoading(false);
        setPreviewText(null);
        setPreviewError(null);
      },
      onPerfUpdate: (stats) => setPerf(stats),
    });
    rendererRef.current = renderer;
    renderer.start();

    const onResize = () => renderer.resize();
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      renderer.handleWheel(e.clientX, e.clientY, e.deltaY, e.deltaX, e.ctrlKey);
    };

    window.addEventListener('resize', onResize);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('wheel', onWheel);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  // Swap the hit-test tree before the new commit metadata is painted.
  useLayoutEffect(() => {
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    setSelectedFile(null);
    setPreviewLoading(false);
    setPreviewText(null);
    setPreviewError(null);
    rendererRef.current?.setLayout(layout, frame);
  }, [layout, frame]);

  useEffect(() => {
    setLanguageFilter(null);
    setSearchQuery('');
  }, [baseRepo, isReplay]);

  useEffect(() => {
    rendererRef.current?.setXRay(xray);
  }, [xray]);

  useEffect(() => {
    rendererRef.current?.setFilters(activeSearchQuery, languageFilter);
  }, [activeSearchQuery, languageFilter]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 840px)');
    const update = () => rendererRef.current?.setMinimapVisible(!zenMode && !(travel.open && narrow.matches));
    update();
    narrow.addEventListener('change', update);
    return () => narrow.removeEventListener('change', update);
  }, [zenMode, travel.open]);

  // Light-dismiss fallback for browsers lacking <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  useEffect(() => {
    if (!initialRepoTarget) return;

    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoadingRepo(true);
    setLoadError(null);

    void fetchGitHubRepo(
      initialRepoTarget.owner,
      initialRepoTarget.repo,
      initialRepoTarget.branch,
      undefined,
      controller.signal,
    )
      .then((loaded) => {
        if (controller.signal.aborted) return;
        pendingInitialRepoRef.current = false;
        setBaseRepo(loaded);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        pendingInitialRepoRef.current = false;
        setLoadError(err instanceof Error ? err.message : 'Failed to load repository.');
        setBaseRepo((prev) => prev ?? PRESET_DATASETS[0]);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingRepo(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [initialRepoTarget]);

  useEffect(() => {
    if (!dataset) return;
    if (pendingInitialRepoRef.current && dataset.source !== 'github') return;
    document.title =
      dataset.source === 'github' ? `${dataset.owner}/${dataset.repo} — RepoAtlas` : DEFAULT_TITLE;
    const nextUrl = buildShareableRepoUrl(window.location.href, dataset, isReplay);
    if (nextUrl !== window.location.href) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [dataset, isReplay]);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSavePng = useCallback(async () => {
    const renderer = rendererRef.current;
    if (!renderer || !dataset || !layout || exportingPng) return;
    setExportingPng(true);
    try {
      const revision = frame ? `@${dataset.branch.slice(0, 7)}` : '';
      const slug = `${dataset.owner}/${dataset.repo}${revision}`;
      const blob = await renderer.exportDieShotPng({
        repoSlug: slug,
        fileCount: layout.files.length,
        languages: layout.languages,
        footer: 'atlas.selena.ink',
      });
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const safeName = `${dataset.owner}-${dataset.repo}`.replace(/[^A-Za-z0-9_.-]+/g, '-');
      const link = document.createElement('a');
      link.href = url;
      link.download = `repoatlas-${safeName}${revision}.png`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setExportingPng(false);
    }
  }, [dataset, exportingPng, layout, frame]);

  const handleCopyLink = useCallback(async () => {
    const shareUrl = dataset ? buildShareableRepoUrl(window.location.href, dataset, isReplay) : window.location.href;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    let ok = false;
    try {
      await navigator.clipboard.writeText(shareUrl);
      ok = true;
    } catch {
      ok = false;
    }

    let nextMsg = ok ? 'Copied' : 'Copy failed';
    if (nextMsg === lastCopyAnnouncementRef.current) {
      nextMsg += '\u00A0';
    }
    lastCopyAnnouncementRef.current = nextMsg;

    setCopyState(ok ? 'copied' : 'failed');
    setCopyMessage('');
    requestAnimationFrame(() => setCopyMessage(nextMsg));

    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      setCopyMessage('');
      copyTimerRef.current = null;
    }, 2000);
  }, [dataset, isReplay]);

  // Keyboard shortcuts: Q (QuadTree X-Ray), 0 (Fit All), H (Record View), S (Save PNG), / (Focus Search)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const action = resolveAtlasShortcut(e, target, Boolean(dialogRef.current?.open));
      if (!action) return;

      if (action === 'blur') {
        target?.blur();
      } else if (action === 'search') {
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
        }
      } else if (action === 'xray') {
        setXray((v) => !v);
      } else if (action === 'fit') {
        rendererRef.current?.fitAll();
      } else if (action === 'zen') {
        setZenMode((v) => !v);
      } else if (action === 'save') {
        e.preventDefault();
        void handleSavePng();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSavePng]);

  const handleLoadGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseRepoInput(repoInput);
    if (!parsed) {
      setLoadError('Enter "owner/repo" or a GitHub URL (e.g. facebook/react).');
      return;
    }

    travel.close();
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    pendingInitialRepoRef.current = false;

    setLoadingRepo(true);
    setLoadError(null);
    try {
      const loaded = await fetchGitHubRepo(parsed.owner, parsed.repo, parsed.branch, token, controller.signal);
      if (controller.signal.aborted) return;
      setBaseRepo(loaded);
    } catch (err) {
      if (controller.signal.aborted) return;
      setLoadError(err instanceof Error ? err.message : 'Failed to load repository.');
      setBaseRepo((prev) => prev ?? PRESET_DATASETS[0]);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingRepo(false);
      }
    }
  };

  const handlePreviewSource = async () => {
    if (!selectedFile || !dataset || dataset.source !== 'github') return;
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const text = await fetchRawFilePreview(
        dataset.owner,
        dataset.repo,
        dataset.branch,
        selectedFile.path,
        token,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPreviewText(text);
    } catch (err) {
      if (controller.signal.aborted) return;
      setPreviewError(err instanceof Error ? err.message : 'Failed to fetch preview.');
    } finally {
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setPreviewLoading(false);
      }
    }
  };

  const presetLabels: Record<string, string> = {
    'preset:monorepo-5k': '5k Monorepo',
    'preset:megarepo-25k': '25k Stress',
    'preset:simulator-re': 'simulator-re',
    'preset:deskclub': 'deskclub',
  };

  const hasFilter = activeSearchQuery.trim().length > 0 || languageFilter !== null;
  const badgeLabel = dataset
    ? `${dataset.owner}/${dataset.repo}`
    : loadingRepo && initialRepoTarget
      ? `${initialRepoTarget.owner}/${initialRepoTarget.repo}`
      : 'loading';

  return (
    <main className="atlas-shell">
      <canvas
        ref={canvasRef}
        className="atlas-canvas"
        aria-label="RepoAtlas interactive repository treemap canvas"
        onPointerDown={(e) => rendererRef.current?.handlePointerDown(e)}
        onPointerMove={(e) => rendererRef.current?.handlePointerMove(e)}
        onPointerUp={(e) => rendererRef.current?.handlePointerUp(e)}
        onPointerCancel={(e) => rendererRef.current?.handlePointerCancel(e.pointerId)}
        onLostPointerCapture={(e) => rendererRef.current?.handlePointerCancel(e.pointerId)}
        onDoubleClick={(e) => rendererRef.current?.handleDoubleClick(e.clientX, e.clientY)}
      />

      {!zenMode ? (
        <>
          <div className="hud-top-stack">
            <header className="topbar">
              <div className="topbar-left">
                <div className="brand-pill">
                  <span className="brand-dot" aria-hidden="true" />
                  <span>RepoAtlas</span>
                  <span className="repo-badge">{badgeLabel}</span>
                </div>

                <form className="repo-form" onSubmit={(e) => void handleLoadGitHub(e)}>
                  <input
                    type="text"
                    className="repo-input"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                    placeholder="owner/repo or GitHub URL"
                    aria-label="GitHub repository owner and name"
                  />
                  <button type="submit" className="btn-accent" disabled={loadingRepo}>
                    {loadingRepo ? 'Mapping…' : 'Map'}
                  </button>
                </form>

                <div className="preset-group" role="group" aria-label="Built-in repository presets">
                  {PRESET_DATASETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`btn-chip ${dataset?.id === preset.id ? 'is-active' : ''}`}
                      onClick={() => {
                        travel.close();
                        loadAbortRef.current?.abort();
                        pendingInitialRepoRef.current = false;
                        setLoadingRepo(false);
                        setLoadError(null);
                        setBaseRepo(preset);
                      }}
                    >
                      {presetLabels[preset.id] ?? preset.repo}
                    </button>
                  ))}
                </div>
              </div>

              <div className="topbar-right">
                <button
                  type="button"
                  className={`btn-chip ${xray ? 'is-xray' : ''}`}
                  aria-pressed={xray}
                  onClick={() => setXray((v) => !v)}
                  title="Toggle QuadTree spatial subdivision overlay (Q)"
                >
                  QuadTree X-Ray
                </button>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => rendererRef.current?.fitAll()}
                  title="Reset camera to fit whole repository (0)"
                >
                  Fit (0)
                </button>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => void handleSavePng()}
                  disabled={exportingPng || !layout || !dataset}
                  title="Export high-res PNG die shot (S)"
                >
                  {exportingPng ? 'Saving…' : 'Save PNG'}
                </button>
                <span className="copy-wrap">
                  <button
                    type="button"
                    className="btn-chip copy-btn"
                    data-copied={copyState === 'copied' ? '' : undefined}
                    data-failed={copyState === 'failed' ? '' : undefined}
                    onClick={() => void handleCopyLink()}
                    title="Copy shareable link to current repository"
                  >
                    Copy Link
                  </button>
                  <span
                    className={`copy-tip ${copyState !== 'idle' ? 'is-visible' : ''} ${copyState === 'failed' ? 'is-failed' : ''}`}
                    role="status"
                  >
                    {copyMessage}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => setZenMode(true)}
                  title="Hide UI overlays for clean recording (H)"
                >
                  Record View
                </button>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => dialogRef.current?.showModal()}
                >
                  Token / Keys
                </button>
                <a
                  className="btn-chip link-btn"
                  href="https://github.com/ieuforu/repoatlas"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub ↗
                </a>
              </div>
            </header>

            <section className="filter-bar" aria-label="Search and language filters">
              <TimeTravelButton travel={travel} disabled={loadingRepo || !baseRepo} />
              <div className="search-wrap">
                <input
                  ref={searchInputRef}
                  type="search"
                  className="search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter files by path… (/)"
                  aria-label="Filter files by path"
                />
                {hasFilter && (
                  <button
                    type="button"
                    className="btn-mini"
                    onClick={() => rendererRef.current?.flyToMatches(matchingFiles)}
                    disabled={matchingFiles.length === 0}
                  >
                    Fly ({matchingFiles.length})
                  </button>
                )}
              </div>

              <div className="lang-strip">
                {languageFilter && !layout?.languages.slice(0, 6).some((lang) => lang.language === languageFilter) && (
                  <button className="lang-chip is-active" onClick={() => setLanguageFilter(null)}>
                    {languageFilter} ×
                  </button>
                )}
                {(layout?.languages ?? []).slice(0, 6).map((lang) => {
                  const active = languageFilter === lang.language;
                  return (
                    <button
                      key={lang.language}
                      type="button"
                      className={`lang-chip ${active ? 'is-active' : ''}`}
                      onClick={() => setLanguageFilter(active ? null : lang.language)}
                    >
                      <span
                        className="lang-swatch"
                        style={{ backgroundColor: getDieLanguageColor(lang.language) }}
                        aria-hidden="true"
                      />
                      <span>{lang.language}</span>
                      <span className="lang-count">{lang.count.toLocaleString()}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {loadError && (
              <div className="error-toast" role="alert">
                <span>{loadError}</span>
                <button type="button" className="btn-close-sm" onClick={() => setLoadError(null)} aria-label="Dismiss error">
                  ×
                </button>
              </div>
            )}

            {dataset?.files.length === 0 && (
              <div className="warn-pill">This revision has no files.</div>
            )}

            {dataset?.truncated && (
              <div className="warn-pill">
                GitHub returned a partial tree. File counts and sizes are incomplete.
              </div>
            )}
          </div>

          {travel.open ? (
            <TimeTravel travel={travel} />
          ) : (
            <aside className="perf-hud" aria-label="Spatial index and rendering performance">
              <div className="perf-cell">
                <span className="perf-label">FPS</span>
                <span className="perf-value">{perf.fps}</span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">FRAME</span>
                <span className="perf-value">{perf.frameMs.toFixed(1)} ms</span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">QT QUERY</span>
                <span className="perf-value">{perf.queryMs.toFixed(2)} ms</span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">VISIBLE</span>
                <span className="perf-value">
                  {perf.drawnFiles.toLocaleString()} / {perf.totalFiles.toLocaleString()}
                </span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">CULLED</span>
                <span className="perf-value perf-cyan">{perf.culledPct.toFixed(1)}%</span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">ZOOM</span>
                <span className="perf-value">{perf.zoom.toFixed(2)}×</span>
              </div>
              <div className="perf-cell">
                <span className="perf-label">LAYOUT</span>
                <span className="perf-value">{(layout?.buildMs ?? 0).toFixed(0)} ms</span>
              </div>
            </aside>
          )}

          {selectedFile && (
            <aside className="inspector-card" aria-label="Selected file details">
              <div className="inspector-head">
                <div className="inspector-title">
                  <span
                    className="lang-swatch"
                    style={{ backgroundColor: getDieLanguageColor(selectedFile.language) }}
                    aria-hidden="true"
                  />
                  <strong>{selectedFile.name}</strong>
                </div>
                <button
                  type="button"
                  className="btn-close-sm"
                  aria-label="Close file details"
                  onClick={() => {
                    previewAbortRef.current?.abort();
                    previewAbortRef.current = null;
                    setSelectedFile(null);
                    setPreviewLoading(false);
                    setPreviewText(null);
                    setPreviewError(null);
                    rendererRef.current?.setSelectedFileId(null);
                  }}
                >
                  ×
                </button>
              </div>

              <div className="inspector-path">{selectedFile.path}</div>

              <div className="inspector-meta">
                <span className="meta-tag">{selectedFile.language}</span>
                <span className="meta-tag">{formatBytes(selectedFile.size)}</span>
                <span className="meta-tag">{selectedFile.dirPath}</span>
              </div>

              <div className="inspector-actions">
                <button
                  type="button"
                  className="btn-mini"
                  onClick={() => rendererRef.current?.flyToRect(selectedFile)}
                >
                  Zoom to File
                </button>

                {dataset?.source === 'github' && (
                  <>
                    <a
                      className="btn-mini link-btn"
                      href={`https://github.com/${encodeURIComponent(dataset.owner)}/${encodeURIComponent(dataset.repo)}/blob/${encodePathSegments(dataset.branch)}/${encodePathSegments(selectedFile.path)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open on GitHub ↗
                    </a>
                    <button
                      type="button"
                      className="btn-mini"
                      onClick={() => void handlePreviewSource()}
                      disabled={previewLoading}
                    >
                      {previewLoading ? 'Loading…' : 'Preview Source'}
                    </button>
                  </>
                )}
              </div>

              {previewError && <p className="preview-error">{previewError}</p>}
              {previewText !== null && <pre className="preview-code">{previewText}</pre>}
            </aside>
          )}
        </>
      ) : (
        <button
          type="button"
          className="zen-restore"
          onClick={() => setZenMode(false)}
          title="Restore overlays (H)"
        >
          Show HUD (H)
        </button>
      )}

      <dialog
        ref={dialogRef}
        id="atlas-settings-dialog"
        aria-labelledby="settings-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-card">
          <div className="dialog-head">
            <h1 id="settings-dialog-title">GitHub Token &amp; Keyboard Shortcuts</h1>
            <form method="dialog">
              <button type="submit" className="btn-close-sm" aria-label="Close dialog" autoFocus>
                ×
              </button>
            </form>
          </div>

          <label className="field-label" htmlFor="gh-token-input">
            Optional GitHub Personal Access Token (in-memory only, raises rate limit from 60 to 5,000 req/hr)
          </label>
          <input
            id="gh-token-input"
            type="password"
            className="token-input"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_... (never saved to disk)"
            autoComplete="off"
          />

          <div className="shortcut-grid">
            <div><kbd>Drag</kbd> Pan atlas (or drag minimap)</div>
            <div><kbd>Scroll / Pinch</kbd> Zoom to cursor</div>
            <div><kbd>Double-click</kbd> Fly into directory</div>
            <div><kbd>Q</kbd> Toggle QuadTree X-Ray</div>
            <div><kbd>0</kbd> Fit whole repository</div>
            <div><kbd>/</kbd> Search file paths</div>
            <div><kbd>H</kbd> Record View (hide HUD)</div>
            <div><kbd>S</kbd> Save high-res PNG die shot</div>
          </div>

          <form method="dialog" className="dialog-footer">
            <button type="submit" className="btn-accent">
              Done
            </button>
          </form>
        </div>
      </dialog>
    </main>
  );
}

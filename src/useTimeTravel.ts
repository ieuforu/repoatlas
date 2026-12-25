import { useEffect, useEffectEvent, useState } from 'react';
import { fetchGitHistory, fetchGitSnapshot, type GitRevision } from './data/github';
import { replay } from './data/replay';
import { compareTrees, SnapshotCache, type TreeChanges } from './data/snapshots';
import type { RepoDataset } from './data/types';

interface Timeline {
  revisions: GitRevision[];
  total: number;
  cache: SnapshotCache;
}

interface Frame {
  index: number;
  dataset: RepoDataset;
  changes?: TreeChanges;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not load Git history.';
}

export function useTimeTravel(repo: RepoDataset | null, token: string, initialReplayIndex: number) {
  const [open, setOpen] = useState(initialReplayIndex >= 0);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [cursor, setCursor] = useState(Math.max(0, initialReplayIndex));
  const [frame, setFrame] = useState<Frame | null>(() =>
    initialReplayIndex >= 0 ? { index: initialReplayIndex, dataset: replay[initialReplayIndex].dataset } : null,
  );
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const demo = repo?.source === 'preset';
  // Editing a token should not restart a request for every keypress.
  const getToken = useEffectEvent(() => token);

  function close() {
    setOpen(false);
    setPlaying(false);
    setTimeline(null);
    setFrame(null);
    setCursor(0);
    setError(null);
  }

  useEffect(() => {
    if (!open || !repo || timeline) return;
    const controller = new AbortController();
    const cache = new SnapshotCache();
    if (demo) {
      replay.forEach(({ dataset }) => cache.remember(dataset));
      setTimeline({ revisions: replay.map(({ revision }) => revision), total: replay.length, cache });
    } else {
      cache.remember(repo);
      void fetchGitHistory(repo, getToken(), controller.signal).then((history) => {
        if (controller.signal.aborted) return;
        setCursor(history.revisions.length - 1);
        setTimeline({ ...history, cache });
      }).catch((err: unknown) => {
        if (!controller.signal.aborted) setError(message(err));
      });
    }
    return () => controller.abort();
  }, [repo, open, demo, timeline, attempt]);

  // The cursor follows the scrubber immediately. Keep the previous map and
  // its source links intact until the selected tree actually arrives.
  useEffect(() => {
    if (!timeline || !repo || cursor === frame?.index) return;
    const revision = timeline.revisions[cursor];
    const show = (dataset: RepoDataset) => {
      const changes = frame ? compareTrees(frame.dataset, dataset) : undefined;
      setFrame({ index: cursor, dataset, changes });
    };
    const cached = timeline.cache.lookup(revision);
    if (cached) {
      show(cached);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchGitSnapshot(repo, revision, getToken(), controller.signal).then((dataset) => {
        if (controller.signal.aborted) return;
        timeline.cache.remember(dataset);
        show(dataset);
      }).catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setPlaying(false);
        setError(message(err));
      });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [timeline, repo, cursor, frame, attempt]);

  const last = (timeline?.revisions.length ?? 1) - 1;

  function pause() {
    setPlaying(false);
    // A pending autoplay fetch must not advance the map after a pause.
    if (playing && frame) setCursor(frame.index);
  }

  const pauseOnHide = useEffectEvent(pause);
  useEffect(() => {
    if (!playing) return;
    const pauseWhenHidden = () => {
      if (document.hidden) pauseOnHide();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
  }, [playing]);

  useEffect(() => {
    if (!playing || frame?.index !== cursor) return;
    if (cursor === last) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setCursor(cursor + 1), 1600);
    return () => window.clearTimeout(timer);
  }, [playing, frame, cursor, last]);

  function seek(index: number) {
    setPlaying(false);
    setError(null);
    setCursor(index);
  }

  return {
    open, demo, timeline, cursor, frame, playing, error, last, seek, close,
    toggle: () => open ? close() : setOpen(true),
    togglePlay() {
      if (playing) return pause();
      if (cursor === last) setCursor(0);
      setPlaying(true);
    },
    pause,
    retry() {
      setError(null);
      setAttempt((n) => n + 1);
    },
  };
}

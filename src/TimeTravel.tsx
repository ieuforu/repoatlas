import { useMemo } from 'react';
import { formatBytes } from './data/languages';
import type { useTimeTravel } from './useTimeTravel';

type Travel = ReturnType<typeof useTimeTravel>;

const paths = {
  history: 'M3 11a9 9 0 1 1 2.7 7.4M3 5v6h6M12 7v5l3 2',
  play: 'M7 4l12 8-12 8z',
  pause: 'M8 5v14M16 5v14',
  prev: 'M6 5v14M18 5L8 12l10 7z',
  next: 'M18 5v14M6 5l10 7-10 7z',
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"
      fill={name === 'history' ? 'none' : 'currentColor'} stroke="currentColor"
      strokeWidth={name === 'pause' ? 4 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

export function TimeTravelButton({ travel, disabled }: { travel: Travel; disabled: boolean }) {
  return (
    <button type="button" className="btn-chip time-toggle" aria-pressed={travel.open}
      onClick={travel.toggle} disabled={disabled}
      title={travel.demo ? 'Replay the first 12 commits of RepoAtlas offline' : 'Explore this Git branch over time'}>
      <Icon name="history" /> Git Time Travel{travel.demo && ' · Demo'}
    </button>
  );
}

export function TimeTravel({ travel }: { travel: Travel }) {
  const { demo, timeline, frame, cursor, last, playing, seek, error } = travel;
  const selected = timeline?.revisions[cursor];
  const current = frame && timeline?.revisions[frame.index];
  const bytes = useMemo(() => frame?.dataset.files.reduce((sum, file) => sum + file.size, 0) ?? 0, [frame]);
  const pending = cursor !== frame?.index;
  const changes = frame?.changes;
  const sampled = timeline && timeline.total > timeline.revisions.length;
  const playLabel = playing ? 'Pause history' : cursor === last ? 'Replay from first commit' : 'Play history';

  return (
    <section className="time-panel" aria-label="Git time travel">
      <div className="time-meta">
        <strong>{demo ? 'RepoAtlas replay' : 'Git time travel'}</strong>
        {timeline && (
          <span>{sampled
            ? `${timeline.revisions.length} snapshots of ${timeline.total.toLocaleString()} commits`
            : `${timeline.total} commit${timeline.total === 1 ? '' : 's'}`}</span>
        )}
        {frame && (
          <span className="time-files">
            {frame.dataset.files.length.toLocaleString()} files · {formatBytes(bytes)}
          </span>
        )}
        <button type="button" className="btn-close-sm" onClick={travel.close}
          title="Return to original map" aria-label="Close time travel">×</button>
      </div>

      {error && (
        <div className="time-error" role="alert">
          {error} <button className="btn-mini" onClick={travel.retry}>Retry</button>
        </div>
      )}
      {pending && !error && (
        <div className="time-loading" role="status">
          {selected ? `Loading ${selected.sha.slice(0, 7)} · ${selected.message}` : 'Reading commit history…'}
        </div>
      )}

      {frame && current && (
        <>
          <div className="time-summary">
            <time dateTime={current.date} title={current.date}>{current.date.slice(0, 10)}</time>
            <a href={`https://github.com/${frame.dataset.owner}/${frame.dataset.repo}/commit/${current.sha}`}
              target="_blank" rel="noreferrer" title="View commit on GitHub">
              {current.sha.slice(0, 7)} ↗
            </a>
            <span className="time-subject" title={current.message}>{current.message || 'Untitled commit'}</span>
          </div>
          <div className="time-details">
            <span className="time-author" title={current.author}>{current.author}</span>
            {changes && (
              <span className="time-changes" title="File paths and sizes compared with the last displayed map">
                vs {changes.from}
                <span className="time-added">+{changes.added.size} added</span>
                <span className="time-resized">{changes.resized.size} resized</span>
                <span className="time-removed">−{changes.removed} removed</span>
              </span>
            )}
          </div>
        </>
      )}

      {selected && last > 0 && (
        <div className="time-transport">
          <button className="time-step" disabled={!cursor} onClick={() => seek(cursor - 1)}
            aria-label="Previous snapshot" title="Previous snapshot"><Icon name="prev" /></button>
          <button className="time-play" onClick={travel.togglePlay} disabled={!playing && (pending || !!error)}
            aria-label={playLabel} title={playLabel}><Icon name={playing ? 'pause' : 'play'} /></button>
          <button className="time-step" disabled={cursor === last} onClick={() => seek(cursor + 1)}
            aria-label="Next snapshot" title="Next snapshot"><Icon name="next" /></button>

          <div className="time-track">
            <div className="time-rail" aria-hidden="true">
              <div className="time-progress" style={{ width: `${100 * cursor / last}%` }} />
              {timeline.revisions.map((revision, i) => (
                <i key={revision.sha} className={i <= cursor ? 'past' : undefined} />
              ))}
            </div>
            <input type="range" min={0} max={last} value={cursor} step={1}
              aria-label="Commit timeline"
              aria-valuetext={`${cursor + 1} of ${last + 1}, ${selected.date.slice(0, 10)}, ${selected.message}`}
              onPointerDown={travel.pause} onChange={(e) => seek(e.currentTarget.valueAsNumber)} />
          </div>
          <span className="time-index">{cursor + 1} / {last + 1}</span>
          <button className="btn-mini time-latest" disabled={cursor === last}
            onClick={() => seek(last)}>{demo ? 'Last' : 'Latest'}</button>
        </div>
      )}
    </section>
  );
}

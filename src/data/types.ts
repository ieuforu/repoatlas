export interface RawRepoFile {
  path: string;
  size: number;
}

export interface RepoDataset {
  id: string;
  owner: string;
  repo: string;
  branch: string;
  treeSha?: string;
  defaultBranch?: string;
  description?: string;
  source: 'preset' | 'github';
  truncated?: boolean;
  files: RawRepoFile[];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FileRect extends Rect {
  id: number;
  path: string;
  lowerPath: string;
  name: string;
  dirPath: string;
  size: number;
  language: string;
  color: string;
  depth: number;
  _lastQueryId?: number;
}

export interface DirRect extends Rect {
  path: string;
  name: string;
  depth: number;
  blockIndex?: number;
  dominantLanguage: string;
  headerH: number;
  fileCount: number;
  totalBytes: number;
  accentColor: string;
}

export interface LanguageStat {
  language: string;
  color: string;
  count: number;
  bytes: number;
}

export interface PerfStats {
  fps: number;
  frameMs: number;
  queryMs: number;
  drawnFiles: number;
  totalFiles: number;
  culledPct: number;
  zoom: number;
  quadNodesVisited: number;
}

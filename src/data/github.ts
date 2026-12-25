import type { RawRepoFile, RepoDataset } from './types';

export interface ParsedRepoTarget {
  owner: string;
  repo: string;
  branch?: string;
}

function hasDotSegment(value: string): boolean {
  return value.split('/').some((seg) => seg === '.' || seg === '..');
}

export function encodePathSegments(value: string): string {
  return value
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function parseRepoInput(raw: string): ParsedRepoTarget | null {
  const cleaned = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!cleaned) return null;

  let pathPart = cleaned;
  let isUrl = false;
  const urlCandidate =
    cleaned.startsWith('http://') || cleaned.startsWith('https://')
      ? cleaned
      : /^(?:www\.)?github\.com(?:\/|$)/i.test(cleaned)
        ? `https://${cleaned}`
        : null;

  if (urlCandidate !== null) {
    try {
      const url = new URL(urlCandidate);
      const host = url.hostname.toLowerCase();
      if (host !== 'github.com' && host !== 'www.github.com') return null;
      pathPart = url.pathname.replace(/^\/+/, '');
      isUrl = true;
    } catch {
      return null;
    }
  }

  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    !/^[A-Za-z0-9_.-]+$/.test(owner) ||
    !/^[A-Za-z0-9_.-]+$/.test(repo)
  ) {
    return null;
  }

  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3]) {
    const rawBranchSegments = segments.slice(3);
    const decodedBranchSegments = isUrl
      ? rawBranchSegments.map((seg) => {
          try {
            return decodeURIComponent(seg);
          } catch {
            return seg;
          }
        })
      : rawBranchSegments;
    const candidateBranch = decodedBranchSegments.join('/');
    if (!candidateBranch || hasDotSegment(candidateBranch)) {
      return null;
    }
    branch = candidateBranch;
  }

  return { owner, repo, branch };
}

export function parseRepoQueryParam(search: string): ParsedRepoTarget | null {
  const params = new URLSearchParams(search);
  const raw = params.get('repo');
  if (!raw) return null;
  return parseRepoInput(raw);
}

export function buildShareableRepoUrl(
  currentHref: string,
  target: Pick<RepoDataset, 'source' | 'owner' | 'repo'> & {
    branch?: string;
    defaultBranch?: string;
  },
  replay = false,
): string {
  const url = new URL(currentHref);
  url.searchParams.delete('replay');
  if (replay && target.branch) {
    url.searchParams.delete('repo');
    url.searchParams.set('replay', target.branch.slice(0, 7));
  } else if (target.source === 'github') {
    const preserveBranch =
      Boolean(target.branch) &&
      (target.defaultBranch === undefined || target.branch !== target.defaultBranch);
    const repoSpec = preserveBranch
      ? `${target.owner}/${target.repo}/tree/${target.branch}`
      : `${target.owner}/${target.repo}`;
    url.searchParams.set('repo', repoSpec);
  } else {
    url.searchParams.delete('repo');
  }
  return url.toString();
}

interface GitHubRepoResponse {
  default_branch: string;
  description: string | null;
}

interface GitHubTreeItem {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  size?: number;
}

interface GitHubTreeResponse {
  sha?: string;
  truncated?: boolean;
  tree: GitHubTreeItem[];
}

function buildHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  const trimmed = token?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

function repoApi(owner: string, repo: string): string {
  if (!owner || !repo || hasDotSegment(owner) || hasDotSegment(repo)) {
    throw new Error('Invalid repository owner or name.');
  }
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

export async function fetchGitHubRepo(
  owner: string,
  repo: string,
  branchOverride?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<RepoDataset> {
  const headers = buildHeaders(token);
  const metaRes = await fetch(repoApi(owner, repo), { headers, signal });

  if (metaRes.status === 404) {
    throw new Error(`Repository "${owner}/${repo}" was not found (or is private).`);
  }
  if (metaRes.status === 403 || metaRes.status === 429) {
    throw new Error(
      'GitHub API rate limit reached. Add an optional read-only token in "Token / Keys" or explore the offline presets.',
    );
  }
  if (!metaRes.ok) {
    throw new Error(`GitHub API error (${metaRes.status}) while loading ${owner}/${repo}.`);
  }

  const meta = (await metaRes.json()) as GitHubRepoResponse;
  const defaultBranch = meta.default_branch || 'main';
  const branch = branchOverride || defaultBranch;
  if (!branch || hasDotSegment(branch)) {
    throw new Error(`Invalid branch name "${branch}".`);
  }

  return {
    id: `gh:${owner}/${repo}@${branch}`,
    owner,
    repo,
    branch,
    defaultBranch,
    description: meta.description ?? undefined,
    source: 'github',
    ...(await fetchGitTree(owner, repo, branch, headers, signal)),
  };
}

async function fetchGitTree(
  owner: string,
  repo: string,
  ref: string,
  headers: HeadersInit,
  signal?: AbortSignal,
) {
  const treeRes = await fetch(
    `${repoApi(owner, repo)}/git/trees/${encodePathSegments(ref)}?recursive=1`,
    { headers, signal },
  );

  if (treeRes.status === 403 || treeRes.status === 429) {
    throw new Error(
      'GitHub API rate limit reached while fetching the file tree. Add a token in "Token / Keys" or use presets.',
    );
  }
  if (!treeRes.ok) {
    throw new Error(`Could not fetch tree for ${owner}/${repo}@${ref} (${treeRes.status}).`);
  }

  const treeData = (await treeRes.json()) as GitHubTreeResponse;
  const files: RawRepoFile[] = [];
  for (const item of treeData.tree) {
    if (item.type !== 'blob' || !item.path || hasDotSegment(item.path)) continue;
    files.push({
      path: item.path,
      size: typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0 ? item.size : 0,
    });
  }

  return { treeSha: treeData.sha, truncated: Boolean(treeData.truncated), files };
}

export interface GitRevision {
  sha: string;
  treeSha: string;
  date: string;
  message: string;
  author: string;
}

interface GitHubCommit {
  sha: string;
  commit: {
    tree: { sha: string };
    message: string;
    author: { name: string; date: string } | null;
    committer: { name: string; date: string } | null;
  };
}

function toRevision({ sha, commit }: GitHubCommit): GitRevision {
  return {
    sha,
    treeSha: commit.tree.sha,
    date: commit.committer?.date || commit.author?.date || '',
    message: commit.message.split(/\r?\n/, 1)[0],
    author: commit.author?.name || commit.committer?.name || 'Unknown',
  };
}

export async function fetchGitHistory(
  repo: RepoDataset,
  token?: string,
  signal?: AbortSignal,
): Promise<{ revisions: GitRevision[]; total: number }> {
  if (repo.source !== 'github' || !repo.branch || hasDotSegment(repo.branch)) {
    throw new Error('Choose a GitHub repository and branch to load commit history.');
  }
  const endpoint = `${repoApi(repo.owner, repo.repo)}/commits`;
  const headers = buildHeaders(token);
  async function loadPage(sha: string, page: number, pageSize: number) {
    signal?.throwIfAborted();
    const params = new URLSearchParams({ sha, per_page: String(pageSize), page: String(page) });
    const res = await fetch(`${endpoint}?${params}`, { headers, signal });
    if (res.status === 403 || res.status === 429) {
      throw new Error('GitHub API rate limit reached. Add a read-only token in "Token / Keys" or try later.');
    }
    if (!res.ok) throw new Error(`Could not load GitHub commit history (${res.status}).`);
    const commits = (await res.json()) as GitHubCommit[];
    return { commits, link: res.headers.get('Link') };
  }

  // At one commit per page the last page number is the exact commit count.
  // Pin all following requests to that same HEAD in case the branch advances.
  const first = await loadPage(repo.branch, 1, 1);
  const head = first.commits[0];
  if (!head) throw new Error('No commits found on this branch.');
  const last = first.link?.match(/<([^>]+)>;\s*rel="last"/i);
  const total = last ? Number(new URL(last[1]).searchParams.get('page')) : 1;
  if (!Number.isSafeInteger(total) || total < 1 || (!last && first.link)) {
    throw new Error('Could not determine the length of the GitHub commit history.');
  }
  const revisions = [toRevision(head)];
  // Fetch each needed page only once. For large histories, jump straight to
  // individual commits so we never download thousands of unused records.
  const pageSize = total <= 1000 ? 100 : 1;
  const count = Math.min(total, pageSize === 1 ? 12 : 24);
  const offsets = new Map<number, number[]>();
  for (let i = 1; i < count; i++) {
    const index = Math.round((i * (total - 1)) / (count - 1));
    const page = Math.floor(index / pageSize) + 1;
    const positions = offsets.get(page) ?? [];
    positions.push(index % pageSize);
    offsets.set(page, positions);
  }

  const pages = Array.from(offsets);
  for (let i = 0; i < pages.length; i += 3) {
    const batch = await Promise.all(pages.slice(i, i + 3).map(async ([page, positions]) => {
      const { commits } = await loadPage(head.sha, page, pageSize);
      return positions.map((position) => {
        if (!commits[position]) throw new Error('GitHub returned incomplete commit history. Try again.');
        return toRevision(commits[position]);
      });
    }));
    revisions.push(...batch.flat());
  }
  return { revisions: revisions.reverse(), total };
}

export async function fetchGitSnapshot(
  repo: RepoDataset,
  revision: GitRevision,
  token?: string,
  signal?: AbortSignal,
): Promise<RepoDataset> {
  signal?.throwIfAborted();
  const { sha, treeSha } = revision;
  if (repo.source !== 'github' || !sha || !treeSha || hasDotSegment(sha) || hasDotSegment(treeSha)) {
    throw new Error('Invalid GitHub revision.');
  }
  // The Trees API may report the resolved commit SHA when queried by branch.
  const tree = repo.treeSha === treeSha || repo.treeSha === sha
    ? { files: repo.files, truncated: repo.truncated }
    : await fetchGitTree(repo.owner, repo.repo, treeSha, buildHeaders(token), signal);
  return {
    ...repo,
    ...tree,
    id: `gh:${repo.owner}/${repo.repo}@${sha}`,
    branch: sha,
    treeSha,
  };
}

export const PREVIEW_BYTE_LIMIT = 32 * 1024;
const PREVIEW_TRUNCATION_SUFFIX = '\n\n… (truncated at 32 KB)';

function makeAbortError(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

export async function fetchRawFilePreview(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  token?: string,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw makeAbortError(signal);
  }
  if (!owner || !repo || hasDotSegment(owner) || hasDotSegment(repo) || !filePath || hasDotSegment(filePath)) {
    throw new Error('Invalid repository or file path.');
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.raw+json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const encodedPath = encodePathSegments(filePath);
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
    { headers, signal },
  );

  if (!res.ok) {
    throw new Error(`Preview unavailable (${res.status}).`);
  }

  if (!res.body) {
    const text = await res.text();
    if (signal?.aborted) {
      throw makeAbortError(signal);
    }
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength > PREVIEW_BYTE_LIMIT) {
      const sliced = new TextDecoder('utf-8').decode(bytes.subarray(0, PREVIEW_BYTE_LIMIT)).replace(/\uFFFD$/, '');
      return `${sliced}${PREVIEW_TRUNCATION_SUFFIX}`;
    }
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  const chunks: string[] = [];
  let receivedBytes = 0;
  let truncated = false;

  const onAbort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) {
        throw makeAbortError(signal);
      }
      const { done, value } = await reader.read();
      if (signal?.aborted) {
        throw makeAbortError(signal);
      }
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (receivedBytes + value.byteLength > PREVIEW_BYTE_LIMIT) {
        const remaining = PREVIEW_BYTE_LIMIT - receivedBytes;
        if (remaining > 0) {
          chunks.push(decoder.decode(value.subarray(0, remaining), { stream: true }));
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }

      receivedBytes += value.byteLength;
      chunks.push(decoder.decode(value, { stream: true }));
    }

    if (!truncated) {
      chunks.push(decoder.decode());
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  const text = chunks.join('');
  return truncated ? `${text}${PREVIEW_TRUNCATION_SUFFIX}` : text;
}

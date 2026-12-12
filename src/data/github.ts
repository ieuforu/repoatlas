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
): string {
  const url = new URL(currentHref);
  if (target.source === 'github') {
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

export async function fetchGitHubRepo(
  owner: string,
  repo: string,
  branchOverride?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<RepoDataset> {
  if (!owner || !repo || hasDotSegment(owner) || hasDotSegment(repo)) {
    throw new Error('Invalid repository owner or name.');
  }
  const headers = buildHeaders(token);

  const metaRes = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers,
    signal,
  });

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

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodePathSegments(branch)}?recursive=1`,
    { headers, signal },
  );

  if (treeRes.status === 403 || treeRes.status === 429) {
    throw new Error(
      'GitHub API rate limit reached while fetching the file tree. Add a token in "Token / Keys" or use presets.',
    );
  }
  if (!treeRes.ok) {
    throw new Error(`Could not fetch tree for ${owner}/${repo}@${branch} (${treeRes.status}).`);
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

  return {
    id: `gh:${owner}/${repo}@${branch}`,
    owner,
    repo,
    branch,
    defaultBranch,
    description: meta.description ?? undefined,
    source: 'github',
    truncated: Boolean(treeData.truncated),
    files,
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

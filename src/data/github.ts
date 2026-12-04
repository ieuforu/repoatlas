import type { RawRepoFile, RepoDataset } from './types';

export interface ParsedRepoTarget {
  owner: string;
  repo: string;
  branch?: string;
}

export function parseRepoInput(raw: string): ParsedRepoTarget | null {
  const cleaned = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!cleaned) return null;

  let pathPart = cleaned;
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    try {
      const url = new URL(cleaned);
      if (url.hostname.toLowerCase() !== 'github.com') return null;
      pathPart = url.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  }

  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }

  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3]) {
    branch = segments.slice(3).join('/');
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
  target: Pick<RepoDataset, 'source' | 'owner' | 'repo'>,
): string {
  const url = new URL(currentHref);
  if (target.source === 'github') {
    url.searchParams.set('repo', `${target.owner}/${target.repo}`);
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
  const branch = branchOverride || meta.default_branch || 'main';

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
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
    if (item.type !== 'blob') continue;
    files.push({
      path: item.path,
      size: typeof item.size === 'number' && item.size > 0 ? item.size : 256,
    });
  }

  return {
    id: `gh:${owner}/${repo}@${branch}`,
    owner,
    repo,
    branch,
    description: meta.description ?? undefined,
    source: 'github',
    truncated: Boolean(treeData.truncated),
    files,
  };
}

export async function fetchRawFilePreview(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  token?: string,
): Promise<string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.raw+json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
    { headers },
  );

  if (!res.ok) {
    throw new Error(`Preview unavailable (${res.status}).`);
  }

  const text = await res.text();
  if (text.length > 32000) {
    return `${text.slice(0, 32000)}\n\n… (truncated at 32 KB)`;
  }
  return text;
}

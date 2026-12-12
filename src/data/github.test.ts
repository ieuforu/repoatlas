import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildShareableRepoUrl,
  encodePathSegments,
  fetchGitHubRepo,
  fetchRawFilePreview,
  parseRepoInput,
  parseRepoQueryParam,
  PREVIEW_BYTE_LIMIT,
} from './github';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseRepoInput & URL helpers', () => {
  it('parses owner/repo and full GitHub URLs', () => {
    expect(parseRepoInput('facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
      branch: undefined,
    });
    expect(parseRepoInput('https://github.com/ieuforu/deskclub/tree/main')).toEqual({
      owner: 'ieuforu',
      repo: 'deskclub',
      branch: 'main',
    });
    expect(parseRepoInput('https://github.com/ieuforu/deskclub/tree/release/v1.0%23rc')).toEqual({
      owner: 'ieuforu',
      repo: 'deskclub',
      branch: 'release/v1.0#rc',
    });
    expect(parseRepoInput('not-a-repo')).toBeNull();
  });

  it('extracts valid ?repo= query parameters', () => {
    expect(parseRepoQueryParam('?repo=ieuforu/repoatlas')).toEqual({
      owner: 'ieuforu',
      repo: 'repoatlas',
      branch: undefined,
    });
    expect(parseRepoQueryParam('?foo=bar')).toBeNull();
    expect(parseRepoQueryParam('?repo=invalid')).toBeNull();
  });

  it('builds and clears shareable repo URLs cleanly, preserving non-default branches', () => {
    expect(
      buildShareableRepoUrl('https://atlas.selena.ink/', {
        source: 'github',
        owner: 'facebook',
        repo: 'react',
      }),
    ).toBe('https://atlas.selena.ink/?repo=facebook%2Freact');

    expect(
      buildShareableRepoUrl('https://atlas.selena.ink/', {
        source: 'github',
        owner: 'facebook',
        repo: 'react',
        branch: 'main',
        defaultBranch: 'main',
      }),
    ).toBe('https://atlas.selena.ink/?repo=facebook%2Freact');

    const nonDefaultUrl = buildShareableRepoUrl('https://atlas.selena.ink/', {
      source: 'github',
      owner: 'facebook',
      repo: 'react',
      branch: 'release/19.0',
      defaultBranch: 'main',
    });
    expect(nonDefaultUrl).toBe('https://atlas.selena.ink/?repo=facebook%2Freact%2Ftree%2Frelease%2F19.0');
    expect(parseRepoQueryParam(new URL(nonDefaultUrl).search)).toEqual({
      owner: 'facebook',
      repo: 'react',
      branch: 'release/19.0',
    });

    expect(
      buildShareableRepoUrl('https://atlas.selena.ink/?repo=facebook%2Freact', {
        source: 'preset',
        owner: 'atlas',
        repo: 'monorepo-5k',
      }),
    ).toBe('https://atlas.selena.ink/');
  });

  it('encodes path and branch segments without escaping slash separators', () => {
    expect(encodePathSegments('feat/c# ui/file?.tsx')).toBe('feat/c%23%20ui/file%3F.tsx');
  });

  it('parses schemeless and www.github.com URLs and rejects dot-segment path traversal', () => {
    expect(parseRepoInput('github.com/facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
      branch: undefined,
    });
    expect(parseRepoInput('www.github.com/ieuforu/deskclub/tree/release/v1.0%23rc')).toEqual({
      owner: 'ieuforu',
      repo: 'deskclub',
      branch: 'release/v1.0#rc',
    });
    expect(parseRepoInput('https://www.github.com/facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
      branch: undefined,
    });
    expect(parseRepoInput('github.com/only-owner')).toBeNull();

    // Dot-segment path traversal attempts must be rejected (including %2F..%2F.. inside URLs and ?repo= params)
    expect(parseRepoInput('../rate_limit')).toBeNull();
    expect(parseRepoInput('acme/..')).toBeNull();
    expect(parseRepoInput('./demo')).toBeNull();
    expect(parseRepoInput('acme/demo/tree/../../rate_limit')).toBeNull();
    expect(parseRepoInput('https://github.com/acme/demo/tree/feat%2F..%2F..%2Frate_limit')).toBeNull();
    expect(parseRepoQueryParam('?repo=acme%2Fdemo%2Ftree%2F..%2F..%2Frate_limit')).toBeNull();
  });
});

describe('fetchGitHubRepo & fetchRawFilePreview', () => {
  it('encodes multi-segment branches per segment and records defaultBranch', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/git/trees/')) {
        return new Response(
          JSON.stringify({
            truncated: false,
            tree: [
              { path: 'src/index.ts', type: 'blob', size: 512 },
              { path: 'src/__init__.py', type: 'blob', size: 0 },
              { path: '../escaped.ts', type: 'blob', size: 128 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ default_branch: 'main', description: 'demo' }), {
        status: 200,
      });
    });

    const dataset = await fetchGitHubRepo('acme', 'demo', 'feat/c#1');
    expect(dataset.branch).toBe('feat/c#1');
    expect(dataset.defaultBranch).toBe('main');
    expect(requestedUrls[1]).toBe(
      'https://api.github.com/repos/acme/demo/git/trees/feat/c%231?recursive=1',
    );
    expect(dataset.files).toEqual([
      { path: 'src/index.ts', size: 512 },
      { path: 'src/__init__.py', size: 0 },
    ]);
  });

  it('rejects dot-segment traversal in fetchGitHubRepo and fetchRawFilePreview', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(fetchGitHubRepo('..', 'rate_limit')).rejects.toThrow(/Invalid repository/);
    await expect(fetchRawFilePreview('acme', 'demo', 'main', '../secret.txt')).rejects.toThrow(
      /Invalid repository or file path/,
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ default_branch: '../../rate_limit', description: null }), {
        status: 200,
      }),
    );
    await expect(fetchGitHubRepo('acme', 'demo')).rejects.toThrow(/Invalid branch name/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('streams raw file previews up to 32 KB and cancels remaining multi-MB stream chunks', async () => {
    const encoder = new TextEncoder();
    const chunkSize = 16 * 1024;
    let pulledChunks = 0;
    let streamCancelled = false;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulledChunks += 1;
        if (pulledChunks > 64) {
          controller.close();
          return;
        }
        const fillChar = String.fromCharCode(64 + ((pulledChunks - 1) % 26) + 1);
        controller.enqueue(encoder.encode(fillChar.repeat(chunkSize)));
      },
      cancel() {
        streamCancelled = true;
      },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream, { status: 200 }));

    const preview = await fetchRawFilePreview('acme', 'demo', 'main', 'large/bundle.js');
    expect(streamCancelled).toBe(true);
    expect(pulledChunks).toBeLessThanOrEqual(4);
    expect(preview.endsWith('\n\n… (truncated at 32 KB)')).toBe(true);
    const bodyBeforeNotice = preview.slice(0, preview.indexOf('\n\n… (truncated at 32 KB)'));
    expect(bodyBeforeNotice.length).toBe(PREVIEW_BYTE_LIMIT);
  });

  it('aborts an in-flight streamed preview cleanly when AbortController aborts', async () => {
    const encoder = new TextEncoder();
    const abortController = new AbortController();
    let streamCancelled = false;
    let sentFirst = false;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sentFirst) {
          sentFirst = true;
          controller.enqueue(encoder.encode('first chunk\n'));
          return;
        }
        // Stay pending until aborted/cancelled
        return new Promise<void>(() => {});
      },
      cancel() {
        streamCancelled = true;
      },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream, { status: 200 }));

    const promise = fetchRawFilePreview(
      'acme',
      'demo',
      'main',
      'src/slow.ts',
      undefined,
      abortController.signal,
    );

    queueMicrotask(() => abortController.abort());

    await expect(promise).rejects.toThrow();
    expect(streamCancelled).toBe(true);
  });
});

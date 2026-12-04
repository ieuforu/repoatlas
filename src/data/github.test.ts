import { describe, expect, it } from 'vitest';
import { buildShareableRepoUrl, parseRepoInput, parseRepoQueryParam } from './github';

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

  it('builds and clears shareable repo URLs cleanly', () => {
    expect(
      buildShareableRepoUrl('https://atlas.selena.ink/', {
        source: 'github',
        owner: 'facebook',
        repo: 'react',
      }),
    ).toBe('https://atlas.selena.ink/?repo=facebook%2Freact');

    expect(
      buildShareableRepoUrl('https://atlas.selena.ink/?repo=facebook%2Freact', {
        source: 'preset',
        owner: 'atlas',
        repo: 'monorepo-5k',
      }),
    ).toBe('https://atlas.selena.ink/');
  });
});

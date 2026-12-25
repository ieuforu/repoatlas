import type { GitRevision } from './github';
import type { RepoDataset } from './types';
import commits from './replay.json';

// RepoAtlas's first 12 commits, from git log --reverse f94b2bf.
// Each patch records changes in git ls-tree -rl blob sizes, with null for deletions.
const sizes = new Map<string, number>();

export const replay: Array<{ revision: GitRevision; dataset: RepoDataset }> = commits.map(
  ({ changes, ...revision }) => {
    for (const [path, size] of Object.entries(changes)) {
      if (size === null) sizes.delete(path);
      else sizes.set(path, size);
    }

    return {
      revision,
      dataset: {
        id: `gh:ieuforu/repoatlas@${revision.sha}`,
        source: 'github',
        owner: 'ieuforu',
        repo: 'repoatlas',
        branch: revision.sha,
        defaultBranch: 'main',
        treeSha: revision.treeSha,
        files: [...sizes.keys()].sort().map((path) => ({ path, size: sizes.get(path)! })),
      },
    };
  },
);

import type { GitRevision } from './github';
import type { RepoDataset } from './types';

// Bound retained files as well as the number of sampled commits. A single
// recursive GitHub response can contain up to 100,000 entries.
export class SnapshotCache {
  private readonly trees = new Map<string, RepoDataset>();
  private files = 0;

  constructor(private readonly maxFiles = 150_000) {}

  remember(dataset: RepoDataset) {
    const key = dataset.treeSha;
    if (!key || this.trees.has(key) || dataset.files.length > this.maxFiles) return;
    while (this.files + dataset.files.length > this.maxFiles) {
      const oldest = this.trees.values().next().value!;
      this.trees.delete(oldest.treeSha!);
      this.files -= oldest.files.length;
    }
    this.trees.set(key, dataset);
    this.files += dataset.files.length;
  }

  lookup(revision: GitRevision): RepoDataset | undefined {
    const tree = this.trees.get(revision.treeSha);
    if (!tree) return;
    // Separate commits can have an identical tree. Always pin source links
    // to the selected commit, even when reusing an earlier file list.
    return {
      ...tree,
      id: `gh:${tree.owner}/${tree.repo}@${revision.sha}`,
      branch: revision.sha,
    };
  }
}

export interface TreeChanges {
  from: string;
  added: Set<string>;
  resized: Set<string>;
  removed: number;
}

export function compareTrees(before: RepoDataset, after: RepoDataset): TreeChanges | undefined {
  if (before.truncated || after.truncated) return;
  const sizes = new Map(before.files.map((file) => [file.path, file.size]));
  const added = new Set<string>();
  const resized = new Set<string>();
  for (const { path, size } of after.files) {
    const oldSize = sizes.get(path);
    if (oldSize === undefined) added.add(path);
    else if (oldSize !== size) resized.add(path);
  }
  return {
    from: before.branch.slice(0, 7),
    added,
    resized,
    removed: before.files.length + added.size - after.files.length,
  };
}

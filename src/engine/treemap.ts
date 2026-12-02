import { detectLanguage } from '../data/languages';
import type { DirRect, FileRect, LanguageStat, RawRepoFile, Rect, RepoDataset } from '../data/types';
import { QuadTree } from './quadtree';

export interface AtlasLayout {
  bounds: Rect;
  files: FileRect[];
  dirs: DirRect[];
  languages: LanguageStat[];
  quadTree: QuadTree<FileRect>;
  buildMs: number;
}

interface TreeNode {
  name: string;
  path: string;
  isFile: boolean;
  weight: number;
  rawSize: number;
  fileCount: number;
  language: string;
  color: string;
  children: Map<string, TreeNode>;
  sortedChildren?: TreeNode[];
}

function makeDirNode(name: string, path: string): TreeNode {
  return {
    name,
    path,
    isFile: false,
    weight: 0,
    rawSize: 0,
    fileCount: 0,
    language: '',
    color: '#64748b',
    children: new Map(),
  };
}

function buildHierarchy(files: RawRepoFile[]): TreeNode {
  const root = makeDirNode('', '');

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    let current = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      let next = current.children.get(seg);
      if (!next) {
        const subPath = current.path ? `${current.path}/${seg}` : seg;
        next = makeDirNode(seg, subPath);
        current.children.set(seg, next);
      }
      current = next;
    }

    const fileName = parts[parts.length - 1];
    const meta = detectLanguage(file.path);
    const weight = Math.pow(Math.max(file.size, 180), 0.52);
    const fileNode: TreeNode = {
      name: fileName,
      path: file.path,
      isFile: true,
      weight,
      rawSize: file.size,
      fileCount: 1,
      language: meta.language,
      color: meta.color,
      children: new Map(),
    };
    current.children.set(`__file:${fileName}:${current.children.size}`, fileNode);
  }

  collapseAndAccumulate(root);
  return root;
}

function collapseAndAccumulate(node: TreeNode): void {
  if (node.isFile) return;

  // Collapse single-directory chains so empty intermediate folders (e.g. `src/main/java`) stay readable.
  while (node.path !== '' && node.children.size === 1) {
    const only = node.children.values().next().value as TreeNode;
    if (only.isFile) break;
    node.name = `${node.name}/${only.name}`;
    node.path = only.path;
    node.children = only.children;
  }

  let totalWeight = 0;
  let totalBytes = 0;
  let fileCount = 0;
  const langBytes = new Map<string, { color: string; weight: number }>();

  const list = Array.from(node.children.values());
  for (const child of list) {
    collapseAndAccumulate(child);
    totalWeight += child.weight;
    totalBytes += child.rawSize;
    fileCount += child.fileCount;

    const prev = langBytes.get(child.color);
    if (prev) {
      prev.weight += child.weight;
    } else {
      langBytes.set(child.color, { color: child.color, weight: child.weight });
    }
  }

  list.sort((a, b) => b.weight - a.weight);
  node.sortedChildren = list;
  node.weight = totalWeight;
  node.rawSize = totalBytes;
  node.fileCount = fileCount;

  // Dominant language color accents the district header.
  let bestWeight = -1;
  for (const entry of langBytes.values()) {
    if (entry.weight > bestWeight) {
      bestWeight = entry.weight;
      node.color = entry.color;
    }
  }
}

function worstAspectRatio(row: number[], side: number, totalArea: number, sumWeight: number): number {
  if (row.length === 0 || side <= 0 || sumWeight <= 0) return Infinity;
  let rowSum = 0;
  let maxW = 0;
  let minW = Infinity;
  for (let i = 0; i < row.length; i++) {
    const w = row[i];
    rowSum += w;
    if (w > maxW) maxW = w;
    if (w < minW) minW = w;
  }
  const scale = totalArea / sumWeight;
  const s2 = side * side;
  const rSumArea = rowSum * scale;
  const rMaxArea = maxW * scale;
  const rMinArea = minW * scale;
  if (rMinArea <= 0 || rSumArea <= 0) return Infinity;
  return Math.max((s2 * rMaxArea) / (rSumArea * rSumArea), (rSumArea * rSumArea) / (s2 * rMinArea));
}

interface AssignedBox {
  node: TreeNode;
  rect: Rect;
}

function squarify(nodes: TreeNode[], container: Rect): AssignedBox[] {
  const valid = nodes.filter((n) => n.weight > 0);
  if (valid.length === 0 || container.w <= 0 || container.h <= 0) return [];

  const totalWeight = valid.reduce((acc, n) => acc + n.weight, 0);
  const totalArea = container.w * container.h;
  const out: AssignedBox[] = [];

  let rx = container.x;
  let ry = container.y;
  let rw = container.w;
  let rh = container.h;
  let remainingWeight = totalWeight;

  let idx = 0;
  while (idx < valid.length) {
    const rowNodes: TreeNode[] = [valid[idx]];
    const rowWeights: number[] = [valid[idx].weight];
    idx += 1;

    const side = Math.min(rw, rh);
    let currentArea = rw * rh;

    while (idx < valid.length) {
      const nextWeight = valid[idx].weight;
      const curWorst = worstAspectRatio(rowWeights, side, currentArea, remainingWeight);
      rowWeights.push(nextWeight);
      const nextWorst = worstAspectRatio(rowWeights, side, currentArea, remainingWeight);
      if (nextWorst <= curWorst) {
        rowNodes.push(valid[idx]);
        idx += 1;
      } else {
        rowWeights.pop();
        break;
      }
    }

    const rowWeightSum = rowWeights.reduce((a, b) => a + b, 0);
    const rowFraction = remainingWeight > 0 ? rowWeightSum / remainingWeight : 1;
    remainingWeight -= rowWeightSum;

    if (rw >= rh) {
      // Slice vertical strip on the left
      const stripW = rw * rowFraction;
      let cy = ry;
      for (let i = 0; i < rowNodes.length; i++) {
        const itemH = rowWeightSum > 0 ? rh * (rowWeights[i] / rowWeightSum) : rh;
        out.push({
          node: rowNodes[i],
          rect: { x: rx, y: cy, w: stripW, h: itemH },
        });
        cy += itemH;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      // Slice horizontal strip on the top
      const stripH = rh * rowFraction;
      let cx = rx;
      for (let i = 0; i < rowNodes.length; i++) {
        const itemW = rowWeightSum > 0 ? rw * (rowWeights[i] / rowWeightSum) : rw;
        out.push({
          node: rowNodes[i],
          rect: { x: cx, y: ry, w: itemW, h: stripH },
        });
        cx += itemW;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
    void totalArea;
  }

  return out;
}

export function buildAtlasLayout(dataset: RepoDataset, worldWidth = 4800, worldHeight = 3000): AtlasLayout {
  const t0 = performance.now();
  const bounds: Rect = { x: 0, y: 0, w: worldWidth, h: worldHeight };
  const root = buildHierarchy(dataset.files);

  const files: FileRect[] = [];
  const dirs: DirRect[] = [];
  const langMap = new Map<string, LanguageStat>();
  const quadTree = new QuadTree<FileRect>(bounds, 24, 9);

  let nextId = 1;

  const layoutChildren = (node: TreeNode, rect: Rect, depth: number) => {
    const children = node.sortedChildren ?? [];
    if (children.length === 0 || rect.w <= 0.5 || rect.h <= 0.5) return;

    const assigned = squarify(children, rect);
    for (const { node: child, rect: box } of assigned) {
      if (box.w <= 0.25 || box.h <= 0.25) continue;

      if (child.isFile) {
        const pad = Math.min(1.5, box.w * 0.08, box.h * 0.08);
        const fileRect: FileRect = {
          id: nextId++,
          x: box.x + pad,
          y: box.y + pad,
          w: Math.max(0.4, box.w - pad * 2),
          h: Math.max(0.4, box.h - pad * 2),
          path: child.path,
          name: child.name,
          dirPath: node.path || '/',
          size: child.rawSize,
          language: child.language,
          color: child.color,
          depth,
        };
        files.push(fileRect);
        quadTree.insert(fileRect);

        const existingLang = langMap.get(child.language);
        if (existingLang) {
          existingLang.count += 1;
          existingLang.bytes += child.rawSize;
        } else {
          langMap.set(child.language, {
            language: child.language,
            color: child.color,
            count: 1,
            bytes: child.rawSize,
          });
        }
      } else {
        // Architectural neighborhood padding + header band when box is roomy enough
        const pad = depth <= 2 ? Math.min(10, box.w * 0.04, box.h * 0.04) : Math.min(4, box.w * 0.03, box.h * 0.03);
        const headerH =
          depth <= 3 && box.h > 48 && box.w > 64
            ? Math.min(depth === 1 ? 52 : 34, box.h * 0.16)
            : 0;

        dirs.push({
          x: box.x + pad * 0.5,
          y: box.y + pad * 0.5,
          w: Math.max(0.5, box.w - pad),
          h: Math.max(0.5, box.h - pad),
          path: child.path,
          name: child.name,
          depth,
          headerH,
          fileCount: child.fileCount,
          totalBytes: child.rawSize,
          accentColor: child.color,
        });

        const inner: Rect = {
          x: box.x + pad,
          y: box.y + pad + headerH,
          w: Math.max(0.5, box.w - pad * 2),
          h: Math.max(0.5, box.h - pad * 2 - headerH),
        };
        layoutChildren(child, inner, depth + 1);
      }
    }
  };

  layoutChildren(root, { x: 24, y: 24, w: worldWidth - 48, h: worldHeight - 48 }, 1);

  const languages = Array.from(langMap.values()).sort((a, b) => b.count - a.count);
  const buildMs = performance.now() - t0;

  return {
    bounds,
    files,
    dirs,
    languages,
    quadTree,
    buildMs,
  };
}

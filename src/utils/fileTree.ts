export interface GroupedFileTreeNode<T extends { path: string; name: string }> {
  key: string;
  path: string;
  name: string;
  isDir: boolean;
  fileCount: number;
  file?: T;
  children: GroupedFileTreeNode<T>[];
}

const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: "base" });

/**
 * Groups flat file entries into a directory tree with IntelliJ-style compacted
 * single-child middle directories (e.g. `crates/vela-core/src`).
 * Directories are sorted before files, both alphabetically (case-insensitive).
 */
export function buildGroupedFileTree<T extends { path: string; name: string }>(
  files: T[],
): GroupedFileTreeNode<T>[] {
  if (files.length === 0) return [];

  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    files: T[];
  }

  const root: MutableDir = { name: "", path: "", dirs: new Map(), files: [] };

  for (const f of files) {
    const segs = f.path.replace(/\\/g, "/").split("/").filter(Boolean);
    if (segs.length <= 1) {
      root.files.push(f);
      continue;
    }
    let cur = root;
    let prefix = "";
    for (let i = 0; i < segs.length - 1; i++) {
      const seg = segs[i];
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let next = cur.dirs.get(seg);
      if (!next) {
        next = { name: seg, path: prefix, dirs: new Map(), files: [] };
        cur.dirs.set(seg, next);
      }
      cur = next;
    }
    cur.files.push(f);
  }

  const compareName = (a: { name: string }, b: { name: string }) =>
    NAME_COLLATOR.compare(a.name, b.name);

  const finalizeDir = (dir: MutableDir): GroupedFileTreeNode<T> => {
    let cur = dir;
    let label = cur.name;
    while (cur.files.length === 0 && cur.dirs.size === 1) {
      const onlyChild = Array.from(cur.dirs.values())[0];
      label = `${label}/${onlyChild.name}`;
      cur = onlyChild;
    }

    const dirChildren = Array.from(cur.dirs.values())
      .map(finalizeDir)
      .sort(compareName);

    const fileChildren: GroupedFileTreeNode<T>[] = [...cur.files]
      .sort(compareName)
      .map((file) => ({
        key: `file:${file.path}`,
        path: file.path.replace(/\\/g, "/"),
        name: file.name,
        isDir: false,
        fileCount: 1,
        file,
        children: [],
      }));

    const children = [...dirChildren, ...fileChildren];
    let fileCount = fileChildren.length;
    for (const child of dirChildren) {
      fileCount += child.fileCount;
    }

    return {
      key: `dir:${cur.path}`,
      path: cur.path,
      name: label,
      isDir: true,
      fileCount,
      children,
    };
  };

  const topDirs = Array.from(root.dirs.values())
    .map(finalizeDir)
    .sort(compareName);

  const topFiles: GroupedFileTreeNode<T>[] = [...root.files]
    .sort(compareName)
    .map((file) => ({
      key: `file:${file.path}`,
      path: file.path.replace(/\\/g, "/"),
      name: file.name,
      isDir: false,
      fileCount: 1,
      file,
      children: [],
    }));

  return [...topDirs, ...topFiles];
}

/**
 * Lazily gathers all descendant file entries under a tree node in display order.
 * Avoids eagerly duplicating subtree arrays on every directory during tree build.
 */
export function collectNodeFiles<T extends { path: string; name: string }>(
  node: GroupedFileTreeNode<T>,
): T[] {
  const out: T[] = [];
  const walk = (cur: GroupedFileTreeNode<T>) => {
    if (!cur.isDir) {
      if (cur.file) out.push(cur.file);
      return;
    }
    for (const child of cur.children) {
      walk(child);
    }
  };
  walk(node);
  return out;
}

/** Collects every directory node key recursively, optionally prefixed by section id. */
export function collectTreeDirKeys<T extends { path: string; name: string }>(
  nodes: GroupedFileTreeNode<T>[],
  keyPrefix = "",
): string[] {
  const keys: string[] = [];
  const walk = (list: GroupedFileTreeNode<T>[]) => {
    for (const node of list) {
      if (node.isDir) {
        keys.push(`${keyPrefix}${node.key}`);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return keys;
}

/**
 * Returns visible file entries in exact tree display order, skipping files
 * inside collapsed directories. Used for keyboard navigation and range selection.
 */
export function flattenVisibleTreeFiles<T extends { path: string; name: string }>(
  nodes: GroupedFileTreeNode<T>[],
  collapsedDirs: Record<string, boolean>,
  keyPrefix = "",
): T[] {
  const out: T[] = [];
  const walk = (list: GroupedFileTreeNode<T>[]) => {
    for (const node of list) {
      if (node.isDir) {
        if (!collapsedDirs[`${keyPrefix}${node.key}`]) {
          walk(node.children);
        }
      } else if (node.file) {
        out.push(node.file);
      }
    }
  };
  walk(nodes);
  return out;
}

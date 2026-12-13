export interface GraphCommitInput {
  hash: string;
  parents?: string[];
}

export interface GraphSegment {
  fromCol: number;
  toCol: number;
  color: string;
}

export interface GraphPassThrough {
  col: number;
  color: string;
}

export interface CommitGraphRow {
  nodeCol: number;
  nodeColor: string;
  upperSegments: GraphSegment[];
  lowerSegments: GraphSegment[];
  passThroughLanes: GraphPassThrough[];
  /** Number of columns active on this row (at least nodeCol + 1). */
  colCount: number;
}

export interface CommitGraphLayout {
  rows: CommitGraphRow[];
  maxCols: number;
}

export const GRAPH_PALETTE = [
  "#56A3A6", // teal
  "#8B6BB8", // purple
  "#5E7FB5", // slate blue
  "#59A869", // green
  "#C8943A", // amber
  "#B86B86", // rose
  "#4E94B5", // steel cyan
  "#9E7A56", // warm brown
] as const;

interface ActiveLane {
  hash: string;
  colorIdx: number;
}

function colorFor(idx: number): string {
  return GRAPH_PALETTE[idx % GRAPH_PALETTE.length];
}

function allocateLaneSlot(lanes: Array<ActiveLane | null>, preferRightOf: number): number {
  for (let i = preferRightOf + 1; i < lanes.length; i++) {
    if (lanes[i] === null) return i;
  }
  for (let i = 0; i < lanes.length; i++) {
    if (lanes[i] === null) return i;
  }
  lanes.push(null);
  return lanes.length - 1;
}

function trimTrailingNulls(lanes: Array<ActiveLane | null>): void {
  while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
    lanes.pop();
  }
}

/**
 * Computes IntelliJ IDEA-style DAG commit graph lanes and per-row segments
 * from a top-to-bottom commit list.
 */
export function buildCommitGraph(commits: ReadonlyArray<GraphCommitInput>): CommitGraphLayout {
  const activeLanes: Array<ActiveLane | null> = [];
  const rows: CommitGraphRow[] = [];
  let maxCols = 1;

  for (let rowIdx = 0; rowIdx < commits.length; rowIdx++) {
    const commit = commits[rowIdx];
    const upperSegments: GraphSegment[] = [];
    const lowerSegments: GraphSegment[] = [];
    const passThroughLanes: GraphPassThrough[] = [];

    // 1. Find all incoming lanes expecting this commit
    const matchingCols: number[] = [];
    for (let col = 0; col < activeLanes.length; col++) {
      if (activeLanes[col]?.hash === commit.hash) {
        matchingCols.push(col);
      }
    }

    let nodeCol: number;
    let nodeColorIdx: number;

    if (matchingCols.length > 0) {
      nodeCol = matchingCols[0];
      nodeColorIdx = activeLanes[nodeCol]!.colorIdx;
    } else {
      nodeCol = allocateLaneSlot(activeLanes, -1);
      // Bind color to the lane column so the same branch/column stays a single
      // consistent color and N parallel branches always use at most N colors.
      nodeColorIdx = nodeCol;
      activeLanes[nodeCol] = { hash: commit.hash, colorIdx: nodeColorIdx };
    }

    const nodeColor = colorFor(nodeColorIdx);

    // 2. Record incoming upper segments & pass-through lanes
    for (let col = 0; col < activeLanes.length; col++) {
      const lane = activeLanes[col];
      if (!lane) continue;
      if (lane.hash === commit.hash) {
        if (matchingCols.includes(col)) {
          upperSegments.push({
            fromCol: col,
            toCol: nodeCol,
            color: colorFor(lane.colorIdx),
          });
        }
        if (col !== nodeCol) {
          activeLanes[col] = null;
        }
      } else {
        passThroughLanes.push({
          col,
          color: colorFor(lane.colorIdx),
        });
      }
    }

    // 3. Connect outgoing edges to parents
    const parents =
      commit.parents !== undefined
        ? commit.parents
        : rowIdx + 1 < commits.length
          ? [commits[rowIdx + 1].hash]
          : [];

    if (parents.length === 0) {
      activeLanes[nodeCol] = null;
    } else {
      // First parent stays on nodeCol unless a LEFT-side lane (< nodeCol) already
      // tracks it. Never let the primary left trunk jump right into a side branch.
      const firstParent = parents[0];
      const existingLeftCol = activeLanes.findIndex(
        (l, idx) => idx < nodeCol && l?.hash === firstParent,
      );
      if (existingLeftCol >= 0) {
        lowerSegments.push({
          fromCol: nodeCol,
          toCol: existingLeftCol,
          color: nodeColor,
        });
        activeLanes[nodeCol] = null;
      } else {
        activeLanes[nodeCol] = { hash: firstParent, colorIdx: nodeColorIdx };
        lowerSegments.push({
          fromCol: nodeCol,
          toCol: nodeCol,
          color: nodeColor,
        });
      }

      // Merge parents fork to the right (or join an existing lane already expecting that parent)
      for (let pIdx = 1; pIdx < parents.length; pIdx++) {
        const parentHash = parents[pIdx];
        const existingCol = activeLanes.findIndex((l) => l?.hash === parentHash);
        if (existingCol >= 0) {
          lowerSegments.push({
            fromCol: nodeCol,
            toCol: existingCol,
            color: colorFor(activeLanes[existingCol]!.colorIdx),
          });
        } else {
          const newCol = allocateLaneSlot(activeLanes, nodeCol);
          const branchColorIdx = newCol;
          activeLanes[newCol] = { hash: parentHash, colorIdx: branchColorIdx };
          lowerSegments.push({
            fromCol: nodeCol,
            toCol: newCol,
            color: colorFor(branchColorIdx),
          });
        }
      }
    }

    let rowMaxCol = nodeCol;
    for (const s of upperSegments) {
      if (s.fromCol > rowMaxCol) rowMaxCol = s.fromCol;
      if (s.toCol > rowMaxCol) rowMaxCol = s.toCol;
    }
    for (const s of lowerSegments) {
      if (s.fromCol > rowMaxCol) rowMaxCol = s.fromCol;
      if (s.toCol > rowMaxCol) rowMaxCol = s.toCol;
    }
    for (const p of passThroughLanes) {
      if (p.col > rowMaxCol) rowMaxCol = p.col;
    }

    const colCount = rowMaxCol + 1;
    if (colCount > maxCols) maxCols = colCount;

    rows.push({
      nodeCol,
      nodeColor,
      upperSegments,
      lowerSegments,
      passThroughLanes,
      colCount,
    });

    trimTrailingNulls(activeLanes);
  }

  return { rows, maxCols };
}

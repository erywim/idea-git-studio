import type { CommitRecord, GraphEdge, GraphRow } from '../protocol/messages';

interface ActiveLane {
  expectedHash: string;
  colorIndex: number;
}

const PALETTE_SIZE = 8;

/**
 * Pure topological lane layout algorithm modeled after IntelliJ IDEA's Git Log graph.
 *
 * Design invariants:
 * 1. Linear history stays in column 0 with a single continuous color.
 * 2. First parent inherits the commit's column and color unless another active lane
 *    already expects that first parent (branch convergence -> collapse into target lane).
 * 3. Additional parents (merge commits / octopus merges) reuse an existing lane expecting
 *    that parent if present, or allocate the leftmost free slot with a distinct color.
 * 4. Multiple active lanes converging on the current commit all route cleanly into
 *    the commit's column via incomingEdges before retiring.
 * 5. Trailing empty slots are trimmed after each row to keep graph width compact.
 */
export function computeCommitGraph(
  commits: ReadonlyArray<Pick<CommitRecord, 'hash' | 'parents' | 'refs'>>,
  headHash?: string
): GraphRow[] {
  const rows: GraphRow[] = [];
  let lanes: Array<ActiveLane | null> = [];
  let nextColor = 0;

  const allocColor = (avoidColor?: number): number => {
    let candidate = nextColor % PALETTE_SIZE;
    nextColor += 1;
    if (avoidColor !== undefined && candidate === avoidColor) {
      candidate = nextColor % PALETTE_SIZE;
      nextColor += 1;
    }
    return candidate;
  };

  const findFreeColumn = (arr: Array<ActiveLane | null>): number => {
    const idx = arr.findIndex((slot) => slot === null);
    if (idx !== -1) {
      return idx;
    }
    arr.push(null);
    return arr.length - 1;
  };

  const trimTrailingNulls = (arr: Array<ActiveLane | null>): void => {
    while (arr.length > 0 && arr[arr.length - 1] === null) {
      arr.pop();
    }
  };

  for (const commit of commits) {
    const incomingEdges: GraphEdge[] = [];
    const outgoingEdges: GraphEdge[] = [];

    // Locate all active lanes currently heading to this commit
    const matchingCols: number[] = [];
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i]?.expectedHash === commit.hash) {
        matchingCols.push(i);
      }
    }

    let commitCol: number;
    let commitColor: number;

    if (matchingCols.length > 0) {
      // Primary lane is the leftmost lane pointing to this commit
      commitCol = matchingCols[0];
      commitColor = lanes[commitCol]!.colorIndex;

      // Every lane targeting this commit routes into commitCol on the top half
      for (const col of matchingCols) {
        const lane = lanes[col]!;
        incomingEdges.push({
          fromColumn: col,
          toColumn: commitCol,
          colorIndex: lane.colorIndex,
          kind: col === commitCol ? 'pass' : 'branch',
        });
      }
    } else {
      // New branch tip (not yet expected by any child)
      commitCol = findFreeColumn(lanes);
      commitColor = commitCol === 0 && rows.length === 0 ? 0 : allocColor();
      if (commitCol === 0 && rows.length === 0) {
        nextColor = 1;
      }
    }

    // Build next row's lanes from pass-through lanes (those NOT matching this commit)
    const nextLanes: Array<ActiveLane | null> = lanes.map((lane, col) => {
      if (!lane || lane.expectedHash === commit.hash) {
        return null;
      }
      // Pass-through lane flows straight down through the top half
      incomingEdges.push({
        fromColumn: col,
        toColumn: col,
        colorIndex: lane.colorIndex,
        kind: 'pass',
      });
      return lane;
    });

    // Ensure nextLanes can hold commitCol
    while (nextLanes.length <= commitCol) {
      nextLanes.push(null);
    }

    // Route outgoing edges from this commit to its parents
    const parents = commit.parents;
    if (parents.length > 0) {
      const firstParent = parents[0];
      const existingFirstParentCol = nextLanes.findIndex(
        (lane) => lane !== null && lane.expectedHash === firstParent
      );

      if (existingFirstParentCol !== -1 && existingFirstParentCol < commitCol) {
        // First parent already has an active lane further left; curve cleanly into it
        outgoingEdges.push({
          fromColumn: commitCol,
          toColumn: existingFirstParentCol,
          colorIndex: commitColor,
          kind: 'branch',
        });
      } else {
        // Keep primary spine straight down in commitCol (any rightward lane expecting
        // the same parent will converge cleanly onto commitCol when that parent row arrives)
        nextLanes[commitCol] = {
          expectedHash: firstParent,
          colorIndex: commitColor,
        };
        outgoingEdges.push({
          fromColumn: commitCol,
          toColumn: commitCol,
          colorIndex: commitColor,
          kind: 'pass',
        });
      }

      // Secondary parents (merges & octopus merges)
      for (let p = 1; p < parents.length; p++) {
        const parentHash = parents[p];
        const existingCol = nextLanes.findIndex(
          (lane) => lane !== null && lane.expectedHash === parentHash
        );
        if (existingCol !== -1) {
          outgoingEdges.push({
            fromColumn: commitCol,
            toColumn: existingCol,
            colorIndex: nextLanes[existingCol]!.colorIndex,
            kind: 'merge',
          });
        } else {
          const newCol = findFreeColumn(nextLanes);
          const laneColor = allocColor(commitColor);
          nextLanes[newCol] = {
            expectedHash: parentHash,
            colorIndex: laneColor,
          };
          outgoingEdges.push({
            fromColumn: commitCol,
            toColumn: newCol,
            colorIndex: laneColor,
            kind: 'merge',
          });
        }
      }
    }

    // Pass-through lanes also emit outgoing vertical edges on the bottom half
    for (let col = 0; col < lanes.length; col++) {
      const lane = lanes[col];
      if (!lane || lane.expectedHash === commit.hash) {
        continue;
      }
      outgoingEdges.push({
        fromColumn: col,
        toColumn: col,
        colorIndex: lane.colorIndex,
        kind: 'pass',
      });
    }

    // Compact trailing empties for next iteration, but measure row width from max visible column
    const maxCol = Math.max(
      commitCol,
      ...incomingEdges.map((e) => Math.max(e.fromColumn, e.toColumn)),
      ...outgoingEdges.map((e) => Math.max(e.fromColumn, e.toColumn))
    );

    const isHead =
      headHash === commit.hash ||
      commit.refs.some((r) => r.type === 'head' || r.isCurrent);

    rows.push({
      hash: commit.hash,
      column: commitCol,
      colorIndex: commitColor,
      isMerge: parents.length > 1,
      isHead,
      isRoot: parents.length === 0,
      incomingEdges,
      outgoingEdges,
      activeLaneCount: maxCol + 1,
    });

    trimTrailingNulls(nextLanes);
    lanes = nextLanes;
  }

  return rows;
}

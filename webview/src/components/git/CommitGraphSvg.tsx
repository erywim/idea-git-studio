import React from 'react';
import type { GraphRow } from '@protocol/messages';

export const GRAPH_PALETTE = [
  '#3574F0', // IDEA Blue (primary main spine)
  '#57965C', // IDEA Green
  '#E0861F', // IDEA Amber/Orange
  '#A571E6', // IDEA Violet
  '#3AA8B0', // IDEA Teal
  '#E06C75', // Coral Red
  '#C69E3B', // Gold
  '#5C9CF5', // Sky Blue
];

export const LANE_WIDTH = 12;
export const ROW_HEIGHT = 24;

interface CommitGraphSvgProps {
  graph: GraphRow;
  styleMode?: 'angular' | 'curved';
}

/**
 * Computes the tight lane span actually occupied on this specific commit row,
 * matching IntelliJ IDEA's VcsLogGraphTable where the commit message hugs the graph.
 */
export function computeRowLaneSpan(graph: GraphRow): number {
  let maxCol = graph.column;
  for (const edge of graph.incomingEdges) {
    if (edge.fromColumn > maxCol) {
      maxCol = edge.fromColumn;
    }
    if (edge.toColumn > maxCol) {
      maxCol = edge.toColumn;
    }
  }
  for (const edge of graph.outgoingEdges) {
    if (edge.fromColumn > maxCol) {
      maxCol = edge.fromColumn;
    }
    if (edge.toColumn > maxCol) {
      maxCol = edge.toColumn;
    }
  }
  return Math.min(Math.max(1, maxCol + 1), 16);
}

export const CommitGraphSvg: React.FC<CommitGraphSvgProps> = React.memo(({ graph, styleMode = 'angular' }) => {
  const lanes = computeRowLaneSpan(graph);
  const width = lanes * LANE_WIDTH + 6;
  const cx = (col: number) => col * LANE_WIDTH + LANE_WIDTH / 2 + 1;
  const midY = ROW_HEIGHT / 2;
  const nodeX = cx(graph.column);
  const nodeColor = GRAPH_PALETTE[graph.colorIndex % GRAPH_PALETTE.length];

  return (
    <svg
      width={width}
      height={ROW_HEIGHT}
      viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
      style={{ display: 'block', flexShrink: 0, overflow: 'visible' }}
    >
      {/* Incoming edges (top half: y=0 -> y=midY) */}
      {graph.incomingEdges.map((edge, idx) => {
        const x1 = cx(edge.fromColumn);
        const x2 = cx(edge.toColumn);
        const stroke = GRAPH_PALETTE[edge.colorIndex % GRAPH_PALETTE.length];
        if (x1 === x2) {
          return (
            <line
              key={`in-${idx}`}
              x1={x1}
              y1={0}
              x2={x2}
              y2={midY}
              stroke={stroke}
              strokeWidth={1.65}
            />
          );
        }
        const d =
          styleMode === 'angular'
            ? `M ${x1} 0 L ${x1} 2.5 L ${x2} ${midY - 2} L ${x2} ${midY}`
            : `M ${x1} 0 C ${x1} ${midY * 0.72}, ${x2} ${midY * 0.28}, ${x2} ${midY}`;
        return (
          <path
            key={`in-${idx}`}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={1.65}
            strokeLinejoin="round"
          />
        );
      })}

      {/* Outgoing edges (bottom half: y=midY -> y=ROW_HEIGHT) */}
      {graph.outgoingEdges.map((edge, idx) => {
        const x1 = cx(edge.fromColumn);
        const x2 = cx(edge.toColumn);
        const stroke = GRAPH_PALETTE[edge.colorIndex % GRAPH_PALETTE.length];
        if (x1 === x2) {
          return (
            <line
              key={`out-${idx}`}
              x1={x1}
              y1={midY}
              x2={x2}
              y2={ROW_HEIGHT}
              stroke={stroke}
              strokeWidth={1.65}
            />
          );
        }
        const d =
          styleMode === 'angular'
            ? `M ${x1} ${midY} L ${x1} ${midY + 2} L ${x2} ${ROW_HEIGHT - 2.5} L ${x2} ${ROW_HEIGHT}`
            : `M ${x1} ${midY} C ${x1} ${midY + (ROW_HEIGHT - midY) * 0.72}, ${x2} ${midY + (ROW_HEIGHT - midY) * 0.28}, ${x2} ${ROW_HEIGHT}`;
        return (
          <path
            key={`out-${idx}`}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={1.65}
            strokeLinejoin="round"
          />
        );
      })}

      {/* Commit Node Dot */}
      {graph.isHead ? (
        <g>
          <circle cx={nodeX} cy={midY} r={4.6} fill="var(--ig-bg)" stroke={nodeColor} strokeWidth={1.75} />
          <circle cx={nodeX} cy={midY} r={2.0} fill={nodeColor} />
        </g>
      ) : graph.isMerge ? (
        <circle cx={nodeX} cy={midY} r={3.9} fill="var(--ig-bg)" stroke={nodeColor} strokeWidth={1.8} />
      ) : (
        <circle cx={nodeX} cy={midY} r={3.3} fill={nodeColor} />
      )}
    </svg>
  );
});

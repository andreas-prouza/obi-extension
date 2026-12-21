// Layout of the dependency graph of one source (docs/features/done/dependency-graph-view.md): columns by depth,
// order within a column by one barycenter pass, at most `max_nodes` nodes.
// No vscode imports: this module is unit-tested in plain Node.

import { source_attr_and_type } from '../../shared/SourceName';


export interface GraphOptions {
  /** Steps from the center on each side; undefined: all */
  depth?: number;
  /** Types (last suffix, e.g. `pgm`, `cpy`) that are left out; the center always stays */
  hidden_types?: ReadonlySet<string>;
  /** More nodes are collapsed into "n more" per column */
  max_nodes?: number;
}

export interface LayoutNode {
  source: string;
  /** < 0: what the center depends on (by depth), 0: the center, > 0: what depends on it (by build level) */
  column: number;
  row: number;
  x: number;
  y: number;
}

export interface CollapsedNodes {
  column: number;
  count: number;
  x: number;
  y: number;
}

export interface LayoutEdge {
  /** The source that is needed … */
  from: string;
  /** … by this one: drawn from left to right */
  to: string;
  path: string;
}

export interface GraphLayout {
  center: string;
  nodes: LayoutNode[];
  collapsed: CollapsedNodes[];
  edges: LayoutEdge[];
  width: number;
  height: number;
  /** Types of all sources in reach (before the type filter), sorted */
  types: string[];
}


export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 30;
const COLUMN_GAP = 70;
const ROW_GAP = 10;
const PADDING = 16;
export const DEFAULT_MAX_NODES = 300;


/** Label of a node: library and member, without the source file (`prouzalib/qsqlsrc/logger.sqltable.file` → `prouzalib/logger.sqltable.file`) */
export function display_name(source: string): string {
  const parts = source.split('/').filter(part => part !== '');
  return parts.length > 1 ? `${parts[0]}/${parts[parts.length - 1]}` : source;
}


export function type_of(source: string): string {
  return source_attr_and_type(source).type ?? '';
}


/** Neighbours of a source as a map; only string entries, each once, without the source itself */
function neighbour_maps(depends_on: Record<string, unknown>): { needs: Map<string, string[]>; needed_by: Map<string, string[]> } {
  const needs = new Map<string, string[]>();
  const needed_by = new Map<string, string[]>();
  for (const [source, list] of Object.entries(depends_on)) {
    const entries = Array.isArray(list) ? [...new Set(list.filter((entry): entry is string => typeof entry === 'string' && entry !== source))] : [];
    needs.set(source, entries);
    for (const entry of entries)
      needed_by.set(entry, [...needed_by.get(entry) ?? [], source]);
  }
  return { needs, needed_by };
}


/**
 * One side of the center: the sources within `depth` steps (breadth first), each in the column of its longest path
 * from the center among them. So every edge points away from the center, as the build levels do. In a cycle the
 * breadth-first distance is used.
 */
function side_columns(center: string, next: (source: string) => string[], depth: number | undefined): Map<string, number> {
  const distance = new Map<string, number>([[center, 0]]);
  const queue = [center];
  for (let i = 0; i < queue.length; i++) {
    const d = distance.get(queue[i]) ?? 0;
    if (depth !== undefined && d >= depth)
      continue;
    for (const neighbour of next(queue[i])) {
      if (!distance.has(neighbour)) {
        distance.set(neighbour, d + 1);
        queue.push(neighbour);
      }
    }
  }

  // Longest path within the selection, in topological order (Kahn); sources in a cycle keep their distance
  const selected = (source: string) => distance.has(source) && source !== center;
  const incoming = new Map<string, number>();
  for (const source of queue)
    for (const neighbour of next(source))
      if (selected(neighbour))
        incoming.set(neighbour, (incoming.get(neighbour) ?? 0) + 1);
  const longest = new Map(distance);
  const ready = [center];
  for (let i = 0; i < ready.length; i++) {
    const base = longest.get(ready[i]) ?? 0;
    for (const neighbour of next(ready[i])) {
      if (!selected(neighbour))
        continue;
      longest.set(neighbour, Math.max(longest.get(neighbour) ?? 0, base + 1));
      const left = (incoming.get(neighbour) ?? 1) - 1;
      incoming.set(neighbour, left);
      if (left === 0)
        ready.push(neighbour);
    }
  }
  longest.delete(center);
  return longest;
}


export function layout_graph(center: string, depends_on: Record<string, unknown>, options: GraphOptions = {}): GraphLayout {

  const { needs, needed_by } = neighbour_maps(depends_on);
  const left = side_columns(center, source => needs.get(source) ?? [], options.depth);
  const right = side_columns(center, source => needed_by.get(source) ?? [], options.depth);

  const column = new Map<string, number>([[center, 0]]);
  for (const [source, d] of right)
    column.set(source, d);
  // A source on both sides (a cycle) stays on the right
  for (const [source, d] of left)
    if (!column.has(source))
      column.set(source, -d);

  const types = [...new Set([...column.keys()].map(type_of))].filter(type => type !== '').sort();
  const hidden_types = options.hidden_types ?? new Set<string>();
  const hidden = new Set<string>();
  for (const source of [...column.keys()])
    if (source !== center && hidden_types.has(type_of(source))) {
      hidden.add(source);
      column.delete(source);
    }

  // Edges between shown sources: from what is needed to what needs it. A path through hidden sources
  // becomes one edge, so hiding e.g. modules keeps the program connected to its service programs.
  const edges_raw: { from: string; to: string }[] = [];
  for (const [source] of column) {
    const found = new Set<string>();
    const seen = new Set<string>();
    const stack = [...needs.get(source) ?? []];
    while (stack.length > 0) {
      const needed = stack.pop() as string;
      if (seen.has(needed))
        continue;
      seen.add(needed);
      if (column.has(needed))
        found.add(needed);
      else if (hidden.has(needed))
        stack.push(...needs.get(needed) ?? []);
    }
    found.delete(source);
    for (const needed of found)
      edges_raw.push({ from: needed, to: source });
  }

  // Columns, ordered outward from the center by the mean row of their neighbours nearer to the center
  const by_column = new Map<number, string[]>();
  for (const [source, c] of column)
    by_column.set(c, [...by_column.get(c) ?? [], source]);
  const order = new Map<string, number>([[center, 0]]);
  const inner_neighbours = (source: string, c: number) => {
    const near = (other: string): boolean => Math.abs(column.get(other) ?? 0) < Math.abs(c) && Math.sign(column.get(other) ?? 0) !== -Math.sign(c);
    return [...needs.get(source) ?? [], ...needed_by.get(source) ?? []].filter(other => column.has(other) && near(other));
  };
  const columns = [...by_column.keys()].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  for (const c of columns) {
    if (c === 0)
      continue;
    const sources = by_column.get(c) ?? [];
    const score = (source: string) => {
      const rows = inner_neighbours(source, c).map(other => order.get(other)).filter((row): row is number => row !== undefined);
      return rows.length > 0 ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.MAX_SAFE_INTEGER;
    };
    const scores = new Map(sources.map(source => [source, score(source)]));
    sources.sort((a, b) => (scores.get(a) ?? 0) - (scores.get(b) ?? 0) || a.localeCompare(b));
    sources.forEach((source, row) => order.set(source, row));
    by_column.set(c, sources);
  }

  // Node limit: the same number per column, the rest as "n more"
  const max_nodes = options.max_nodes ?? DEFAULT_MAX_NODES;
  const per_column = column.size > max_nodes ? Math.max(5, Math.floor(max_nodes / Math.max(1, by_column.size))) : Number.MAX_SAFE_INTEGER;

  const min_column = Math.min(...by_column.keys());
  const x_of = (c: number) => PADDING + (c - min_column) * (NODE_WIDTH + COLUMN_GAP);
  const y_of = (row: number) => PADDING + row * (NODE_HEIGHT + ROW_GAP);

  const nodes: LayoutNode[] = [];
  const collapsed: CollapsedNodes[] = [];
  let rows = 0;
  for (const c of [...by_column.keys()].sort((a, b) => a - b)) {
    const sources = by_column.get(c) ?? [];
    const shown = sources.slice(0, per_column);
    shown.forEach((source, row) => nodes.push({ source, column: c, row, x: x_of(c), y: y_of(row) }));
    if (sources.length > shown.length)
      collapsed.push({ column: c, count: sources.length - shown.length, x: x_of(c), y: y_of(shown.length) });
    rows = Math.max(rows, shown.length + (sources.length > shown.length ? 1 : 0));
  }

  const position = new Map(nodes.map(node => [node.source, node]));
  const edges: LayoutEdge[] = [];
  for (const { from, to } of edges_raw) {
    const a = position.get(from);
    const b = position.get(to);
    if (!a || !b)
      continue;
    const x1 = a.x + NODE_WIDTH;
    const y1 = a.y + NODE_HEIGHT / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_HEIGHT / 2;
    const bend = Math.max(30, Math.abs(x2 - x1) / 2);
    edges.push({ from, to, path: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}` });
  }

  return {
    center,
    nodes,
    collapsed,
    edges,
    width: x_of(Math.max(...by_column.keys())) + NODE_WIDTH + PADDING,
    height: y_of(Math.max(rows, 1)) + PADDING,
    types,
  };
}


/** The shown graph as a Mermaid flowchart (left to right), e.g. for documentation */
export function mermaid_text(layout: GraphLayout): string {
  const ids = new Map(layout.nodes.map((node, i) => [node.source, `n${i}`]));
  const label = (source: string) => source.replace(/"/g, '#quot;');
  const lines = ['flowchart LR'];
  for (const node of layout.nodes)
    lines.push(`  ${ids.get(node.source)}["${label(display_name(node.source))}"]`);
  for (const edge of layout.edges)
    lines.push(`  ${ids.get(edge.from)} --> ${ids.get(edge.to)}`);
  const center = ids.get(layout.center);
  if (center)
    lines.push(`  style ${center} stroke-width:3px`);
  return lines.join('\n') + '\n';
}

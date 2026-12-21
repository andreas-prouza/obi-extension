// What the CodeLens at the top of a source shows (docs/features/done/source-codelens.md).
// No vscode imports: this module is unit-tested in plain Node.

import { DependencyGraph } from '../../extension/obi/compile_list/modules/dependency_graph';
import { BuildEntry, newest_first } from '../build_history/HistoryIndex';
import { SourceStatus } from '../../shared/BuildStatus';


export interface LastBuild {
  /** History folder name */
  dir: string;
  time: Date;
  status: Exclude<SourceStatus, 'ignored'>;
}

export interface SourceLens {
  /** Sources that depend on it directly, in dependency.json order */
  used_by_direct: string[];
  /** … and with the indirect ones */
  used_by_total: number;
  depends_on: string[];
  last_build: LastBuild | undefined;
}


/** Per source its newest build in the history where it wasn't ignored */
export function last_builds(index: readonly BuildEntry[]): Map<string, LastBuild> {
  const result = new Map<string, LastBuild>();
  for (const entry of newest_first(index)) {
    for (const [source, source_result] of entry.sources) {
      if (!result.has(source) && source_result.status !== 'ignored')
        result.set(source, { dir: entry.dir, time: entry.time, status: source_result.status });
    }
  }
  return result;
}


/** Counts and last build of a source; dependency.json is taken as it is (no file system access) */
export function source_lens(source: string, depends_on: Record<string, unknown>, graph: DependencyGraph, builds: Map<string, LastBuild>): SourceLens {
  const own = depends_on[source];
  const used_by_direct = Object.entries(depends_on)
    .filter(([dependent, list]) => dependent !== source && Array.isArray(list) && list.includes(source))
    .map(([dependent]) => dependent);
  return {
    used_by_direct,
    used_by_total: graph.affected_by([source]).length,
    depends_on: Array.isArray(own) ? [...new Set(own.filter((entry): entry is string => typeof entry === 'string' && entry !== source))] : [],
    last_build: builds.get(source),
  };
}


/** `4`, or `4 (212)` when indirect dependents add to the direct ones */
export function used_by_count(lens: SourceLens): string {
  return lens.used_by_total > lens.used_by_direct.length ? `${lens.used_by_direct.length} (${lens.used_by_total})` : String(lens.used_by_direct.length);
}


/** Rounded time since `time`, for Intl.RelativeTimeFormat: the largest unit that fits */
export function relative_time(time: Date, now: Date): { value: number; unit: 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year' } {
  const seconds = Math.round((time.getTime() - now.getTime()) / 1000);
  const units: [number, 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year'][] = [[60, 'second'], [60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month']];
  let value = seconds;
  for (const [size, unit] of units) {
    if (Math.abs(value) < size)
      return { value, unit };
    value = Math.round(value / size);
  }
  return { value, unit: 'year' };
}

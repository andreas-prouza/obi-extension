// Statistics of the build history (docs/features/done/build-statistics.md): builds over time, sources that fail most often,
// slowest sources, duration of the build phases.
// No vscode imports: this module is unit-tested in plain Node.

import { local_date_label } from '../../shared/HistoryTimestamp';
import { BuildEntry } from './HistoryIndex';


export type Period = '7' | '30' | '90' | 'all';

export interface StatisticsFilter {
  period: Period;
  /** Build package name; '' or undefined: all builds */
  package?: string;
  /** Git branch; '' or undefined: all builds */
  branch?: string;
}

/** Durations of the phases of one build, written by the extension as `timing.json` in its history folder */
export interface BuildTiming {
  upload_ms?: number;
  build_list_ms?: number;
  run_ms?: number;
  download_ms?: number;
  total_ms?: number;
}

export const TIMING_PHASES = ['upload_ms', 'build_list_ms', 'run_ms', 'download_ms', 'total_ms'] as const;
export type TimingPhase = typeof TIMING_PHASES[number];

export interface TimeBucket {
  /** YYYY-MM-DD, or YYYY-MM for months */
  label: string;
  builds: number;
  /** Builds with at least one failed or not built source */
  failed: number;
}

export interface FailedSource {
  source: string;
  /** Builds in which it failed */
  failed: number;
  /** Builds in which it was built or meant to be built (not ignored) */
  builds: number;
  last_failed: { dir: string; time: Date };
}

export interface SlowSource {
  source: string;
  median_ms: number;
  max_ms: number;
  /** Builds with a duration */
  builds: number;
}

export interface PhaseStatistics {
  phase: TimingPhase;
  median_ms: number;
  max_ms: number;
  builds: number;
}

export interface BuildStatistics {
  builds: number;
  failed_builds: number;
  /** 'day' up to about three months, else 'month' */
  bucket_size: 'day' | 'month';
  buckets: TimeBucket[];
  most_failed: FailedSource[];
  slowest: SlowSource[];
  /** Builds of the selection whose sources have durations (backend with `started`) */
  builds_with_durations: number;
  phases: PhaseStatistics[];
  /** Choices of the filter, from all builds */
  packages: string[];
  branches: string[];
}


export const TOP_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAY_BUCKETS = 92;


/** `timing.json`: only finite, non-negative numbers of the known phases; undefined if none */
export function parse_timing(raw: unknown): BuildTiming | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return undefined;
  const timing: BuildTiming = {};
  for (const phase of TIMING_PHASES) {
    const value = (raw as Record<string, unknown>)[phase];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0)
      timing[phase] = value;
  }
  return Object.keys(timing).length > 0 ? timing : undefined;
}


/** Short duration: `< 1 s`, `42 s`, `3:05 min`, `1:02 h` */
export function format_duration(ms: number): string {
  if (ms < 1000)
    return '< 1 s';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60)
    return `${seconds} s`;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)}:${pad(seconds % 60)} min`;
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds % 3600 / 60))} h`;
}


export function median(values: readonly number[]): number {
  if (values.length === 0)
    return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}


/** Builds of the period (counted back from `now`), the package and the branch */
export function filter_builds(entries: readonly BuildEntry[], filter: StatisticsFilter, now: Date): BuildEntry[] {
  const since = filter.period === 'all' ? undefined : now.getTime() - Number(filter.period) * DAY_MS;
  return entries.filter(entry =>
    (since === undefined || entry.time.getTime() >= since)
    && (!filter.package || entry.package === filter.package)
    && (!filter.branch || entry.branch === filter.branch));
}


function month_label(date: Date): string {
  return local_date_label(date).slice(0, 7);
}


/** Builds per day (every day of the period, also without builds), or per month for long periods */
export function builds_over_time(entries: readonly BuildEntry[], filter: StatisticsFilter, now: Date): { bucket_size: 'day' | 'month'; buckets: TimeBucket[] } {
  const times = entries.map(entry => entry.time.getTime());
  const first = filter.period === 'all'
    ? (times.length > 0 ? Math.min(...times) : now.getTime())
    : now.getTime() - (Number(filter.period) - 1) * DAY_MS;
  const bucket_size = (now.getTime() - first) / DAY_MS > MAX_DAY_BUCKETS ? 'month' : 'day';
  const label = bucket_size === 'day' ? local_date_label : month_label;

  // Every bucket from the first to today, in order
  const buckets = new Map<string, TimeBucket>();
  const cursor = new Date(first);
  cursor.setHours(12, 0, 0, 0);
  if (bucket_size === 'month')
    cursor.setDate(1);
  const last = label(now);
  for (let guard = 0; guard < 10000; guard++) {
    const key = label(cursor);
    buckets.set(key, { label: key, builds: 0, failed: 0 });
    if (key >= last)
      break;
    if (bucket_size === 'day')
      cursor.setDate(cursor.getDate() + 1);
    else
      cursor.setMonth(cursor.getMonth() + 1);
  }

  for (const entry of entries) {
    const bucket = buckets.get(label(entry.time));
    if (!bucket)
      continue;
    bucket.builds++;
    if (entry.failed > 0)
      bucket.failed++;
  }
  return { bucket_size, buckets: [...buckets.values()] };
}


/** Sources by the number of builds in which they failed (only `failed`, not sources that weren't reached) */
export function most_failed(entries: readonly BuildEntry[], limit: number = TOP_LIMIT): FailedSource[] {
  const sources = new Map<string, FailedSource>();
  const builds = new Map<string, number>();
  for (const entry of entries) {
    for (const [source, result] of entry.sources) {
      if (result.status === 'ignored')
        continue;
      builds.set(source, (builds.get(source) ?? 0) + 1);
      if (result.status !== 'failed')
        continue;
      const known = sources.get(source);
      if (!known)
        sources.set(source, { source, failed: 1, builds: 0, last_failed: { dir: entry.dir, time: entry.time } });
      else {
        known.failed++;
        if (entry.time > known.last_failed.time)
          known.last_failed = { dir: entry.dir, time: entry.time };
      }
    }
  }
  return [...sources.values()]
    .map(source => ({ ...source, builds: builds.get(source.source) ?? source.failed }))
    .sort((a, b) => b.failed - a.failed || b.last_failed.time.getTime() - a.last_failed.time.getTime() || a.source.localeCompare(b.source))
    .slice(0, limit);
}


/** Sources by the median of their durations */
export function slowest(entries: readonly BuildEntry[], limit: number = TOP_LIMIT): SlowSource[] {
  const durations = new Map<string, number[]>();
  for (const entry of entries)
    for (const [source, result] of entry.sources)
      if (result.duration_ms !== undefined)
        durations.set(source, [...durations.get(source) ?? [], result.duration_ms]);
  return [...durations.entries()]
    .map(([source, values]) => ({ source, median_ms: median(values), max_ms: Math.max(...values), builds: values.length }))
    .sort((a, b) => b.median_ms - a.median_ms || a.source.localeCompare(b.source))
    .slice(0, limit);
}


/** Median and maximum per phase, over the builds that have a `timing.json` */
export function phase_statistics(timings: readonly BuildTiming[]): PhaseStatistics[] {
  return TIMING_PHASES.flatMap(phase => {
    const values = timings.map(timing => timing[phase]).filter((value): value is number => value !== undefined);
    return values.length === 0 ? [] : [{ phase, median_ms: median(values), max_ms: Math.max(...values), builds: values.length }];
  });
}


export function build_statistics(entries: readonly BuildEntry[], timings: ReadonlyMap<string, BuildTiming>, filter: StatisticsFilter, now: Date): BuildStatistics {
  const selected = filter_builds(entries, filter, now);
  const { bucket_size, buckets } = builds_over_time(selected, filter, now);
  const sorted_unique = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => !!value))].sort();
  return {
    builds: selected.length,
    failed_builds: selected.filter(entry => entry.failed > 0).length,
    bucket_size,
    buckets,
    most_failed: most_failed(selected),
    slowest: slowest(selected),
    builds_with_durations: selected.filter(entry => [...entry.sources.values()].some(result => result.duration_ms !== undefined)).length,
    phases: phase_statistics(selected.flatMap(entry => timings.get(entry.dir) ?? [])),
    packages: sorted_unique(entries.map(entry => entry.package)),
    branches: sorted_unique(entries.map(entry => entry.branch)),
  };
}

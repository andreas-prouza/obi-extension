import assert from 'assert';
import { BuildEntry, read_build, source_duration_ms } from '../../webview/build_history/HistoryIndex';
import {
  build_statistics, builds_over_time, filter_builds, format_duration, median, most_failed, parse_timing, phase_statistics, slowest,
} from '../../webview/build_history/BuildStatistics';


const A = 'lib/qrpglesrc/a.rpgle.pgm';
const B = 'lib/qrpglesrc/b.rpgle.pgm';
const C = 'lib/qrpglesrc/c.rpgle.pgm';

const NOW = new Date('2026-12-16T12:00:00Z');
const T = (iso: string) => iso;

/** A command that ran from `start` for `seconds` */
function ran(status: 'success' | 'failed', start: string, seconds: number | undefined) {
  const updated = new Date(Date.parse(start) + (seconds ?? 0) * 1000).toISOString();
  return seconds === undefined ? { cmd: 'X', status, updated } : { cmd: 'X', status, started: start, updated };
}

/** History folder name of an ISO time */
const dir_of = (iso: string) => iso.replace(/:/g, '.');

function build(iso: string, sources: Record<string, { status: 'success' | 'failed' | 'new' | 'ignored'; seconds?: number }>, extra: Record<string, unknown> = {}): BuildEntry {
  const entry = read_build(dir_of(iso), {
    ...extra,
    compiles: [{ level: 1, sources: Object.entries(sources).map(([source, { status, seconds }]) => ({
      source,
      ignore: status === 'ignored',
      cmds: status === 'new' || status === 'ignored' ? [{ cmd: 'X', status: 'new' }] : [ran(status, iso, seconds)],
    })) }],
  });
  assert.ok(entry, iso);
  return entry;
}


suite('Build statistics', () => {

  test('duration of a source: sum of the commands that ran, only with started', () => {
    assert.strictEqual(source_duration_ms([ran('success', T('2026-12-01T10:00:00Z'), 5), ran('failed', T('2026-12-01T10:00:05Z'), 7)]), 12000);
    // ignored and not reached commands don't count
    assert.strictEqual(source_duration_ms([ran('success', T('2026-12-01T10:00:00Z'), 5), { ...ran('success', T('2026-12-01T10:00:00Z'), 99), ignore: true }, { cmd: 'X', status: 'new' }]), 5000);
    // older backend without started: no duration (a partial sum would be too fast)
    assert.strictEqual(source_duration_ms([ran('success', T('2026-12-01T10:00:00Z'), 5), ran('success', T('2026-12-01T10:00:05Z'), undefined)]), undefined);
    assert.strictEqual(source_duration_ms([{ cmd: 'X', status: 'new' }]), undefined);
    assert.strictEqual(source_duration_ms([{ cmd: 'X', status: 'success', started: 'x', updated: 'y' }]), undefined);
    // end before start (clock): no duration
    assert.strictEqual(source_duration_ms([{ cmd: 'X', status: 'success', started: '2026-12-01T10:00:05Z', updated: '2026-12-01T10:00:00Z' }]), undefined);
  });

  test('read_build: duration per source and the git branch', () => {
    const entry = build('2026-12-01T10:00:00.000Z', { [A]: { status: 'success', seconds: 4 }, [B]: { status: 'ignored' } }, { git: { branch: 'feature/x', commit: 'abc' } });
    assert.strictEqual(entry.sources.get(A)?.duration_ms, 4000);
    assert.strictEqual(entry.sources.get(B)?.duration_ms, undefined);
    assert.strictEqual(entry.branch, 'feature/x');
    assert.strictEqual(build('2026-12-01T10:00:00.000Z', { [A]: { status: 'success' } }).branch, undefined);
  });

  test('median, format', () => {
    assert.strictEqual(median([]), 0);
    assert.strictEqual(median([3, 1, 2]), 2);
    assert.strictEqual(median([4, 1, 3, 2]), 2.5);
    assert.deepStrictEqual([400, 42_000, 185_000, 3_720_000].map(format_duration), ['< 1 s', '42 s', '3:05 min', '1:02 h']);
  });

  test('timing.json: known phases with valid numbers only', () => {
    assert.deepStrictEqual(parse_timing({ upload_ms: 2000, run_ms: 9000, total_ms: 12000, other: 1, download_ms: -1, build_list_ms: 'x' }), { upload_ms: 2000, run_ms: 9000, total_ms: 12000 });
    for (const raw of [undefined, null, [], 'x', {}, { other: 1 }, { run_ms: Infinity }])
      assert.strictEqual(parse_timing(raw), undefined, JSON.stringify(raw));
    assert.deepStrictEqual(phase_statistics([{ run_ms: 1000, total_ms: 2000 }, { run_ms: 3000, total_ms: 5000 }, { run_ms: 5000 }]), [
      { phase: 'run_ms', median_ms: 3000, max_ms: 5000, builds: 3 },
      { phase: 'total_ms', median_ms: 3500, max_ms: 5000, builds: 2 },
    ]);
  });

  test('filter by period, package and branch', () => {
    const old = build('2026-11-01T10:00:00.000Z', { [A]: { status: 'success' } }, { package: { name: 'p1' } });
    const recent = build('2026-12-14T10:00:00.000Z', { [A]: { status: 'success' } }, { git: { branch: 'main' } });
    const today = build('2026-12-16T09:00:00.000Z', { [A]: { status: 'success' } }, { package: { name: 'p1' }, git: { branch: 'main' } });
    const all = [today, recent, old];
    assert.deepStrictEqual(filter_builds(all, { period: '7' }, NOW), [today, recent]);
    assert.deepStrictEqual(filter_builds(all, { period: 'all' }, NOW), all);
    assert.deepStrictEqual(filter_builds(all, { period: 'all', package: 'p1' }, NOW), [today, old]);
    assert.deepStrictEqual(filter_builds(all, { period: '30', package: 'p1', branch: 'main' }, NOW), [today]);
    assert.deepStrictEqual(filter_builds(all, { period: '30', package: '', branch: '' }, NOW), [today, recent]);
  });

  test('builds over time: every day of the period, failed builds; months for long periods', () => {
    const entries = [
      build('2026-12-16T09:00:00.000Z', { [A]: { status: 'failed', seconds: 1 } }),
      build('2026-12-16T08:00:00.000Z', { [A]: { status: 'success', seconds: 1 } }),
      build('2026-12-14T10:00:00.000Z', { [A]: { status: 'new' } }),   // not reached: counts as a failed build
    ];
    const { bucket_size, buckets } = builds_over_time(entries, { period: '7' }, NOW);
    assert.strictEqual(bucket_size, 'day');
    assert.strictEqual(buckets.length, 7);
    const by_label = Object.fromEntries(buckets.map(bucket => [bucket.label, [bucket.builds, bucket.failed]]));
    assert.deepStrictEqual(by_label['2026-12-16'], [2, 1]);
    assert.deepStrictEqual(by_label['2026-12-14'], [1, 1]);
    assert.deepStrictEqual(by_label['2026-12-15'], [0, 0]);
    assert.strictEqual(buckets[6].label, '2026-12-16');

    const long = builds_over_time([...entries, build('2025-12-01T10:00:00.000Z', { [A]: { status: 'success' } })], { period: 'all' }, NOW);
    assert.strictEqual(long.bucket_size, 'month');
    assert.strictEqual(long.buckets[0].label, '2025-12');
    assert.strictEqual(long.buckets[long.buckets.length - 1].label, '2026-12');
    assert.strictEqual(long.buckets.length, 13);
    assert.deepStrictEqual([long.buckets[12].builds, long.buckets[12].failed], [3, 2]);

    // no builds at all: one bucket (today)
    assert.strictEqual(builds_over_time([], { period: 'all' }, NOW).buckets.length, 1);
  });

  test('most failed: number of failed builds, last failure; not reached and ignored sources do not count', () => {
    const entries = [
      build('2026-12-16T09:00:00.000Z', { [A]: { status: 'failed' }, [B]: { status: 'failed' }, [C]: { status: 'new' } }),
      build('2026-12-15T09:00:00.000Z', { [A]: { status: 'failed' }, [B]: { status: 'success' }, [C]: { status: 'ignored' } }),
      build('2026-12-14T09:00:00.000Z', { [A]: { status: 'success' }, [B]: { status: 'failed' } }),
    ];
    assert.deepStrictEqual(most_failed(entries).map(row => [row.source, row.failed, row.builds, row.last_failed.dir]), [
      [A, 2, 3, '2026-12-16T09.00.00.000Z'],
      [B, 2, 3, '2026-12-16T09.00.00.000Z'],
    ]);
    assert.strictEqual(most_failed(entries, 1).length, 1);
  });

  test('slowest: by median; sources without durations are left out', () => {
    const entries = [
      build('2026-12-16T09:00:00.000Z', { [A]: { status: 'success', seconds: 10 }, [B]: { status: 'success', seconds: 3 }, [C]: { status: 'success' } }),
      build('2026-12-15T09:00:00.000Z', { [A]: { status: 'success', seconds: 2 }, [B]: { status: 'failed', seconds: 5 } }),
      build('2026-12-14T09:00:00.000Z', { [A]: { status: 'success', seconds: 4 } }),
    ];
    assert.deepStrictEqual(slowest(entries), [
      { source: A, median_ms: 4000, max_ms: 10000, builds: 3 },
      { source: B, median_ms: 4000, max_ms: 5000, builds: 2 },
    ]);
  });

  test('all together, with the filter choices from all builds', () => {
    const entries = [
      build('2026-12-16T09:00:00.000Z', { [A]: { status: 'failed', seconds: 3 } }, { package: { name: 'p1' }, git: { branch: 'main' } }),
      build('2026-12-15T09:00:00.000Z', { [A]: { status: 'success' } }, { git: { branch: 'dev' } }),
    ];
    const timings = new Map([['2026-12-16T09.00.00.000Z', { total_ms: 60000 }]]);
    const all = build_statistics(entries, timings, { period: '30' }, NOW);
    assert.strictEqual(all.builds, 2);
    assert.strictEqual(all.failed_builds, 1);
    assert.strictEqual(all.builds_with_durations, 1);
    assert.deepStrictEqual(all.phases, [{ phase: 'total_ms', median_ms: 60000, max_ms: 60000, builds: 1 }]);
    assert.deepStrictEqual(all.packages, ['p1']);
    assert.deepStrictEqual(all.branches, ['dev', 'main']);
    assert.strictEqual(all.buckets.length, 30);

    const dev = build_statistics(entries, timings, { period: '30', branch: 'dev' }, NOW);
    assert.strictEqual(dev.builds, 1);
    assert.deepStrictEqual(dev.most_failed, []);
    assert.deepStrictEqual(dev.slowest, []);
    assert.deepStrictEqual(dev.phases, []);
    // choices stay those of all builds
    assert.deepStrictEqual(dev.branches, ['dev', 'main']);
  });
});

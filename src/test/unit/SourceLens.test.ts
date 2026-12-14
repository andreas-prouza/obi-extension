import assert from 'assert';
import { DependencyGraph } from '../../extension/obi/compile_list/modules/dependency_graph';
import { BuildEntry, SourceResult } from '../../webview/build_history/HistoryIndex';
import { last_builds, relative_time, source_lens, used_by_count } from '../../webview/codelens/SourceLensModel';


const CPY = 'l/f/h.rpgle.cpy';
const SRV = 'l/f/srv.rpgle.srvpgm';
const PGM = 'l/f/pgm.rpgle.pgm';
const PGM2 = 'l/f/pgm2.rpgle.pgm';
const DEPENDS_ON: Record<string, string[]> = { [SRV]: [CPY], [PGM]: [SRV, CPY], [PGM2]: [SRV] };
const graph = new DependencyGraph(DEPENDS_ON, () => true);

const T1 = new Date('2026-12-01T10:00:00Z');
const T2 = new Date('2026-12-02T10:00:00Z');
const build = (dir: string, time: Date, results: Record<string, SourceResult['status']>): BuildEntry => ({
  dir, time, total: 0, failed: 0, sources: new Map(Object.entries(results).map(([source, status]) => [source, { status, cmds: [] }])),
});


suite('Source CodeLens', () => {

  test('used by (direct and with the indirect ones) and depends on', () => {
    const cpy = source_lens(CPY, DEPENDS_ON, graph, new Map());
    assert.deepStrictEqual(cpy.used_by_direct, [SRV, PGM]);
    assert.strictEqual(cpy.used_by_total, 3);
    assert.strictEqual(used_by_count(cpy), '2 (3)');
    assert.deepStrictEqual(cpy.depends_on, []);
    assert.strictEqual(cpy.last_build, undefined);

    const srv = source_lens(SRV, DEPENDS_ON, graph, new Map());
    assert.strictEqual(used_by_count(srv), '2');
    assert.deepStrictEqual(srv.depends_on, [CPY]);

    const pgm = source_lens(PGM, DEPENDS_ON, graph, new Map());
    assert.strictEqual(used_by_count(pgm), '0');
    assert.deepStrictEqual(pgm.depends_on, [SRV, CPY]);
  });

  test('a source without entries; broken entries are left out', () => {
    const lens = source_lens('x/y/z.rpgle.pgm', { 'x/y/z.rpgle.pgm': ['x/y/z.rpgle.pgm', 3, 'a/b/c.file', 'a/b/c.file'] as unknown as string[] }, graph, new Map());
    assert.deepStrictEqual(lens.depends_on, ['a/b/c.file']);
    assert.deepStrictEqual(source_lens('none', {}, new DependencyGraph({}, () => true), new Map()).used_by_direct, []);
  });

  test('last build: the newest where the source wasn\'t ignored', () => {
    const builds = last_builds([
      build('old', T1, { [PGM]: 'success', [SRV]: 'failed' }),
      build('new', T2, { [PGM]: 'ignored', [SRV]: 'not-run' }),
    ]);
    assert.deepStrictEqual(builds.get(PGM), { dir: 'old', time: T1, status: 'success' });
    assert.deepStrictEqual(builds.get(SRV), { dir: 'new', time: T2, status: 'not-run' });
    assert.deepStrictEqual(source_lens(PGM, DEPENDS_ON, graph, builds).last_build?.dir, 'old');
  });

  test('relative time: the largest unit that fits', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const ago = (ms: number) => relative_time(new Date(now.getTime() - ms), now);
    assert.deepStrictEqual(ago(20_000), { value: -20, unit: 'second' });
    assert.deepStrictEqual(ago(5 * 60_000), { value: -5, unit: 'minute' });
    assert.deepStrictEqual(ago(2 * 3600_000), { value: -2, unit: 'hour' });
    assert.deepStrictEqual(ago(3 * 86400_000), { value: -3, unit: 'day' });
    assert.deepStrictEqual(ago(90 * 86400_000), { value: -3, unit: 'month' });
    assert.deepStrictEqual(ago(800 * 86400_000), { value: -2, unit: 'year' });
  });
});

import assert from 'assert';
import { decoration_state } from '../../shared/BuildDecoration';
import { BuildEntry, SourceResult, last_results } from '../../webview/build_history/HistoryIndex';


const T1 = new Date('2026-12-01T10:00:00Z');
const T2 = new Date('2026-12-02T10:00:00Z');

const build = (dir: string, time: Date, results: Record<string, SourceResult['status']>): BuildEntry => ({
  dir, time, total: 0, failed: 0,
  sources: new Map(Object.entries(results).map(([source, status]) => [source, { status, cmds: [] }])),
});


suite('Build decorations', () => {

  test('decoration_state: every combination', () => {
    const failed = { status: 'failed' as const, time: T1 };
    const success = { status: 'success' as const, time: T1 };
    // Failed wins, also over a change and an unknown hash
    assert.deepStrictEqual(decoration_state('a', 'b', failed), { kind: 'failed', time: T1 });
    assert.deepStrictEqual(decoration_state(undefined, undefined, failed), { kind: 'failed', time: T1 });
    assert.deepStrictEqual(decoration_state('a', 'a', failed), { kind: 'failed', time: T1 });
    // Never built successfully: no mark (after a clone most sources were never built)
    assert.strictEqual(decoration_state('a', undefined, undefined), undefined);
    assert.strictEqual(decoration_state('a', undefined, success), undefined);
    // Changed since the last successful build
    assert.deepStrictEqual(decoration_state('a', 'b', undefined), { kind: 'changed' });
    assert.deepStrictEqual(decoration_state('a', 'b', success), { kind: 'changed' });
    // Unchanged, or the current hash unknown
    assert.strictEqual(decoration_state('a', 'a', success), undefined);
    assert.strictEqual(decoration_state('a', 'a', undefined), undefined);
    assert.strictEqual(decoration_state(undefined, 'a', undefined), undefined);
  });

  test('last_results: the newest build that decided something', () => {
    const results = last_results([
      build('old', T1, { a: 'failed', b: 'success', c: 'failed', d: 'success' }),
      build('new', T2, { a: 'success', b: 'failed', c: 'ignored', d: 'not-run' }),
    ]);
    assert.deepStrictEqual(results.get('a'), { status: 'success', time: T2 });
    assert.deepStrictEqual(results.get('b'), { status: 'failed', time: T2 });
    // Ignored or not reached in the newer build: the older result counts
    assert.deepStrictEqual(results.get('c'), { status: 'failed', time: T1 });
    assert.deepStrictEqual(results.get('d'), { status: 'success', time: T1 });
    assert.strictEqual(results.get('e'), undefined);
  });
});

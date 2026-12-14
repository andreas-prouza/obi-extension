import assert from 'assert';
import { has_run, has_succeeded, rebuild_summary, reset_for_rebuild, unchecked_of } from '../../shared/CompileListReset';


interface Cmd { cmd: string; status?: string; [key: string]: unknown }
interface Src { source: string; cmds: Cmd[]; [key: string]: unknown }
interface List { compiles: { level: number; sources: Src[] }[]; [key: string]: unknown }


const built = (): List => ({
  timestamp: '2026-12-14 10:00:00',
  git: { branch: 'main', commit: 'abc' },
  package: { name: 'T-1' },
  build_context: { mode: 'branch', branch: 'feature/T-1', ticket: 'T1', libs: ['T1LIB'], error: { lib: 'T1LIB', stderr: 'x' } },
  custom_data: { 'i-releaser': { id: 7, workflow: 'prod' }, json: { note: 'kept' } },
  compiles: [
    { level: 1, sources: [
      { source: 'lib/qsqlsrc/t.sqltable.file', hash: 'h1', status: 'success', variables: { TARGET_LIB: 'LIB' }, cmds: [
        { cmd: 'cl -v "RUNSQLSTM SRCSTMF(x)"', status: 'success', updated: '2026-12-14T10:01:00', started: '2026-12-14T10:00:30', 'exit-code': 0, stdout: 'S', stderr: '', joblog: 'J' },
      ] },
    ] },
    { level: 2, sources: [
      { source: 'lib/qrpglesrc/a.rpgle.pgm', hash: 'h2', status: 'failed', cmds: [
        { cmd: 'CRTBNDRPG A', status: 'success', updated: 't', 'change-history': [{ type: 'cmd-change', original: 'CRTBNDRPG X' }] },
        { cmd: 'CHGOBJOWN A', status: 'failed', updated: 't', stderr: 'E', ignore: false },
        { cmd: 'DLTSPLF', status: 'new', ignore: true },
      ] },
      { source: 'lib/qrpglesrc/b.rpgle.pgm', ignore: true, cmds: [{ cmd: 'CRTBNDRPG B', status: 'success' }] },
    ] },
  ],
});


suite('Build list: rerun build from the start', () => {

  test('reset_for_rebuild: every command new without output, no source status', () => {
    const list = reset_for_rebuild(built());
    const sources = list.compiles.flatMap(level => level.sources);

    for (const source of sources) {
      assert.ok(!('status' in source), `${source.source}: no status`);
      for (const cmd of source.cmds) {
        assert.strictEqual(cmd.status, 'new');
        for (const field of ['updated', 'started', 'exit-code', 'stdout', 'stderr', 'joblog'])
          assert.ok(!(field in cmd), `${cmd.cmd}: no ${field}`);
      }
    }
  });

  test('reset_for_rebuild: unchecked sources and commands, edits, variables, hashes, git and package stay', () => {
    const list = reset_for_rebuild(built());
    const a = list.compiles[1].sources[0];
    const b = list.compiles[1].sources[1];

    assert.strictEqual(b.ignore, true);
    assert.strictEqual(a.cmds[2].ignore, true);
    assert.strictEqual(a.cmds[1].ignore, false);
    assert.deepStrictEqual(a.cmds[0]['change-history'], [{ type: 'cmd-change', original: 'CRTBNDRPG X' }]);
    assert.strictEqual(a.hash, 'h2');
    assert.deepStrictEqual(list.compiles[0].sources[0].variables, { TARGET_LIB: 'LIB' });
    assert.deepStrictEqual(list.git, { branch: 'main', commit: 'abc' });
    assert.deepStrictEqual(list.package, { name: 'T-1' });
    assert.strictEqual(list.timestamp, '2026-12-14 10:00:00');
  });

  test('reset_for_rebuild: the deployment and the branch library error of the previous run are removed', () => {
    const list = reset_for_rebuild(built());
    assert.deepStrictEqual(list.custom_data, { json: { note: 'kept' } });
    assert.deepStrictEqual(list.build_context, { mode: 'branch', branch: 'feature/T-1', ticket: 'T1', libs: ['T1LIB'] });
  });

  test('reset_for_rebuild: the given list is not changed; no list stays no list', () => {
    const original = built();
    const copy = JSON.parse(JSON.stringify(original));
    reset_for_rebuild(original);
    assert.deepStrictEqual(original, copy);

    assert.strictEqual(reset_for_rebuild(undefined), null);
    assert.deepStrictEqual(reset_for_rebuild({ compiles: 'broken' }), { compiles: 'broken' });
  });

  test('has_run and has_succeeded', () => {
    assert.ok(has_run(built()));
    assert.ok(!has_run(reset_for_rebuild(built())));
    assert.ok(!has_run({ compiles: [{ level: 1, sources: [{ source: 'x', cmds: [{ cmd: 'c' }] }] }] }), 'no status: not run');

    assert.ok(has_succeeded(built()));
    assert.ok(!has_succeeded(reset_for_rebuild(built())));
    const only_unchecked = { compiles: [{ level: 1, sources: [{ source: 'x', ignore: true, cmds: [{ cmd: 'c', status: 'success' }] }] }] };
    assert.ok(!has_succeeded(only_unchecked), 'an unchecked source is not built anyway');
    assert.ok(has_run(only_unchecked));
  });

  test('rebuild_summary: built sources, succeeded commands that run again, SQL scripts, hashes', () => {
    assert.deepStrictEqual(rebuild_summary(built()), {
      sources: ['lib/qsqlsrc/t.sqltable.file', 'lib/qrpglesrc/a.rpgle.pgm'],
      succeeded_cmds: 2,
      runs_sql: true,
      hashes: { 'lib/qsqlsrc/t.sqltable.file': 'h1', 'lib/qrpglesrc/a.rpgle.pgm': 'h2' },
    });

    const without_sql = built();
    without_sql.compiles[0].sources[0].cmds[0].status = 'failed';
    assert.strictEqual(rebuild_summary(without_sql).runs_sql, false, 'only succeeded SQL scripts run again');
    assert.deepStrictEqual(rebuild_summary(undefined), { sources: [], succeeded_cmds: 0, runs_sql: false, hashes: {} });
  });

  test('unchecked_of: the unchecked sources and commands as the build summary sends them', () => {
    assert.deepStrictEqual(unchecked_of(built()), {
      ignore_sources: ['lib/qrpglesrc/b.rpgle.pgm'],
      ignore_sources_cmd: { 'lib/qrpglesrc/a.rpgle.pgm': ['DLTSPLF'] },
    });
  });
});

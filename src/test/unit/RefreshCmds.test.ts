import assert from 'assert';
import { canonical_json, cmds_text, config_stamp, edit_baseline, merge_refreshed_cmds } from '../../extension/obi/compile_list/modules/refresh_cmds';
import { CompileCmd, CompileList } from '../../shared/CompileList';


const TBL = 'lib/qsqlsrc/t.sqltable.file';
const SRV = 'lib/qrpglesrc/srv.rpgle.srvpgm';
const PGM = 'lib/qrpglesrc/pgm.rpgle.pgm';
const OTHER = 'lib/qrpglesrc/other.rpgle.pgm';

/** PGM uses SRV, SRV uses TBL; OTHER is on its own */
const DEPENDENCIES = { [PGM]: [SRV], [SRV]: [TBL] };

const ok = (cmd: string, extra: Partial<CompileCmd> = {}): CompileCmd => ({ cmd, status: 'success', joblog: 'J', ...extra });

const built = (): CompileList => ({
  compiles: [
    { level: 1, sources: [{ source: TBL, status: 'success', hash: 'h', variables: { TGTRLS: 'V7R4M0' }, cmds: [ok('RUNSQLSTM T')] }] },
    { level: 2, sources: [{ source: SRV, status: 'success', cmds: [ok('CRTRPGMOD SRV TGTRLS(V7R4M0)'), ok('CRTSRVPGM SRV')] }] },
    { level: 3, sources: [
      { source: PGM, status: 'success', cmds: [ok('CRTBNDRPG PGM')] },
      { source: OTHER, cmds: [{ cmd: 'CRTBNDRPG OTHER', status: 'new', ignore: true }] },
    ] },
  ],
});

/** What the configuration generates: SRV with a new TGTRLS, the rest as before */
const fresh = () => ({
  [TBL]: { cmds: [{ cmd: 'RUNSQLSTM T' }], variables: { TGTRLS: 'V7R5M0' } },
  [SRV]: { cmds: [{ cmd: 'CRTRPGMOD SRV TGTRLS(V7R5M0)', properties: { X: 1 } }, { cmd: 'CRTSRVPGM SRV' }] },
  [PGM]: { cmds: [{ cmd: 'CRTBNDRPG PGM' }] },
  [OTHER]: { cmds: [{ cmd: 'CRTBNDRPG OTHER' }] },
});

const source = (list: CompileList, name: string) => list.compiles.flatMap(level => level.sources).find(entry => entry.source === name)!;


suite('Build list: update the commands from the configuration', () => {

  test('a changed command is new without output; the same text keeps status and output', () => {
    const result = merge_refreshed_cmds(built(), fresh(), DEPENDENCIES, false, 'T');
    const srv = source(result.compile_list, SRV);

    assert.deepStrictEqual(srv.cmds, [
      { cmd: 'CRTRPGMOD SRV TGTRLS(V7R5M0)', status: 'new', properties: { X: 1 } },
      ok('CRTSRVPGM SRV'),
    ]);
    assert.ok(!('status' in srv));
    assert.deepStrictEqual(result.changed_sources, [SRV]);
    assert.strictEqual(result.changed_cmds, 1);
    assert.deepStrictEqual(source(result.compile_list, TBL).cmds, [ok('RUNSQLSTM T')]);
  });

  test('successful dependents of a changed source are built again, with their commands and output; others stay', () => {
    const result = merge_refreshed_cmds(built(), fresh(), DEPENDENCIES, false, 'T');
    const pgm = source(result.compile_list, PGM);

    assert.deepStrictEqual(result.reset, [SRV, PGM]);
    assert.deepStrictEqual(pgm.cmds, [ok('CRTBNDRPG PGM', { status: 'new' })]);
    assert.ok(!('status' in pgm));
    assert.strictEqual(source(result.compile_list, TBL).status, 'success', 'a dependency is not reset');
    assert.strictEqual(source(result.compile_list, TBL).hash, 'h');
  });

  test('variables are replaced; levels, other sources and the given list stay', () => {
    const original = built();
    const copy = JSON.parse(JSON.stringify(original));
    const result = merge_refreshed_cmds(original, fresh(), DEPENDENCIES, false, 'T');

    assert.deepStrictEqual(source(result.compile_list, TBL).variables, { TGTRLS: 'V7R5M0' });
    assert.deepStrictEqual(result.compile_list.compiles.map(level => level.sources.map(entry => entry.source)), [[TBL], [SRV], [PGM, OTHER]]);
    assert.deepStrictEqual(original, copy);
  });

  test('nothing changed: nothing is reset', () => {
    const same = fresh();
    same[SRV].cmds[0].cmd = 'CRTRPGMOD SRV TGTRLS(V7R4M0)';
    const result = merge_refreshed_cmds(built(), same, DEPENDENCIES, false, 'T');
    assert.deepStrictEqual([result.changed_sources, result.reset, result.changed_cmds], [[], [], 0]);
  });

  test('more or fewer commands count as changes; the unchecked mark of a changed command is dropped', () => {
    const changed = fresh();
    changed[SRV].cmds = [{ cmd: 'CRTRPGMOD SRV TGTRLS(V7R4M0)' }];                       // one command less
    changed[OTHER].cmds = [{ cmd: 'CRTBNDRPG OTHER DBGVIEW(*ALL)' }, { cmd: 'CHGOBJOWN OTHER' }];
    const result = merge_refreshed_cmds(built(), changed, DEPENDENCIES, false, 'T');

    assert.strictEqual(source(result.compile_list, SRV).cmds!.length, 1);
    assert.deepStrictEqual(result.changed_sources, [SRV, OTHER]);
    assert.strictEqual(result.changed_cmds, 3);
    assert.strictEqual(result.ignore_dropped, 1);
    assert.ok(!('ignore' in source(result.compile_list, OTHER).cmds![0]));
  });

  test('a source without commands now, or that couldn\'t be generated, is left as it is', () => {
    const changed: Record<string, { cmds: { cmd: string }[] }> = fresh();
    changed[PGM].cmds = [];
    delete changed[OTHER];
    const result = merge_refreshed_cmds(built(), changed, DEPENDENCIES, false, 'T');

    assert.deepStrictEqual(result.no_cmds, [PGM]);
    assert.deepStrictEqual(result.missing, [OTHER]);
    assert.deepStrictEqual(source(result.compile_list, OTHER).cmds, built().compiles[2].sources[1].cmds);
  });

  suite('edited commands', () => {

    const edited = (): CompileList => {
      const list = built();
      list.compiles[1].sources[0].cmds![0] = ok('CRTRPGMOD SRV TGTRLS(V7R4M0) DBGVIEW(*ALL)', {
        'change-history': [{ type: 'cmd-change', original: 'CRTRPGMOD SRV TGTRLS(V7R4M0)', user: 'u', timestamp: 't' }],
      });
      return list;
    };

    test('edit_baseline: the text before the first edit since the last update', () => {
      assert.strictEqual(edit_baseline({ cmd: 'x' }), undefined);
      assert.strictEqual(edit_baseline(edited().compiles[1].sources[0].cmds![0]), 'CRTRPGMOD SRV TGTRLS(V7R4M0)');
      const history = [
        { type: 'cmd-change', original: 'A' }, { type: 'cmd-change', original: 'B' },
        { type: 'cmd-refresh', original: 'C' },
        { type: 'cmd-change', original: 'D' }, { type: 'cmd-change', original: 'E' },
      ];
      assert.strictEqual(edit_baseline({ cmd: 'F', 'change-history': history }), 'D');
      assert.strictEqual(edit_baseline({ cmd: 'D', 'change-history': history.slice(0, 3) }), undefined, 'not edited since the update');
    });

    test('an edit stays while the configuration still generates the text it was edited from', () => {
      const same = fresh();
      same[SRV].cmds[0].cmd = 'CRTRPGMOD SRV TGTRLS(V7R4M0)';
      const result = merge_refreshed_cmds(edited(), same, DEPENDENCIES, false, 'T');
      assert.deepStrictEqual(result.changed_sources, []);
      assert.deepStrictEqual(source(result.compile_list, SRV).cmds![0], edited().compiles[1].sources[0].cmds![0]);
    });

    test('the configuration changed the edited command: not updated by default', () => {
      const result = merge_refreshed_cmds(edited(), fresh(), DEPENDENCIES, false, 'T');
      assert.deepStrictEqual(result.edited_skipped, [SRV]);
      assert.deepStrictEqual(result.changed_sources, []);
      assert.deepStrictEqual(source(result.compile_list, SRV).cmds, edited().compiles[1].sources[0].cmds);
    });

    test('with update_edited the edit is replaced, and its history says so', () => {
      const result = merge_refreshed_cmds(edited(), fresh(), DEPENDENCIES, true, 'T');
      const cmd = source(result.compile_list, SRV).cmds![0];
      assert.strictEqual(cmd.cmd, 'CRTRPGMOD SRV TGTRLS(V7R5M0)');
      assert.deepStrictEqual((cmd['change-history'] as unknown[]).at(-1), { type: 'cmd-refresh', original: 'CRTRPGMOD SRV TGTRLS(V7R4M0) DBGVIEW(*ALL)', timestamp: 'T' });
      assert.strictEqual(edit_baseline(cmd), undefined);
      assert.deepStrictEqual(result.changed_sources, [SRV]);
    });

    test('another command of an edited source changes: updated, the edit stays', () => {
      const changed = fresh();
      changed[SRV].cmds[0].cmd = 'CRTRPGMOD SRV TGTRLS(V7R4M0)';
      changed[SRV].cmds[1].cmd = 'CRTSRVPGM SRV EXPORT(*ALL)';
      const result = merge_refreshed_cmds(edited(), changed, DEPENDENCIES, false, 'T');
      assert.deepStrictEqual(result.edited_skipped, []);
      assert.deepStrictEqual(source(result.compile_list, SRV).cmds!.map(cmd => cmd.cmd), ['CRTRPGMOD SRV TGTRLS(V7R4M0) DBGVIEW(*ALL)', 'CRTSRVPGM SRV EXPORT(*ALL)']);
    });
  });

  test('config_stamp: the same values in another key order give the same stamp', () => {
    assert.strictEqual(canonical_json({ b: [1, { d: 1, c: 2 }], a: 'x', u: undefined }), '{"a":"x","b":[1,{"c":2,"d":1}]}');
    assert.strictEqual(config_stamp({ a: 1, b: { c: 2, d: 3 } }), config_stamp({ b: { d: 3, c: 2 }, a: 1 }));
    assert.notStrictEqual(config_stamp({ a: 1 }), config_stamp({ a: 2 }));
  });

  test('cmds_text: the commands of the given sources, for the diff', () => {
    assert.strictEqual(cmds_text(built(), [SRV, TBL]), `# ${TBL}\n1. RUNSQLSTM T\n\n# ${SRV}\n1. CRTRPGMOD SRV TGTRLS(V7R4M0)\n2. CRTSRVPGM SRV\n`);
  });
});

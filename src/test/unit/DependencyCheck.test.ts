import assert from 'assert';
import {
  DependencyFinding, check_dependencies, find_cycles, finding_range, locate_dependency_json, missing_names,
  remove_entry, remove_sources, replace_source
} from '../../extension/obi/compile_list/modules/dependency_check';


const TYPES = ['pgm', 'file', 'srvpgm', 'module', 'cpy'];
const PGM = 'lib/qrpglesrc/pgm.rpgle.pgm';
const SRV = 'lib/qrpglesrc/srv.rpgle.srvpgm';
const TBL = 'lib/qsqlsrc/t.sqltable.file';
const CPY = 'lib/qrpglesrc/h.rpgle.cpy';
const FILES = [PGM, SRV, TBL, CPY, 'lib/qrpglesrc/readme.txt', 'other/qsqlsrc/moved.sqltable.file'];

const codes = (findings: DependencyFinding[]) => findings.map(f => `${f.code}:${f.key}${f.index === undefined ? '' : `[${f.index}]`}`);


suite('dependency_check: findings', () => {

  test('a correct list has no findings', () => {
    assert.deepStrictEqual(check_dependencies({ [PGM]: [SRV, TBL], [SRV]: [CPY] }, FILES, TYPES), []);
    assert.deepStrictEqual(check_dependencies({}, FILES, TYPES), []);
  });

  test('a key that is no source', () => {
    const findings = check_dependencies({ 'lib/qrpglesrc/gone.rpgle.pgm': [SRV] }, FILES, TYPES);
    assert.deepStrictEqual(codes(findings), ['missing-object:lib/qrpglesrc/gone.rpgle.pgm']);
    assert.strictEqual(findings[0].severity, 'error');
    assert.deepStrictEqual(findings[0].replacements, []);
  });

  test('an entry that is no source', () => {
    const findings = check_dependencies({ [PGM]: [SRV, 'lib/qsqlsrc/gone.sqltable.file'] }, FILES, TYPES);
    assert.deepStrictEqual(codes(findings), [`missing-dependency:${PGM}[1]`]);
    assert.strictEqual(findings[0].name, 'lib/qsqlsrc/gone.sqltable.file');
  });

  test('a missing source with one file of the same name elsewhere is offered as replacement', () => {
    const findings = check_dependencies({ [PGM]: ['lib/qsqlsrc/moved.sqltable.file'] }, FILES, TYPES);
    assert.deepStrictEqual(findings[0].replacements, ['other/qsqlsrc/moved.sqltable.file']);
  });

  test('two files of the same name elsewhere: no replacement', () => {
    const findings = check_dependencies({ [PGM]: ['x/qsqlsrc/t.sqltable.file'] }, [...FILES, 'y/qsqlsrc/t.sqltable.file'], TYPES);
    assert.deepStrictEqual(findings[0].replacements, []);
  });

  test('upper/lower case: an error with the real name', () => {
    const findings = check_dependencies({ [PGM.toUpperCase()]: [SRV.toUpperCase()] }, FILES, TYPES);
    assert.deepStrictEqual(codes(findings), [`case:${PGM.toUpperCase()}`, `case:${PGM.toUpperCase()}[0]`]);
    assert.deepStrictEqual(findings.map(f => f.replacements), [[PGM], [SRV]]);
    assert.ok(findings.every(f => f.severity === 'error'));
  });

  test('a source that depends on itself', () => {
    assert.deepStrictEqual(codes(check_dependencies({ [PGM]: [PGM, SRV] }, FILES, TYPES)), [`self:${PGM}[0]`]);
  });

  test('an entry twice in one list: the second one', () => {
    const findings = check_dependencies({ [PGM]: [SRV, TBL, SRV] }, FILES, TYPES);
    assert.deepStrictEqual(codes(findings), [`duplicate:${PGM}[2]`]);
    assert.strictEqual(findings[0].severity, 'warning');
  });

  test('a type that is not in supported-object-types', () => {
    const findings = check_dependencies({ [PGM]: ['lib/qrpglesrc/readme.txt'] }, FILES, TYPES);
    assert.deepStrictEqual(codes(findings), [`unsupported-type:${PGM}[0]`]);
    assert.strictEqual(findings[0].severity, 'warning');
  });

  test('values that aren\'t strings or lists are left to the JSON schema', () => {
    assert.deepStrictEqual(check_dependencies({ [PGM]: 'x', [SRV]: [1, null, CPY] }, FILES, TYPES), []);
  });

  test('every cycle is reported, once', () => {
    const findings = check_dependencies({ [PGM]: [SRV], [SRV]: [PGM], [TBL]: [CPY], [CPY]: [TBL], 'x/y/a.rpgle.pgm': [] }, FILES, TYPES)
      .filter(f => f.code === 'cycle');
    assert.deepStrictEqual(findings.map(f => f.cycle), [[PGM, SRV, PGM], [TBL, CPY, TBL]]);
    assert.ok(findings.every(f => f.severity === 'error'));
  });
});


suite('dependency_check: cycles', () => {

  test('a longer cycle starts at its first key and is the shortest way back', () => {
    // a → b → c → a, and c → b
    assert.deepStrictEqual(find_cycles({ a: ['b'], b: ['c'], c: ['a', 'b'] }), [['a', 'b', 'c', 'a']]);
  });

  test('a source that depends on itself is no cycle here (own finding)', () => {
    assert.deepStrictEqual(find_cycles({ a: ['a'] }), []);
  });

  test('a chain without a way back is no cycle', () => {
    assert.deepStrictEqual(find_cycles({ a: ['b'], b: ['c'] }), []);
  });

  test('a long chain does not overflow the stack', () => {
    const chain: Record<string, string[]> = {};
    for (let i = 0; i < 20000; i++)
      chain[`n${i}`] = [`n${i + 1}`];
    chain['n20000'] = ['n0'];
    const cycles = find_cycles(chain);
    assert.strictEqual(cycles.length, 1);
    assert.strictEqual(cycles[0].length, 20002);
  });
});


suite('dependency_check: positions in the text', () => {

  test('keys and entries with their quotes', () => {
    const text = `{\n  "${PGM}": [\n    "${SRV}",\n    "${TBL}"\n  ],\n  "${SRV}": []\n}\n`;
    const locations = locate_dependency_json(text);
    assert.ok(locations);
    assert.deepStrictEqual(locations.map(l => l.key), [PGM, SRV]);
    const slice = (r: { start: number; end: number } | undefined) => r ? text.slice(r.start, r.end) : undefined;
    assert.strictEqual(slice(locations[0].range), `"${PGM}"`);
    assert.strictEqual(slice(locations[0].entries[1]), `"${TBL}"`);
    assert.strictEqual(slice(finding_range(locations, { code: 'self', severity: 'warning', key: PGM, index: 0, name: SRV, replacements: [] })), `"${SRV}"`);
    assert.strictEqual(slice(finding_range(locations, { code: 'missing-object', severity: 'error', key: SRV, name: SRV, replacements: [] })), `"${SRV}"`);
  });

  test('escaped quotes, other values and an empty object', () => {
    const text = '{"a\\"b": [1, {"x": [true]}, "c"], "d": null}';
    const locations = locate_dependency_json(text);
    assert.ok(locations);
    assert.strictEqual(locations[0].key, 'a"b');
    assert.strictEqual(locations[0].entries[0], undefined);
    assert.strictEqual(locations[0].entries[1], undefined);
    assert.strictEqual(text.slice(locations[0].entries[2]?.start, locations[0].entries[2]?.end), '"c"');
    assert.deepStrictEqual(locate_dependency_json(' {} '), []);
  });

  test('broken JSON or another shape: undefined', () => {
    assert.strictEqual(locate_dependency_json('{"a": ['), undefined);
    assert.strictEqual(locate_dependency_json('[]'), undefined);
    assert.strictEqual(locate_dependency_json('{"a": []} x'), undefined);
    assert.strictEqual(locate_dependency_json(''), undefined);
  });
});


suite('dependency_check: fixes', () => {

  test('remove an entry by position', () => {
    const input = { [PGM]: [SRV, TBL, SRV] };
    assert.deepStrictEqual(remove_entry(input, PGM, 2), { [PGM]: [SRV, TBL] });
    assert.deepStrictEqual(input, { [PGM]: [SRV, TBL, SRV] });
  });

  test('remove sources: their lists and every reference', () => {
    const input = { [PGM]: [SRV, TBL], [SRV]: [CPY], [TBL]: [] };
    assert.deepStrictEqual(remove_sources(input, [SRV, TBL]), { [PGM]: [] });
    assert.deepStrictEqual(input, { [PGM]: [SRV, TBL], [SRV]: [CPY], [TBL]: [] });
  });

  test('replace everywhere; lists of the same key are joined, entries listed once', () => {
    const old_name = 'lib/qsqlsrc/old.sqltable.file';
    const input = { [old_name]: [CPY], [TBL]: [SRV], [PGM]: [old_name, TBL] };
    assert.deepStrictEqual(replace_source(input, old_name, TBL), { [TBL]: [CPY, SRV], [PGM]: [TBL] });
  });

  test('missing names, each once', () => {
    const findings = check_dependencies({ 'a/b/gone.pgm': ['a/b/x.file'], [PGM]: ['a/b/x.file'] }, FILES, TYPES);
    assert.deepStrictEqual(missing_names(findings), ['a/b/gone.pgm', 'a/b/x.file']);
  });
});

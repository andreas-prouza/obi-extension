import assert from 'assert';
import { DependencyGraph } from '../../extension/obi/compile_list/modules/dependency_graph';
import { build_reasons } from '../../extension/obi/compile_list/modules/build_reasons';


// cpy ← srv ← pgm, cpy ← pgm2 ← pgm3; tbl ← pgm3
const CPY = 'l/f/h.rpgle.cpy';
const SRV = 'l/f/srv.rpgle.srvpgm';
const PGM = 'l/f/pgm.rpgle.pgm';
const PGM2 = 'l/f/pgm2.rpgle.pgm';
const PGM3 = 'l/f/pgm3.rpgle.pgm';
const TBL = 'l/q/t.sqltable.file';
const DEPENDS_ON = { [SRV]: [CPY], [PGM]: [SRV], [PGM2]: [CPY], [PGM3]: [PGM2, TBL] };

const list = (levels: [number, string[]][], extra: Record<string, unknown> = {}) =>
  ({ compiles: levels.map(([level, sources]) => ({ level, sources: sources.map(source => ({ source })) })), ...extra });


suite('Build reasons', () => {

  test('DependencyGraph.reasons: the first parent found, only through the build', () => {
    const graph = new DependencyGraph(DEPENDS_ON, () => true);
    const parents = graph.reasons([CPY], new Set([SRV, PGM, PGM2, PGM3]));
    assert.deepStrictEqual(Object.fromEntries(parents), { [SRV]: CPY, [PGM2]: CPY, [PGM]: SRV, [PGM3]: PGM2 });

    // PGM2 not in the build: PGM3 isn't reached through it
    assert.deepStrictEqual(Object.fromEntries(graph.reasons([CPY], new Set([SRV, PGM, PGM3]))), { [SRV]: CPY, [PGM]: SRV });
  });

  test('the shorter of two paths wins', () => {
    // a ← b ← c ← d and a ← d
    const graph = new DependencyGraph({ b: ['a'], c: ['b'], d: ['c', 'a'] }, () => true);
    assert.strictEqual(graph.reasons(['a'], new Set(['b', 'c', 'd'])).get('d'), 'a');
  });

  test('changed, new and dependents with their chain', () => {
    const reasons = build_reasons(list([[1, [CPY, TBL]], [2, [SRV, PGM2]], [3, [PGM, PGM3]]]),
      { new_objects: [TBL], changed_sources: [CPY], dependents: [SRV, PGM2, PGM, PGM3] }, DEPENDS_ON);
    assert.deepStrictEqual(reasons.get(CPY), { kind: 'changed' });
    assert.deepStrictEqual(reasons.get(TBL), { kind: 'new' });
    assert.deepStrictEqual(reasons.get(PGM), { kind: 'dependent', chain: [PGM, SRV, CPY], root_kind: 'changed' });
    // Directly from TBL (new) is shorter than through PGM2 from CPY
    assert.deepStrictEqual(reasons.get(PGM3), { kind: 'dependent', chain: [PGM3, TBL], root_kind: 'new' });
    assert.deepStrictEqual(reasons.get(PGM2), { kind: 'dependent', chain: [PGM2, CPY], root_kind: 'changed' });
  });

  test('a package build: its sources are package sources', () => {
    const reasons = build_reasons(list([[1, [CPY]], [2, [SRV]]], { package: { name: 'release-1' } }),
      { new_objects: [], changed_sources: [CPY], dependents: [SRV] }, DEPENDS_ON);
    assert.deepStrictEqual(reasons.get(CPY), { kind: 'package', package_name: 'release-1' });
    assert.deepStrictEqual(reasons.get(SRV), { kind: 'dependent', chain: [SRV, CPY], root_kind: 'package' });
  });

  test('level 0: copybooks with the built objects that include them', () => {
    const reasons = build_reasons(list([[0, [CPY]], [1, [SRV]], [2, [PGM]]]),
      { new_objects: [], changed_sources: [SRV], dependents: [PGM] }, DEPENDS_ON);
    assert.deepStrictEqual(reasons.get(CPY), { kind: 'copybook', users: [SRV, PGM] });
    // The level-0 copybook pulls in nothing
    assert.deepStrictEqual(reasons.get(SRV), { kind: 'changed' });
  });

  test('dependency.json changed since: dependent without chain; a source added by hand and what it pulls in', () => {
    const reasons = build_reasons(list([[1, [CPY, TBL]], [2, [PGM3]]]),
      { new_objects: [], changed_sources: [CPY], dependents: [PGM3] }, { });
    assert.deepStrictEqual(reasons.get(PGM3), { kind: 'dependent-unknown' });
    assert.deepStrictEqual(reasons.get(TBL), { kind: 'added' });

    const added = build_reasons(list([[1, [CPY, TBL]], [2, [PGM3]]]), { new_objects: [], changed_sources: [CPY], dependents: [] }, DEPENDS_ON);
    assert.deepStrictEqual(added.get(TBL), { kind: 'added' });
    assert.deepStrictEqual(added.get(PGM3), { kind: 'dependent', chain: [PGM3, TBL], root_kind: 'added' });
  });

  test('without the changed lists: dependents only if dependency.json explains them', () => {
    const reasons = build_reasons(list([[1, [CPY]], [2, [SRV]]]), undefined, DEPENDS_ON);
    assert.deepStrictEqual(reasons.get(CPY), { kind: 'added' });
    assert.deepStrictEqual(reasons.get(SRV), { kind: 'dependent', chain: [SRV, CPY], root_kind: 'added' });
  });

  test('broken input gives no reasons', () => {
    assert.strictEqual(build_reasons(undefined, undefined, {}).size, 0);
    assert.strictEqual(build_reasons({ compiles: [null, { level: 1, sources: [null, { source: 3 }] }] }, undefined, {}).size, 0);
  });
});

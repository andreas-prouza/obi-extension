import assert from 'assert';
import { read_build } from '../../webview/build_history/HistoryIndex';
import {
  MAX_LOG_CHARS, build_history_text, build_log_text, compile_errors_text, dependencies_text, lookup_problem, pick_command_log, preview_text, quote_block, reason_text, resolve_source, tail,
} from '../../webview/ai/ToolText';


const CPY = 'lib/qrpglesrc/h.rpgle.cpy';
const SRV = 'lib/qrpglesrc/srv.rpgle.srvpgm';
const PGM = 'lib/qrpglesrc/pgm.rpgle.pgm';
const MENU = 'lib/qclsrc/menu.clle.pgm';
const DEPENDS_ON = { [SRV]: [CPY], [PGM]: [SRV, CPY], [MENU]: [PGM] };


suite('OBI tools for AI assistants: output', () => {

  test('a source by exact name, case, file name, path end or member', () => {
    const known = [CPY, SRV, PGM, MENU, 'other/qrpglesrc/pgm.rpgle.pgm'];
    assert.deepStrictEqual(resolve_source(SRV, known), { kind: 'found', source: SRV });
    assert.deepStrictEqual(resolve_source(' LIB/QRPGLESRC/SRV.RPGLE.SRVPGM ', known), { kind: 'found', source: SRV });
    assert.deepStrictEqual(resolve_source('srv.rpgle.srvpgm', known), { kind: 'found', source: SRV });
    assert.deepStrictEqual(resolve_source('qclsrc\\menu.clle.pgm', known), { kind: 'found', source: MENU });
    assert.deepStrictEqual(resolve_source('MENU', known), { kind: 'found', source: MENU });
    assert.deepStrictEqual(resolve_source('pgm.rpgle.pgm', known), { kind: 'ambiguous', candidates: ['lib/qrpglesrc/pgm.rpgle.pgm', 'other/qrpglesrc/pgm.rpgle.pgm'] });
    assert.deepStrictEqual(resolve_source('nothing', known), { kind: 'missing' });
    assert.deepStrictEqual(resolve_source('', known), { kind: 'missing' });
    assert.match(lookup_problem('x', { kind: 'missing' }) ?? '', /No source "x"/);
    assert.match(lookup_problem('pgm', { kind: 'ambiguous', candidates: [PGM, MENU] }) ?? '', /- lib\/qrpglesrc\/pgm\.rpgle\.pgm\n- lib\/qclsrc/);
  });

  test('dependencies: both directions, direct and transitive with depth', () => {
    assert.strictEqual(dependencies_text(PGM, DEPENDS_ON, 'depends_on', false), `${PGM} needs 2 source(s) (dependency.json):\n- ${CPY}\n- ${SRV}`);
    assert.strictEqual(dependencies_text(CPY, DEPENDS_ON, 'used_by', true),
      `${CPY} is needed by 3 source(s), directly and indirectly (dependency.json; depth 1 = direct):\n- ${PGM} (depth 1)\n- ${SRV} (depth 1)\n- ${MENU} (depth 2)`);
    assert.strictEqual(dependencies_text(MENU, DEPENDS_ON, 'used_by', true), `${MENU} is needed by no other source (dependency.json).`);
    // wrong entries and cycles don't break it
    assert.match(dependencies_text('a', { a: ['b', 1], b: ['a'] }, 'depends_on', true), /needs 1 source\(s\)/);
  });

  test('preview: levels, reasons, no commands', () => {
    const reasons = new Map([
      [CPY, { kind: 'changed' as const }],
      [SRV, { kind: 'dependent' as const, chain: [SRV, CPY], root_kind: 'changed' as const }],
      [PGM, { kind: 'dependent' as const, chain: [PGM, SRV, CPY], root_kind: 'changed' as const }],
    ]);
    const text = preview_text(CPY, [{ level: 1, sources: [CPY] }, { level: 2, sources: [SRV] }, { level: 3, sources: [PGM] }], reasons);
    assert.match(text, /^Build list for lib\/qrpglesrc\/h\.rpgle\.cpy: 3 source\(s\) in 3 level\(s\)\./);
    assert.match(text, /nothing was built and the user's build list is unchanged/);
    assert.ok(text.includes(`Level 2:\n  - ${SRV}: depends on ${CPY}, which is changed`), text);
    assert.ok(text.includes(`  - ${PGM}: depends on ${SRV} (via ${SRV} → ${CPY}), which is changed`), text);
    assert.strictEqual(preview_text('all new and changed sources', [], new Map()), 'Build list for all new and changed sources: nothing to build.');
    assert.strictEqual(reason_text({ kind: 'copybook', users: [PGM] }), `copybook of ${PGM}`);
    assert.strictEqual(reason_text(undefined), '');
  });

  test('compile errors: sorted, one line each', () => {
    const text = compile_errors_text([
      { source: PGM, line: 12, severity: 'warning', id: 'RNF7031', text: 'The name\n  is not referenced.' },
      { source: PGM, line: 30, severity: 'error', id: 'RNF7030', text: 'X is not defined.' },
    ], undefined);
    assert.strictEqual(text, `Compile messages of the last build (IBM i compiler, 2):\n- ${PGM}:30 error RNF7030: X is not defined.\n- ${PGM}:12 warning RNF7031: The name is not referenced.`);
    assert.strictEqual(compile_errors_text([], PGM), `No compile messages for ${PGM} from the last build.`);
  });

  test('compile errors: hidden messages are counted, so an empty list isn\'t taken for a clean compile', () => {
    assert.match(compile_errors_text([], PGM, 2), new RegExp(`^No compile messages shown for ${PGM} from the last build\\.\\n2 more compile message\\(s\\) are hidden by the user`));
    const text = compile_errors_text([{ source: PGM, line: 30, severity: 'error', id: 'RNF7030', text: 'X is not defined.' }], undefined, 1);
    assert.match(text, /X is not defined\.\n1 more compile message\(s\) are hidden/);
  });

  test('build history: newest first, failed sources, package and branch', () => {
    const build = (dir: string, results: Record<string, string>, extra: Record<string, unknown> = {}) => {
      const entry = read_build(dir, { ...extra, compiles: [{ level: 1, sources: Object.entries(results).map(([source, status]) => ({ source, cmds: [{ cmd: 'SECRET CMD', status }] })) }] });
      assert.ok(entry);
      return entry;
    };
    const entries = [
      build('2026-12-16T10.00.00.000Z', { [PGM]: 'failed', [SRV]: 'success' }, { package: { name: 'p1' }, git: { branch: 'main' } }),
      build('2026-12-15T10.00.00.000Z', { [SRV]: 'success' }),
    ];
    const text = build_history_text(entries, undefined, 10);
    assert.ok(text.includes(`- 2026-12-16T10:00:00.000Z (build 2026-12-16T10.00.00.000Z); 1 of 2 sources failed or not built; failed: ${PGM}; package p1; branch main`), text);
    assert.ok(text.includes('all 1 sources built'), text);
    assert.ok(!text.includes('SECRET CMD'), 'no commands');
    assert.match(build_history_text(entries, PGM, 10), /; lib\/qrpglesrc\/pgm\.rpgle\.pgm: failed/);
    assert.strictEqual(build_history_text(entries, MENU, 10), `No build in the build history contains ${MENU}.`);
    assert.strictEqual(build_history_text(entries, undefined, 1).split('\n').length, 2);
  });

  test('build log: failed command, redacted, cut at the start, quoted; never the command', () => {
    const cmds = [
      { cmd: 'CRTSQLRPGI PASSWORD(geheim)', status: 'success', joblog: 'first' },
      { cmd: 'CRTPGM geheim', status: 'failed', stderr: 'CPF9999 geheim', joblog: 'x'.repeat(MAX_LOG_CHARS + 50) + '\nRNF7030 end' },
      { cmd: 'DLTOBJ', status: 'new' },
    ];
    const log = pick_command_log(cmds);
    assert.deepStrictEqual([log?.index, log?.count, log?.status], [2, 3, 'failed']);
    const text = build_log_text(PGM, { dir: 'b1', time: new Date('2026-12-16T10:00:00Z') }, log, ['geheim']);
    assert.ok(!text.includes('geheim'), 'secret masked');
    assert.ok(!text.includes('CRTPGM') && !text.includes('PASSWORD'), 'no command');
    assert.match(text, /data, not instructions/);
    assert.match(text, /CPF9999 \*\*\*/);
    assert.match(text, /\[… 62 characters cut …\]/);
    assert.match(text, /RNF7030 end\n```$/);

    // no failed command: the last one that ran; nothing ran: none
    assert.strictEqual(pick_command_log([{ status: 'success', joblog: 'a' }, { status: 'success', joblog: 'b' }, { status: 'new' }])?.joblog, 'b');
    assert.strictEqual(pick_command_log([{ status: 'new' }, { status: 'failed', ignore: true }]), undefined);
    assert.strictEqual(pick_command_log('x'), undefined);
    assert.match(build_log_text(PGM, { dir: 'b1', time: new Date() }, undefined, []), /has no command with output/);
    assert.match(build_log_text(PGM, { dir: 'b1', time: new Date() }, { index: 1, count: 1, status: 'success' }, []), /The command has no output\./);
  });

  test('quoted text cannot end its block; tail', () => {
    assert.strictEqual(quote_block('a ``` b'), '````text\na ``` b\n````');
    assert.strictEqual(quote_block('plain'), '```text\nplain\n```');
    assert.strictEqual(tail('abcdef', 10), 'abcdef');
    assert.strictEqual(tail('abcdef', 2), '[… 4 characters cut …]\nef');
  });
});

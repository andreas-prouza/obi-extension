import assert from 'assert';
import {
  CopybookReference, SourceIndex, detection_settings, ignore_key, incdir_folders, is_scanned, propose, resolve_copybook, scan_copybooks
} from '../../extension/obi/dependency_scan/copybooks';


const names = (text: string) => scan_copybooks(text).map(reference => reference.name);


suite('Copybook scan', () => {

  test('which sources are scanned', () => {
    assert.ok(is_scanned('lib/qrpglesrc/a.rpgle.pgm'));
    assert.ok(is_scanned('lib/qrpglesrc/a.SQLRPGLE.srvpgm'));
    assert.ok(is_scanned('lib/qrpglesrc/a_h.rpgle.cpy'));
    assert.ok(!is_scanned('lib/qclsrc/a.clle.pgm'));
    assert.ok(!is_scanned('lib/qsqlsrc/a.sqltable.file'));
  });

  test('free form, upper and lower case, /COPY and /INCLUDE', () => {
    assert.deepStrictEqual(names('**free\n/copy qrpglesrc,utils_h\n  /INCLUDE  LIB/QRPGLESRC,X\ndcl-s a int(10);'), ['qrpglesrc,utils_h', 'LIB/QRPGLESRC,X']);
  });

  test('fixed form: column 7, sequence numbers and change marks; comments are skipped', () => {
    const text = [
      '     H DFTACTGRP(*NO)',
      '      /COPY QRPGLESRC,A',
      'AP01  /COPY QRPGLESRC,B',
      '      */COPY QRPGLESRC,COMMENTED',
      '      // /copy qrpglesrc,also_commented',
      '        /copy qrpglesrc,c',
    ].join('\n');
    assert.deepStrictEqual(names(text), ['QRPGLESRC,A', 'QRPGLESRC,B', 'qrpglesrc,c']);
  });

  test('a quoted path; a comment after the name', () => {
    const [reference] = scan_copybooks("**FREE\n  /include 'lib/qrpglesrc/x.rpgle.cpy' // the header");
    assert.strictEqual(reference.name, 'lib/qrpglesrc/x.rpgle.cpy');
    assert.ok(reference.quoted);
    assert.deepStrictEqual([reference.line, reference.column, reference.length], [1, 11, 27]);
  });

  test('position of an unquoted name', () => {
    const [reference] = scan_copybooks('      /COPY QRPGLESRC,A');
    assert.deepStrictEqual([reference.line, reference.column, reference.length, reference.text], [0, 12, 11, '/COPY QRPGLESRC,A']);
    assert.ok(!reference.quoted);
  });

  test('compile-time data at the end is not scanned', () => {
    assert.deepStrictEqual(names('     /COPY A\n**CTDATA X\n     /COPY B'), ['A']);
  });

  test('SQL INCLUDE, free and fixed; SQLCA and SQLDA are left out', () => {
    const text = 'exec sql include inc1;\n     C/EXEC SQL INCLUDE INC2\n     C/EXEC SQL INCLUDE SQLCA\n  EXEC SQL INCLUDE sqlda;';
    assert.deepStrictEqual(scan_copybooks(text).map(r => [r.name, r.directive]), [['inc1', 'sql-include'], ['INC2', 'sql-include']]);
  });

  test('a directive without a name is ignored', () => {
    assert.deepStrictEqual(names('**free\n/copy\n/copy \'\''), []);
  });
});


suite('Copybook resolution', () => {

  const SOURCE = 'app/qrpglesrc/order.rpgle.pgm';
  const FILES = [
    SOURCE,
    'app/qrpglesrc/utils_h.rpgle.cpy',
    'app/qrpglesrc/utils_h.rpgle.pgm',
    'app/qcpysrc/date_h.rpgle.cpy',
    'base/qrpglesrc/common_h.rpgle.cpy',
    'base/qrpglesrc/twice_h.rpgle.cpy',
    'other/qrpglesrc/twice_h.rpgle.cpy',
    'app/qrpglesrc/sqlinc.rpgle.cpy',
    'include/shared/types.rpgle.cpy',
  ];
  const index = new SourceIndex(FILES);
  const ref = (name: string, extra: Partial<CopybookReference> = {}): CopybookReference =>
    ({ name, directive: 'copy', quoted: false, line: 0, column: 0, length: name.length, text: '', ...extra });
  const resolve = (name: string, extra: Partial<CopybookReference> = {}, folders: string[] = []) => resolve_copybook(ref(name, extra), SOURCE, index, folders);

  test('a member in the library of the source, without file: QRPGLESRC; copybooks first', () => {
    assert.deepStrictEqual(resolve('UTILS_H'), { status: 'resolved', source: 'app/qrpglesrc/utils_h.rpgle.cpy' });
  });

  test('FILE,MBR and LIB/FILE,MBR, case-insensitive; *LIBL is no library', () => {
    assert.deepStrictEqual(resolve('QCPYSRC,DATE_H'), { status: 'resolved', source: 'app/qcpysrc/date_h.rpgle.cpy' });
    assert.deepStrictEqual(resolve('BASE/QRPGLESRC,COMMON_H'), { status: 'resolved', source: 'base/qrpglesrc/common_h.rpgle.cpy' });
    assert.deepStrictEqual(resolve('*LIBL/QCPYSRC,DATE_H'), { status: 'resolved', source: 'app/qcpysrc/date_h.rpgle.cpy' });
  });

  test('without library: the other libraries, ambiguous if several match', () => {
    assert.deepStrictEqual(resolve('QRPGLESRC,COMMON_H'), { status: 'resolved', source: 'base/qrpglesrc/common_h.rpgle.cpy' });
    assert.deepStrictEqual(resolve('TWICE_H'), { status: 'ambiguous', candidates: ['base/qrpglesrc/twice_h.rpgle.cpy', 'other/qrpglesrc/twice_h.rpgle.cpy'] });
  });

  test('SQL INCLUDE without file: the file of the source', () => {
    assert.deepStrictEqual(resolve('SQLINC', { directive: 'sql-include' }), { status: 'resolved', source: 'app/qrpglesrc/sqlinc.rpgle.cpy' });
  });

  test('paths: folder of the source, then INCDIR, then the source folder', () => {
    assert.deepStrictEqual(resolve('utils_h.rpgle.cpy', { quoted: true }), { status: 'resolved', source: 'app/qrpglesrc/utils_h.rpgle.cpy' });
    assert.deepStrictEqual(resolve('../qcpysrc/date_h.rpgle.cpy', { quoted: true }), { status: 'resolved', source: 'app/qcpysrc/date_h.rpgle.cpy' });
    assert.deepStrictEqual(resolve('shared/types.rpgle.cpy', { quoted: true }, ['include']), { status: 'resolved', source: 'include/shared/types.rpgle.cpy' });
    assert.deepStrictEqual(resolve('shared/types.rpgle.cpy', { quoted: true }), { status: 'unresolved' });
    assert.deepStrictEqual(resolve('BASE/QRPGLESRC/COMMON_H.RPGLE.CPY'), { status: 'resolved', source: 'base/qrpglesrc/common_h.rpgle.cpy' });
  });

  test('system copybooks and absolute paths', () => {
    assert.deepStrictEqual(resolve('QSYSINC/QRPGLESRC,QUSEC'), { status: 'system' });
    assert.deepStrictEqual(resolve('/QIBM/include/x.rpgleinc', { quoted: true }), { status: 'system' });
  });

  test('not in the source folder', () => {
    assert.deepStrictEqual(resolve('MISSING_H'), { status: 'unresolved' });
    assert.deepStrictEqual(resolve('../../../outside.rpgle.cpy', { quoted: true }), { status: 'unresolved' });
  });

  test('INCDIR as folders of the source folder', () => {
    assert.deepStrictEqual(incdir_folders("'./src'", 'src'), ['']);
    assert.deepStrictEqual(incdir_folders("''./src'' ''./src/include'' ''/QIBM/x''", 'src'), ['', 'include']);
    assert.deepStrictEqual(incdir_folders("'./include'", 'src'), []);
    assert.deepStrictEqual(incdir_folders(undefined, 'src'), []);
  });
});


suite('Copybook proposals', () => {

  const SOURCE = 'app/qrpglesrc/order.rpgle.pgm';
  const A = 'app/qrpglesrc/a_h.rpgle.cpy';
  const B = 'app/qrpglesrc/b_h.rpgle.cpy';
  const references = scan_copybooks(['**free', '/copy A_H', '/copy B_H', '/copy A_H', '/copy MISSING', '/copy QSYSINC/QRPGLESRC,QUSEC'].join('\n'));
  const index = new SourceIndex([SOURCE, A, B]);
  const resolve = (reference: CopybookReference) => resolve_copybook(reference, SOURCE, index, []);

  test('references not in the list, once each; unresolved apart; system copybooks left out', () => {
    const proposals = propose(SOURCE, references, resolve, [], new Set());
    assert.deepStrictEqual(proposals.additions.map(a => [a.candidates, a.reference.line]), [[[A], 1], [[B], 2]]);
    assert.deepStrictEqual(proposals.unresolved.map(r => r.name), ['MISSING']);
  });

  test('listed (also in another case) and ignored ones are not proposed', () => {
    const proposals = propose(SOURCE, references, resolve, [A.toUpperCase()], new Set([ignore_key(SOURCE, B)]));
    assert.deepStrictEqual(proposals.additions, []);
  });

  test('copybooks in the list that the source doesn\'t include; other types are not touched', () => {
    const unused = 'app/qrpglesrc/old_h.rpgle.cpy';
    const proposals = propose(SOURCE, references, resolve, [A, unused, 'app/qsqlsrc/t.sqltable.file'], new Set());
    assert.deepStrictEqual(proposals.not_found, [unused]);
    assert.deepStrictEqual(propose(SOURCE, references, resolve, [unused], new Set([ignore_key(SOURCE, unused)])).not_found, []);
  });

  test('a copybook that includes itself is not proposed', () => {
    const self_ref = scan_copybooks('**free\n/copy A_H');
    assert.deepStrictEqual(propose(A, self_ref, r => resolve_copybook(r, A, index, []), [], new Set()).additions, []);
  });

  test('settings: ignore pairs with any blanks around ->, excluded sources; wrong values are left out', () => {
    const settings = detection_settings({ ignore: [`${SOURCE}->${A}`, 3], 'exclude-sources': ['legacy/**', false] });
    assert.ok(settings.ignore.has(ignore_key(SOURCE, A)));
    assert.strictEqual(settings.ignore.size, 1);
    assert.deepStrictEqual(settings.exclude_sources, ['legacy/**']);
    assert.deepStrictEqual(detection_settings(undefined), { ignore: new Set(), exclude_sources: [] });
  });
});

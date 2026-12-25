import assert from 'assert';
import { rename_entries, renamed_sources } from '../../shared/SourceRename';


const TYPES = ['pgm', 'file', 'srvpgm', 'obj', 'cpy'];


suite('Sources renamed by a rename in the file system', () => {

  test('a source file', () => {
    assert.deepStrictEqual(renamed_sources('lib/qrpglesrc/a.rpgle.pgm', 'lib/qrpglesrc/b.rpgle.pgm', undefined, TYPES),
      [['lib/qrpglesrc/a.rpgle.pgm', 'lib/qrpglesrc/b.rpgle.pgm']]);
  });


  test('a file that is not a source, or becomes none', () => {
    assert.deepStrictEqual(renamed_sources('lib/qrpglesrc/notes.txt', 'lib/qrpglesrc/readme.txt', undefined, TYPES), []);
    assert.deepStrictEqual(renamed_sources('lib/qrpglesrc/a.rpgle.pgm', 'lib/qrpglesrc/a.rpgle.bak', undefined, TYPES), []);
  });


  test('a library folder: every source in it, also in sub folders', () => {
    assert.deepStrictEqual(renamed_sources('oldlib', 'newlib', ['qrpglesrc/a.rpgle.pgm', 'qcpysrc/a.rpgle.cpy', 'qrpglesrc/notes.txt'], TYPES), [
      ['oldlib/qrpglesrc/a.rpgle.pgm', 'newlib/qrpglesrc/a.rpgle.pgm'],
      ['oldlib/qcpysrc/a.rpgle.cpy', 'newlib/qcpysrc/a.rpgle.cpy'],
    ]);
  });


  test('a source file folder, with Windows separators and upper case types', () => {
    assert.deepStrictEqual(renamed_sources('lib\\qrpglesrc', 'lib\\qrpgle', ['sub\\A.RPGLE.PGM'], TYPES),
      [['lib/qrpglesrc/sub/A.RPGLE.PGM', 'lib/qrpgle/sub/A.RPGLE.PGM']]);
  });


  test('an empty folder, and a name without a type', () => {
    assert.deepStrictEqual(renamed_sources('a', 'b', [], TYPES), []);
    assert.deepStrictEqual(renamed_sources('lib/qrpglesrc/pgm', 'lib/qrpglesrc/pgm2', undefined, TYPES), []);
  });
});


suite('Entries of renamed sources in a project file', () => {

  test('one source; the others stay', () => {
    const table = { a: 1, x: 9 };
    assert.strictEqual(rename_entries(table, new Map([['a', 'b']])), true);
    assert.deepStrictEqual(table, { x: 9, b: 1 });
  });


  test('a chain (a→b, b→c) and swapped names keep every entry, in any order', () => {
    for (const names of [[['a', 'b'], ['b', 'c']], [['b', 'c'], ['a', 'b']]] as [string, string][][]) {
      const table = { a: 1, b: 2 };
      rename_entries(table, new Map(names));
      assert.deepStrictEqual(table, { b: 1, c: 2 });
    }
    const swapped = { a: 1, b: 2 };
    rename_entries(swapped, new Map([['a', 'b'], ['b', 'a']]), true);
    assert.deepStrictEqual(swapped, { a: 2, b: 1 });
  });


  test('the new name already has an entry: replaced, or kept with keep_existing', () => {
    const replaced = { a: 1, b: 2 };
    rename_entries(replaced, new Map([['a', 'b']]));
    assert.deepStrictEqual(replaced, { b: 1 });
    const kept = { a: 1, b: 2 };
    rename_entries(kept, new Map([['a', 'b']]), true);
    assert.deepStrictEqual(kept, { b: 2 });
  });


  test('no renamed source in the table: unchanged', () => {
    const table = { x: 9 };
    assert.strictEqual(rename_entries(table, new Map([['a', 'x']])), false);
    assert.deepStrictEqual(table, { x: 9 });
  });
});

import assert from 'assert';
import { renamed_sources } from '../../shared/SourceRename';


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

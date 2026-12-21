import assert from 'assert';
import { sources_to_build, sources_without_commands } from '../../shared/BuildStatus';


const cmd = (status: string, ignore = false) => ({ cmd: 'x', status, ...(ignore ? { ignore: true } : {}) });

const LIST = {
  compiles: [
    { level: 0, sources: [{ source: 'lib/qcpysrc/related.rpgle.cpy', cmds: [] }] },
    { level: 1, sources: [
      { source: 'lib/qcpysrc/changed.rpgle.cpy', cmds: [] },
      { source: 'lib/qrpglesrc/done.rpgle.pgm', cmds: [cmd('success')] },
      { source: 'lib/qrpglesrc/open.rpgle.pgm', cmds: [cmd('success'), cmd('new')] },
    ] },
    { level: 2, sources: [
      { source: 'lib/qrpglesrc/failed.rpgle.pgm', cmds: [cmd('failed')] },
      { source: 'lib/qrpglesrc/skipped.rpgle.pgm', ignore: true, cmds: [cmd('new')] },
      { source: 'lib/qcpysrc/skipped.rpgle.cpy', ignore: true, cmds: [] },
      { source: 'lib/qrpglesrc/cmd-ignored.rpgle.pgm', cmds: [cmd('new', true)] },
    ] },
  ],
};


suite('Sources of a build', () => {

  test('to build: a command that did not succeed, also an ignored command (as before)', () => {
    assert.deepStrictEqual(sources_to_build(LIST), [
      'lib/qrpglesrc/open.rpgle.pgm', 'lib/qrpglesrc/failed.rpgle.pgm', 'lib/qrpglesrc/skipped.rpgle.pgm', 'lib/qrpglesrc/cmd-ignored.rpgle.pgm',
    ]);
    assert.deepStrictEqual(sources_to_build(LIST, true), [
      'lib/qrpglesrc/open.rpgle.pgm', 'lib/qrpglesrc/failed.rpgle.pgm', 'lib/qrpglesrc/cmd-ignored.rpgle.pgm',
    ]);
  });


  test('without commands: copybooks without build steps, on level 0 and changed ones', () => {
    assert.deepStrictEqual(sources_without_commands(LIST, true), ['lib/qcpysrc/related.rpgle.cpy', 'lib/qcpysrc/changed.rpgle.cpy']);
    assert.deepStrictEqual(sources_without_commands(LIST), ['lib/qcpysrc/related.rpgle.cpy', 'lib/qcpysrc/changed.rpgle.cpy', 'lib/qcpysrc/skipped.rpgle.cpy']);
  });


  test('no or broken list', () => {
    assert.deepStrictEqual(sources_to_build(undefined), []);
    assert.deepStrictEqual(sources_without_commands({ compiles: 'x' }), []);
    assert.deepStrictEqual(sources_without_commands({ compiles: [null, { sources: [null, { source: 1, cmds: [] }] }] }), []);
  });
});

import assert from 'assert';
import { DIAGNOSTIC_KINDS, severity_level, shown_kinds } from '../../shared/DiagnosticFilter';


suite('Diagnostics to show (obi.diagnostics.show)', () => {

  test('IBM i severities are grouped in classes of ten, 40 and up are terminal', () => {
    assert.deepStrictEqual([0, 9, 10, 19, 20, 29, 30, 39, 40, 50, 99].map(severity_level),
      ['information', 'information', 'warning', 'warning', 'error', 'error', 'severe', 'severe', 'terminal', 'terminal', 'terminal']);
  });


  test('only an explicit false hides a kind', () => {
    assert.deepStrictEqual([...shown_kinds(undefined)], [...DIAGNOSTIC_KINDS]);
    assert.deepStrictEqual([...shown_kinds({ information: false, terminal: false, dependencyCheck: false })], ['warning', 'error', 'severe', 'dependencyDetection']);
    assert.deepStrictEqual([...shown_kinds({ warning: 'no', error: 0, other: false })], [...DIAGNOSTIC_KINDS]);
    assert.deepStrictEqual([...shown_kinds('error')], [...DIAGNOSTIC_KINDS]);
  });


  test('the kinds are the keys of the setting in package.json', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const manifest = require('../../../package.json') as { contributes: { configuration: { properties: Record<string, { properties: Record<string, unknown>; default: Record<string, boolean> }> } } };
    const setting = manifest.contributes.configuration.properties['obi.diagnostics.show'];
    assert.deepStrictEqual(Object.keys(setting.properties), [...DIAGNOSTIC_KINDS]);
    assert.deepStrictEqual(Object.keys(setting.default), [...DIAGNOSTIC_KINDS]);
  });
});

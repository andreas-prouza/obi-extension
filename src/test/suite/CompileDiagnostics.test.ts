import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as vscode from 'vscode';
import * as sinon from 'sinon';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { CompileDiagnostics } from '../../extension/source/CompileDiagnostics';
import { choose_diagnostics } from '../../extension/source/DiagnosticsFilter';
import { reset_workspace } from './workspace_fixture';


const FIXTURES = path.resolve(__dirname, '../../../test-resources/evfevent');
const MAIN = 'display/qrpglesrc/hello.rpgle';
const COPYBOOKS = ['display/qprotsrc/constants.rpgle', 'display/qprotsrc/constLeve2.rpgle'];

const uri_of = (source: string) => vscode.Uri.file(path.join(DirTool.get_local_source_dir(), source));
const lines_of = (source: string) => vscode.languages.getDiagnostics(uri_of(source)).map(d => d.range.start.line + 1);


suite('Compile messages in the Problems view', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    for (const source of [MAIN, ...COPYBOOKS, 'barry/qrpglesrc/typical.rpgle.pgm'])
      await fse.outputFile(path.join(DirTool.get_local_source_dir(), source), '**free\n');
    CompileDiagnostics.clear();
  });

  teardown(async () => {
    sinon.restore();
    CompileDiagnostics.reset();
    await vscode.workspace.getConfiguration('obi').update('diagnostics.show', undefined, vscode.ConfigurationTarget.Global);
  });


  test('messages go to the source and to its copybooks; a successful build removes them', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    assert.strictEqual(root, path.join(Workspace.get_workspace(), '.obi', 'tmp', 'evfevent'));
    await fse.copy(path.join(FIXTURES, 'NESTED_COPYBOOK.PGM.evfevent'), path.join(root, MAIN));

    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [{ source: MAIN, status: 'failed' }] }] }, root);

    assert.deepStrictEqual(lines_of('display/qprotsrc/constLeve2.rpgle'), [4, 4, 3]);
    assert.deepStrictEqual(lines_of('display/qprotsrc/constants.rpgle'), [3, 4]);
    const main = vscode.languages.getDiagnostics(uri_of(MAIN));
    assert.strictEqual(main.length, 7);
    assert.deepStrictEqual([main[0].range.start.character, main[0].range.end.character, main[0].code, main[0].severity], [0, 5, 'RNF3312', vscode.DiagnosticSeverity.Error]);

    await fse.remove(path.join(root, MAIN));
    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [{ source: MAIN, status: 'success' }] }] }, root);
    for (const source of [MAIN, ...COPYBOOKS])
      assert.deepStrictEqual(vscode.languages.getDiagnostics(uri_of(source)), [], source);
  });


  test('messages of QSYS members are shown on the source with their location', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    const source = 'barry/qrpglesrc/typical.rpgle.pgm';
    await fse.copy(path.join(FIXTURES, 'TYPICAL.PGM.evfevent'), path.join(root, source));

    CompileDiagnostics.load_source(source, root);

    const messages = vscode.languages.getDiagnostics(uri_of(source));
    assert.ok(messages.length > 0);
    assert.ok(messages.some(m => m.message.includes('(in BARRY/QRPGLESRC(VSCODEINC2), line 8)')));
    assert.ok(messages.every(m => m.range.start.line === 0));
  });


  test('a failed build without new messages removes the old ones; a source that wasn\'t built keeps them', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    const other = 'barry/qrpglesrc/typical.rpgle.pgm';
    await fse.copy(path.join(FIXTURES, 'NESTED_COPYBOOK.PGM.evfevent'), path.join(root, MAIN));
    await fse.copy(path.join(FIXTURES, 'TYPICAL.PGM.evfevent'), path.join(root, other));
    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [{ source: MAIN, status: 'failed' }, { source: other, status: 'failed' }] }] }, root);
    assert.ok(vscode.languages.getDiagnostics(uri_of(MAIN)).length > 0);
    assert.ok(vscode.languages.getDiagnostics(uri_of(other)).length > 0);

    // Next build: MAIN failed before the compile (no events), `other` wasn't reached
    await fse.remove(path.join(root, MAIN));
    await fse.remove(path.join(root, other));
    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [
      { source: MAIN, cmds: [{ cmd: 'CHGATR', status: 'failed' }, { cmd: 'CRTBNDRPG', status: 'new' }] },
      { source: other, cmds: [{ cmd: 'CRTBNDRPG', status: 'new' }] },
    ] }] }, root);
    for (const source of [MAIN, ...COPYBOOKS])
      assert.deepStrictEqual(vscode.languages.getDiagnostics(uri_of(source)), [], source);
    assert.ok(vscode.languages.getDiagnostics(uri_of(other)).length > 0, 'not built: the messages of its last compile stay');
  });


  test('opening a source loads its messages: after the start the whole build list, then the shown build', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    const compile_list_file = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compile-list']);
    await fse.copy(path.join(FIXTURES, 'NESTED_COPYBOOK.PGM.evfevent'), path.join(root, MAIN));
    await fse.outputJson(compile_list_file, { compiles: [{ sources: [{ source: MAIN, status: 'failed', cmds: [{ cmd: 'CRTBNDRPG', status: 'failed' }] }] }] });
    const opened = (source: string) => CompileDiagnostics.document_opened({ uri: uri_of(source) } as vscode.TextDocument);

    // As after a window reload: nothing in memory
    CompileDiagnostics.reset();
    opened('barry/qrpglesrc/typical.rpgle.pgm');   // any source: loads the build list once, copybooks included
    assert.strictEqual(vscode.languages.getDiagnostics(uri_of(MAIN)).length, 7);
    assert.deepStrictEqual(lines_of('display/qprotsrc/constants.rpgle'), [3, 4]);

    // The EVFEVENT file changed (e.g. results downloaded again): opening the source reads it again
    await fse.copy(path.join(FIXTURES, 'TYPICAL.PGM.evfevent'), path.join(root, MAIN));
    opened(MAIN);
    assert.ok(vscode.languages.getDiagnostics(uri_of(MAIN)).every(m => m.range.start.line === 0));
    assert.deepStrictEqual(vscode.languages.getDiagnostics(uri_of('display/qprotsrc/constants.rpgle')), [], 'replaced with the new messages');

    // Files outside the source folder are ignored; after Clear, opening doesn't bring them back
    CompileDiagnostics.document_opened({ uri: vscode.Uri.file(compile_list_file) } as vscode.TextDocument);
    CompileDiagnostics.clear();
    opened(MAIN);
    assert.deepStrictEqual(vscode.languages.getDiagnostics(uri_of(MAIN)), []);
  });


  test('only the severities checked in obi.diagnostics.show are shown; a change applies to the loaded messages', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    await fse.copy(path.join(FIXTURES, 'NESTED_COPYBOOK.PGM.evfevent'), path.join(root, MAIN));
    const shown = () => [MAIN, ...COPYBOOKS].flatMap(source => vscode.languages.getDiagnostics(uri_of(source)));
    const set = (value: unknown) => vscode.workspace.getConfiguration('obi').update('diagnostics.show', value, vscode.ConfigurationTarget.Global);

    const hidden = () => [...CompileDiagnostics.hidden_counts().values()].reduce((sum, count) => sum + count, 0);

    // The fixture: severity 00 ×3, 20 ×3, 30 ×5, 50 ×1
    await set({ information: false, warning: true, error: true, severe: false, terminal: false });
    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [{ source: MAIN, status: 'failed' }] }] }, root);
    assert.strictEqual(shown().length, 3);
    assert.strictEqual(hidden(), 9);
    assert.ok(shown().every(d => d.severity === vscode.DiagnosticSeverity.Error));

    // Without a new build or reading the EVFEVENT file again
    await fse.remove(path.join(root, MAIN));
    await set({ information: true, error: false, severe: true });   // missing keys: shown
    CompileDiagnostics.show_all();
    assert.strictEqual(shown().length, 9);
    assert.strictEqual(hidden(), 3);
    assert.strictEqual(shown().filter(d => d.severity === vscode.DiagnosticSeverity.Information).length, 3);

    await set(undefined);
    CompileDiagnostics.show_all();
    assert.strictEqual(shown().length, 12);
    assert.strictEqual(hidden(), 0);
  });


  test('Filter Diagnostics: a checkbox list of the severities and dependency findings, with the number found, saved in the setting', async () => {
    const root = CompileDiagnostics.evfevent_root() ?? '';
    await fse.copy(path.join(FIXTURES, 'NESTED_COPYBOOK.PGM.evfevent'), path.join(root, MAIN));
    await vscode.workspace.getConfiguration('obi').update('diagnostics.show', { warning: false }, vscode.ConfigurationTarget.Global);
    CompileDiagnostics.load_for_compile_list({ compiles: [{ sources: [{ source: MAIN, status: 'failed' }] }] }, root);

    type Item = vscode.QuickPickItem & { diagnostic?: string };
    let offered: Item[] = [];
    let options: vscode.QuickPickOptions | undefined;
    const pick = sinon.stub(vscode.window, 'showQuickPick').callsFake(async (items: unknown, opts?: vscode.QuickPickOptions) => {
      offered = await (items as Thenable<Item[]>);
      options = opts;
      return offered.filter(item => ['error', 'severe', 'dependencyCheck'].includes(item.diagnostic ?? '')) as never;
    });

    await choose_diagnostics();
    assert.strictEqual(options?.canPickMany, true);
    assert.deepStrictEqual(offered.map(item => item.kind === vscode.QuickPickItemKind.Separator ? item.label : [item.diagnostic, item.picked]),
      ['Compile messages', ['information', true], ['warning', false], ['error', true], ['severe', true], ['terminal', true],
        'Dependencies', ['dependencyDetection', true], ['dependencyCheck', true]]);
    assert.deepStrictEqual(offered.slice(1, 6).map(item => item.description), [
      'Severity 00–09 · 3 loaded', 'Severity 10–19 · 0 loaded', 'Severity 20–29 · 3 loaded', 'Severity 30–39 · 5 loaded', 'Severity 40–99 · 1 loaded']);
    assert.ok(offered[7].description?.startsWith('Copybooks of open sources missing in dependency.json · '));
    assert.ok(offered[8].description?.startsWith('Wrong entries in dependency.json · '));
    assert.deepStrictEqual(vscode.workspace.getConfiguration('obi').get('diagnostics.show'),
      { information: false, warning: false, error: true, severe: true, terminal: false, dependencyDetection: false, dependencyCheck: true });
    assert.strictEqual([MAIN, ...COPYBOOKS].flatMap(source => vscode.languages.getDiagnostics(uri_of(source))).length, 8);

    // Cancelled: nothing changes. The command (the extension's own module) opens the same list.
    pick.resetHistory();
    pick.callsFake(async () => undefined);
    await vscode.commands.executeCommand('obi.filterDiagnostics');
    assert.ok(pick.calledOnce);
    assert.deepStrictEqual(vscode.workspace.getConfiguration('obi').get('diagnostics.show'),
      { information: false, warning: false, error: true, severe: true, terminal: false, dependencyDetection: false, dependencyCheck: true });
  });


  test('history folders contain the events below .obi/tmp', () => {
    assert.strictEqual(CompileDiagnostics.evfevent_root('.obi/build-history/x'), path.join(Workspace.get_workspace(), '.obi', 'build-history', 'x', 'evfevent'));
  });
});

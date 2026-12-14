import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { DependencyGraphView } from '../../webview/dependency_graph/DependencyGraphView';
import { DependencyList } from '../../extension/obi/Dependency';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { logger } from '../../extension/utilities/Logger';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const CPY = 'prouzalib/qrpglesrc/hello_h.rpgle.cpy';
const OTHER = 'prouzalib/qrpglesrc/other.rpgle.pgm';
const MISSING = 'prouzalib/qrpglesrc/missing.rpgle.pgm';

const ws = (relative: string) => path.join(Workspace.get_workspace(), relative);
const source_file = (source: string) => path.join(DirTool.get_local_source_dir(), source);
const extension_uri = () => vscode.Uri.file(Constants.EXTENSION_ROOT);

const columns = () => Object.fromEntries(DependencyGraphView.open_page?.layout?.nodes.map(node => [node.source, node.column]) ?? []);


suite('Dependency graph view', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await fse.outputFile(source_file(CPY), 'dcl-c X 1;\n');
    await fse.outputFile(source_file(OTHER), '**free\n');
    // MISSING is in dependency.json only, not on disk
    await fse.writeJson(ws(Constants.DEPENDENCY_LIST), { [HELLO]: [CPY], [OTHER]: [HELLO], [MISSING]: [OTHER] });
    await DependencyList.load_dependencies();
  });

  teardown(() => {
    DependencyGraphView['current']?.['panel'].dispose();
    sinon.restore();
  });


  test('shows what the source needs on the left and what needs it on the right', async () => {
    await DependencyGraphView.show(extension_uri(), OTHER);
    const page = DependencyGraphView.open_page;
    assert.ok(page);
    assert.strictEqual(page.center, OTHER);
    assert.deepStrictEqual(columns(), { [CPY]: -2, [HELLO]: -1, [OTHER]: 0, [MISSING]: 1 });
    // one button per source, the center marked; the page script and the CSP nonce are there
    for (const source of [CPY, HELLO, OTHER, MISSING])
      assert.ok(page.html.includes(`data-source="${source}"`), source);
    assert.match(page.html, /class="graph-node[^"]*is-center[^"]*"[^>]*data-source="prouzalib\/qrpglesrc\/other\.rpgle\.pgm"|data-source="prouzalib\/qrpglesrc\/other\.rpgle\.pgm"[^>]*class="graph-node[^"]*is-center/);
    // labels: library and member; the whole path in the tooltip
    assert.match(page.html, /<span class="path-lib">prouzalib\/<\/span>other\.rpgle\.pgm<\/span>/);
    assert.ok(page.html.includes(`title="${OTHER}`));
    assert.match(page.html, /dependency_graph\.js/);
    assert.match(page.html, /nonce-/);
    assert.ok(!/<script>/.test(page.html), 'no inline script');
  });

  test('the command is registered', async () => {
    // The bundled extension has its own instance of the view: here only the registration is checked
    assert.ok((await vscode.commands.getCommands(true)).includes('obi.dependency.show-graph'));
  });

  test('a second show reuses the panel and puts the new source in the middle', async () => {
    await DependencyGraphView.show(extension_uri(), HELLO);
    const create = sinon.spy(vscode.window, 'createWebviewPanel');
    await DependencyGraphView.show(extension_uri(), CPY);
    assert.ok(create.notCalled);
    assert.strictEqual(DependencyGraphView.open_page?.center, CPY);
    assert.deepStrictEqual(columns(), { [CPY]: 0, [HELLO]: 1, [OTHER]: 2, [MISSING]: 3 });
  });

  test('messages: recenter, depth, type filter, open file, Mermaid', async () => {
    await DependencyGraphView.show(extension_uri(), OTHER);

    await DependencyGraphView.handle({ command: 'set_depth', depth: '1' });
    assert.deepStrictEqual(columns(), { [HELLO]: -1, [OTHER]: 0, [MISSING]: 1 });
    await DependencyGraphView.handle({ command: 'set_depth', depth: 'all' });

    await DependencyGraphView.handle({ command: 'set_hidden_types', types: ['cpy', 'unknown'] });
    assert.deepStrictEqual(columns(), { [HELLO]: -1, [OTHER]: 0, [MISSING]: 1 });
    await DependencyGraphView.handle({ command: 'set_hidden_types', types: [] });

    await DependencyGraphView.handle({ command: 'recenter', source: HELLO });
    assert.strictEqual(DependencyGraphView.open_page?.center, HELLO);
    // only sources of the shown graph
    await DependencyGraphView.handle({ command: 'recenter', source: 'prouzalib/qrpglesrc/nowhere.rpgle.pgm' });
    assert.strictEqual(DependencyGraphView.open_page?.center, HELLO);

    const open = sinon.stub(vscode.commands, 'executeCommand').resolves();
    await DependencyGraphView.handle({ command: 'open_file', source: CPY });
    assert.ok(open.calledOnce);
    assert.strictEqual(open.firstCall.args[0], 'vscode.open');
    assert.strictEqual((open.firstCall.args[1] as vscode.Uri).fsPath, source_file(CPY));

    // not on disk: a warning; outside the source folder: rejected by the message guard. Nothing opened
    const warning = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    const warn = sinon.stub(logger, 'warn');
    await DependencyGraphView.handle({ command: 'open_file', source: MISSING });
    await DependencyGraphView.handle({ command: 'open_file', source: '../../.obi/etc/app-config.toml' });
    assert.ok(open.calledOnce);
    assert.strictEqual(warning.callCount, 1);
    assert.strictEqual(warn.callCount, 1);

    // the clipboard can't be stubbed: the real one
    sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    await DependencyGraphView.handle({ command: 'copy_mermaid' });
    const text = await vscode.env.clipboard.readText();
    assert.match(text, /^flowchart LR\n/);
    assert.ok(text.includes('"prouzalib/hello.rpgle.pgm"'));
  });

  test('unknown or malformed messages are rejected', async () => {
    await DependencyGraphView.show(extension_uri(), OTHER);
    const warn = sinon.stub(logger, 'warn');
    await DependencyGraphView.handle({ command: 'delete_everything' });
    await DependencyGraphView.handle({ command: 'set_depth', depth: '99' });
    await DependencyGraphView.handle({ command: 'recenter', source: 42 });
    assert.strictEqual(warn.callCount, 3);
    assert.strictEqual(DependencyGraphView.open_page?.center, OTHER);
    assert.deepStrictEqual(columns(), { [CPY]: -2, [HELLO]: -1, [OTHER]: 0, [MISSING]: 1 });
  });

  test('follows changes of dependency.json', async () => {
    await DependencyGraphView.show(extension_uri(), OTHER);
    await fse.writeJson(ws(Constants.DEPENDENCY_LIST), { [OTHER]: [CPY] });
    await DependencyList.load_dependencies();
    await DependencyGraphView.refresh();
    assert.deepStrictEqual(columns(), { [CPY]: -1, [OTHER]: 0 });
  });
});


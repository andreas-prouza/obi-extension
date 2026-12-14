import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { SourceCodeLens } from '../../webview/codelens/SourceCodeLens';
import { BuildIndex } from '../../webview/build_history/BuildIndex';
import { DependencyList } from '../../extension/obi/Dependency';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const CPY = 'prouzalib/qrpglesrc/hello_h.rpgle.cpy';
const OTHER = 'prouzalib/qrpglesrc/other.rpgle.pgm';

const ws = (relative: string) => path.join(Workspace.get_workspace(), relative);
const source_file = (source: string) => path.join(DirTool.get_local_source_dir(), source);

async function lenses(source: string): Promise<vscode.CodeLens[]> {
  BuildIndex.reset();
  const document = await vscode.workspace.openTextDocument(source_file(source));
  return new SourceCodeLens().provideCodeLenses(document);
}

const titles = (shown: vscode.CodeLens[]) => shown.map(lens => lens.command?.title);


suite('Source CodeLens', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await fse.outputFile(source_file(CPY), 'dcl-c X 1;\n');
    await fse.outputFile(source_file(OTHER), '**free\n');
    await fse.writeJson(ws(Constants.DEPENDENCY_LIST), { [HELLO]: [CPY], [OTHER]: [HELLO] });
    await DependencyList.load_dependencies();
  });

  teardown(() => sinon.restore());


  test('counts, last build and Preview build; clicks open the dependency graph, the dependency editor, the build summary and the preview', async () => {
    await fse.outputJson(ws(path.join(Constants.BUILD_HISTORY_DIR, '2026-12-01T10.00.00.000Z', 'compile-list.json')), {
      timestamp: 'x', compiles: [{ level: 1, sources: [{ source: HELLO, cmds: [{ cmd: 'CRTBNDRPG', status: 'failed' }] }] }],
    });

    const copybook = await lenses(CPY);
    assert.deepStrictEqual(titles(copybook).slice(0, 2), ['$(references) Used by 1 (2)', '$(type-hierarchy-sub) Depends on 0']);
    assert.strictEqual(copybook[2].command?.title, '$(circle-large-outline) Not built yet');

    const hello = await lenses(HELLO);
    assert.deepStrictEqual(titles(hello).slice(0, 2), ['$(references) Used by 1', '$(type-hierarchy-sub) Depends on 1']);
    assert.match(hello[2].command?.title ?? '', /^\$\(error\) Failed /);
    assert.strictEqual(hello[0].command?.command, 'obi.dependency.show-graph');
    assert.strictEqual(hello[1].command?.command, 'obi.source.maintain-source-dependency');
    assert.strictEqual((hello[0].command?.arguments?.[0] as vscode.Uri).fsPath, source_file(HELLO));
    assert.deepStrictEqual(hello[2].command?.arguments, ['.obi/build-history/2026-12-01T10.00.00.000Z']);
    assert.strictEqual(hello[3].command?.command, 'obi.show_single_changes');
    assert.ok(hello.every(lens => lens.range.start.line === 0));
  });


  test('dependency.json changes: the counts follow', async () => {
    assert.strictEqual((await lenses(HELLO))[0].command?.title, '$(references) Used by 1');
    await fse.writeJson(ws(Constants.DEPENDENCY_LIST), { [HELLO]: [CPY] });
    await DependencyList.load_dependencies();
    assert.strictEqual((await lenses(HELLO))[0].command?.title, '$(references) Used by 0');
  });


  test('setting off, other files: no lenses', async () => {
    sinon.stub(ExtensionSettings, 'code_lens_enabled').returns(false);
    assert.deepStrictEqual(await lenses(HELLO), []);
    sinon.restore();
    const config = await vscode.workspace.openTextDocument(ws(Constants.OBI_APP_CONFIG_FILE));
    assert.deepStrictEqual(new SourceCodeLens().provideCodeLenses(config), []);
  });
});

import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { BuildDecorations } from '../../webview/decorations/BuildDecorations';
import { BuildIndex } from '../../webview/build_history/BuildIndex';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { Constants } from '../../shared/Constants';
import { md5_file } from '../../extension/obi/compile_list/modules/source_hashes';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';

const ws = (relative: string) => path.join(Workspace.get_workspace(), relative);
const source_uri = (source: string) => vscode.Uri.file(path.join(DirTool.get_local_source_dir(), source));

/** The id of a ThemeColor (not in the typings of the minimum VS Code version) */
const color_id = (shown: vscode.FileDecoration | undefined) => (shown?.color as unknown as { id?: string } | undefined)?.id;

/** A fresh provider: no remembered object-builds.json or history */
async function decoration(source = HELLO): Promise<vscode.FileDecoration | undefined> {
  BuildIndex.reset();
  return new BuildDecorations().provideFileDecoration(source_uri(source));
}

async function built(hash: string | undefined): Promise<void> {
  await fse.writeJson(ws(Constants.COMPILED_OBJECT_LIST), hash === undefined ? {} : { [HELLO]: hash });
}

async function history_build(dir: string, status: 'success' | 'failed'): Promise<void> {
  await fse.outputJson(ws(path.join(Constants.BUILD_HISTORY_DIR, dir, 'compile-list.json')), {
    timestamp: dir, compiles: [{ level: 1, sources: [{ source: HELLO, cmds: [{ cmd: 'CRTBNDRPG', status }] }] }],
  });
}


suite('Build state in the Explorer', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
  });

  teardown(() => sinon.restore());


  test('never built: B (new); built with this content: nothing; changed: B (changed)', async () => {
    await built(undefined);
    let shown = await decoration();
    assert.strictEqual(shown?.badge, 'B');
    assert.ok(shown?.tooltip?.includes('new'), shown?.tooltip);
    assert.strictEqual(shown?.propagate, false);
    assert.strictEqual(color_id(shown), 'obi.decoration.toBuild');

    await built(await md5_file(source_uri(HELLO).fsPath));
    assert.strictEqual(await decoration(), undefined);

    await fse.appendFile(source_uri(HELLO).fsPath, '\n// changed\n');
    shown = await decoration();
    assert.strictEqual(shown?.badge, 'B');
    assert.ok(shown?.tooltip?.includes('changed'), shown?.tooltip);
  });


  test('last build failed: !; a later successful build clears it', async () => {
    await built(await md5_file(source_uri(HELLO).fsPath));
    await history_build('2026-12-01T10.00.00.000Z', 'failed');
    const shown = await decoration();
    assert.strictEqual(shown?.badge, '!');
    assert.strictEqual(color_id(shown), 'obi.decoration.failed');

    await history_build('2026-12-02T10.00.00.000Z', 'success');
    assert.strictEqual(await decoration(), undefined);
  });


  test('setting off, files outside the source folder and other types: nothing', async () => {
    await built(undefined);
    sinon.stub(ExtensionSettings, 'decorations_enabled').returns(false);
    assert.strictEqual(await decoration(), undefined);
    sinon.restore();

    await fse.outputFile(path.join(DirTool.get_local_source_dir(), 'prouzalib/qrpglesrc/readme.txt'), 'x');
    assert.strictEqual(await decoration('prouzalib/qrpglesrc/readme.txt'), undefined);
    BuildIndex.reset();
    assert.strictEqual(await new BuildDecorations().provideFileDecoration(vscode.Uri.file(ws(Constants.OBI_APP_CONFIG_FILE))), undefined);
  });
});

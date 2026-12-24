import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { SourceListConfig } from '../../webview/source_list/SourceListConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const FILTER = 'Mine.json';
const filter_file = () => path.join(Workspace.get_workspace(), Constants.SOURCE_FILTER_FOLDER_NAME, FILTER);
const receive = (message: unknown) => (SourceListConfig as unknown as { onReceiveMessage(raw: unknown): void }).onReceiveMessage(message);


suite('Source filter config page', () => {

  let info: sinon.SinonStub;
  let error: sinon.SinonStub;
  let reload: sinon.SinonStub;

  setup(async () => {
    await reset_workspace();
    await fse.outputJson(filter_file(), [{ 'source-lib': 'a', 'source-file': '*', 'source-member': '*' }]);
    SourceListConfig.source_list_file = FILTER;
    info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    reload = sinon.stub(SourceListConfig, 'update').resolves();
  });

  teardown(async () => {
    sinon.restore();
    await fse.remove(filter_file());
  });


  test('Save writes the filter and reloads the page, without a notification', async () => {
    const entries = [{ 'source-lib': 'b', 'source-file': 'qrpglesrc', 'source-member': '*', 'use-regex': false, 'show-empty-folders': true }];
    receive({ command: 'save_config', data: entries });

    assert.deepStrictEqual(await fse.readJson(filter_file()), entries);
    assert.ok(info.notCalled, '"Saved" is on the page (SaveState.test.ts)');
    assert.ok(reload.calledOnce, 'the reloaded page has no "Unsaved changes" any more');
  });


  test('a failed save shows the error and keeps the page (no reload)', async () => {
    await fse.writeFile(filter_file(), '[ not json');
    receive({ command: 'save_config', data: [] });

    assert.ok(error.calledOnce);
    assert.ok(info.notCalled);
    assert.ok(reload.notCalled, 'what was entered stays on the page');
    assert.strictEqual(await fse.readFile(filter_file(), 'utf8'), '[ not json', 'nothing written');
  });


  test('adding and deleting a row reload the page without a message', async () => {
    receive({ command: 'add_filter', lib: 'c', file: '*', member: '*', regex: false, show_empty_folders: false });
    receive({ command: 'delete_filter', lib: 'a', file: '*', member: '*' });

    assert.deepStrictEqual((await fse.readJson(filter_file())).map((entry: { 'source-lib': string }) => entry['source-lib']), ['c']);
    assert.ok(info.notCalled);
    assert.strictEqual(reload.callCount, 2);
  });
});

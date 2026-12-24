import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { SourceListConfig } from '../../webview/source_list/SourceListConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { run_in_page, wait_for } from './page_fixture';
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
});


suite('Source filter config page: adding and deleting filters', () => {

  let error: sinon.SinonStub;

  const entry = (lib: string, file: string = '*', member: string = '*', regex: boolean = false, show_empty_folders: boolean = false) =>
    ({ 'source-lib': lib, 'source-file': file, 'source-member': member, 'use-regex': regex, 'show-empty-folders': show_empty_folders });
  const content = () => fse.readFileSync(filter_file(), 'utf8');
  const entries = () => JSON.parse(content()) as unknown;

  setup(async () => {
    await reset_workspace();
    await fse.outputJson(filter_file(), [entry('a'), entry('b'), entry('c')]);
    error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
  });

  teardown(async () => {
    SourceListConfig.currentPanel?.dispose();
    sinon.restore();
    await fse.remove(filter_file());
  });

  /** Opens the real page, runs `script` in it and waits for `messages` messages of the page */
  async function open_page(script: string, messages: number = 1): Promise<vscode.Webview> {
    const save = sinon.spy(SourceListConfig as unknown as { save_filter(filter: unknown): void }, 'save_filter');
    await SourceListConfig.render({ extensionUri: vscode.Uri.file(Constants.EXTENSION_ROOT) } as vscode.ExtensionContext, FILTER);
    const webview = SourceListConfig.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    run_in_page(webview, script);
    assert.ok(await wait_for(() => save.callCount >= messages), 'message of the page');
    assert.strictEqual(save.callCount, messages);
    return webview;
  }


  test('Delete keeps the changes in the other rows', async function () {
    this.timeout(30000);
    const webview = await open_page(`
      enter('file_0', 'qrpglesrc');
      document.getElementById('show_empty_folders_2').click();
      click('#delete_filter_1');
    `);
    assert.deepStrictEqual(entries(), [entry('a', 'qrpglesrc'), entry('c', '*', '*', false, true)]);
    assert.ok(await wait_for(() => /class="cfg-saved"/.test(webview.html)), '"Saved": everything on the page is in the file');
  });


  test('Delete removes a row that was changed before', async function () {
    this.timeout(30000);
    await open_page(`
      enter('lib_1', 'x, y');
      click('#delete_filter_1');
    `);
    assert.deepStrictEqual(entries(), [entry('a'), entry('c')]);
  });


  test('Add keeps the changes in the rows; several values at once, existing ones only once', async function () {
    this.timeout(30000);
    await open_page(`
      enter('member_0', 'x*');
      enter('new_lib', 'c, d,e');
      click('#add_filter');
    `);
    assert.deepStrictEqual(entries(), [entry('a', '*', 'x*'), entry('b'), entry('c'), entry('d'), entry('e')]);
  });


  test('Add without values adds a filter for everything', async function () {
    this.timeout(30000);
    await open_page(`click('#add_filter');`);
    assert.deepStrictEqual(entries(), [entry('a'), entry('b'), entry('c'), entry('*')]);
  });


  test('Save also takes the new row, if something was entered there', async function () {
    this.timeout(30000);
    await open_page(`
      enter('new_member', 'new*');
      click('#save_config');
    `);
    assert.deepStrictEqual(entries(), [entry('a'), entry('b'), entry('c'), entry('*', '*', 'new*')]);
  });


  test('a file that can\'t be read: nothing is written, the page stays as it is', async function () {
    this.timeout(30000);
    const update = sinon.spy(SourceListConfig, 'update');
    await SourceListConfig.render({ extensionUri: vscode.Uri.file(Constants.EXTENSION_ROOT) } as vscode.ExtensionContext, FILTER);
    await fse.writeFile(filter_file(), '[ not json');
    const webview = SourceListConfig.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    run_in_page(webview, `
      enter('lib_0', 'changed');
      click('#delete_filter_1');
    `);
    const shown = webview.html;
    assert.ok(await wait_for(() => error.called), 'error shown');
    assert.strictEqual(content(), '[ not json');
    assert.ok(update.notCalled);
    assert.strictEqual(webview.html, shown);
  });
});

import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { OBIConfiguration } from '../../webview/controller/OBIConfiguration';
import { OBISourceConfiguration } from '../../webview/controller/OBISourceConfiguration';
import { SourceListConfig } from '../../webview/source_list/SourceListConfig';
import { SourceListProvider } from '../../webview/source_list/SourceListProvider';
import { DeploymentConfig } from '../../webview/deployment/DeploymentConfig';
import { ProjectState } from '../../extension/ProjectState';
import { LocalObi } from '../../extension/obi/LocalObi';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const SAVED = /<span class="cfg-saved" role="status">.*Saved<\/span>/;
const EXTENSION = vscode.Uri.file(Constants.EXTENSION_ROOT);

/** The parts of a config page the test uses */
interface Page {
  currentPanel: unknown;
  _context: unknown;
  _extensionUri: vscode.Uri;
  update(): Promise<void>;
  onReceiveMessage(raw: unknown): void;
}


suite('Config pages: "Saved" in the header bar', () => {

  const pages = [OBIConfiguration, OBISourceConfiguration, SourceListConfig, DeploymentConfig] as unknown as Page[];
  const [config_page, source_page, filter_page, deployment_page] = pages;
  let info: sinon.SinonStub;
  let error: sinon.SinonStub;

  /** Errors of a save. Others can come from the running extension, which reacts to the reset of the workspace. */
  const save_errors = () => error.args.map(args => String(args[0])).filter(text => /^(Nothing was saved|Saving failed|The token was not stored)/.test(text));

  /** Shows the page in a fake panel; its html */
  function open(page: Page): { html: string } {
    const webview = { html: 'opened', cspSource: 'vscode-webview:', asWebviewUri: (uri: vscode.Uri) => uri };
    page._context = {
      workspaceState: { get: () => undefined, update: async () => undefined },
      secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined }
    };
    page._extensionUri = EXTENSION;
    page.currentPanel = { _panel: { webview } };
    return webview;
  }

  /** The page is rendered asynchronously after a message */
  async function rendered(webview: { html: string }): Promise<string> {
    for (let i = 0; i < 200 && webview.html === 'opened'; i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    const html = webview.html;
    webview.html = 'opened';
    return html;
  }

  setup(async () => {
    await reset_workspace();
    info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    sinon.stub(ProjectState, 'update').resolves();
    sinon.stub(LocalObi, 'check_local_obi').returns(undefined as never);
    sinon.stub(SourceListProvider, 'source_list_provider').value({ refresh: () => undefined });
  });

  teardown(async () => {
    for (const page of pages)
      page.currentPanel = undefined;
    sinon.restore();
    await reset_workspace();
  });


  test('shown once after a save, not when the page is only rendered; no notification', async () => {
    OBISourceConfiguration.source_config = 'lib/qrpglesrc/new.rpgle.pgm';
    SourceListConfig.source_list_file = 'Mine.json';
    const saves: [Page, unknown][] = [
      [config_page, { command: 'save_config', target: 'user', panel: 'user_cfg', panel_tab: 'tab-1', data: { connection: { 'ssh-user': 'U' } }, unset: [] }],
      [source_page, { command: 'save_config', settings: {}, source_cmds: {}, steps: [] }],
      [filter_page, { command: 'save_config', data: [] }],
      [deployment_page, { command: 'save', data: { 'i-releaser': { url: 'http://host:1', 'default-workflow': '', workflows: [], project: '', 'run-stages': [], 'main-branch': '', 'auth-token': '' } } }]
    ];
    for (const [page, message] of saves) {
      const webview = open(page);
      await page.update();
      assert.doesNotMatch(await rendered(webview), SAVED, 'opened');

      page.onReceiveMessage(message);
      if (page === config_page || page === source_page)
        page.onReceiveMessage({ command: 'reload' });   // sent by the page script
      const html = await rendered(webview);
      assert.match(html, SAVED);
      assert.match(html, /id="cfg_dirty" hidden/);

      await page.update();
      assert.doesNotMatch(await rendered(webview), SAVED, 'rendered again');
    }
    assert.ok(info.notCalled);
    assert.deepStrictEqual(save_errors(), []);
  });


  test('a failed save: an error, never "Saved"; the page keeps what was entered', async () => {
    fs.writeFileSync(path.join(Workspace.get_workspace(), Constants.OBI_SOURCE_CONFIG_FILE), 'broken = \n');
    OBISourceConfiguration.source_config = 'lib/qrpglesrc/new.rpgle.pgm';
    const webview = open(source_page);
    source_page.onReceiveMessage({ command: 'save_config', settings: {}, source_cmds: {}, steps: [] });
    source_page.onReceiveMessage({ command: 'reload' });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.strictEqual(save_errors().length, 1);
    assert.strictEqual(webview.html, 'opened', 'not rendered again');

    // Save of the configuration page writes the project and the user file: one of them fails
    const config = open(config_page);
    const save_config = sinon.stub(OBIConfiguration, 'save_config');
    save_config.onFirstCall().throws(new Error('project')).onSecondCall().callThrough();
    const save = () => {
      for (const target of ['project', 'user'])
        config_page.onReceiveMessage({ command: 'save_config', target, panel: 'user_cfg', panel_tab: 'tab-1', data: { connection: { 'ssh-user': 'U' } }, unset: [] });
      config_page.onReceiveMessage({ command: 'reload' });
    };
    save();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.strictEqual(save_errors().length, 2);
    assert.strictEqual(config.html, 'opened', 'not rendered again');

    // Deleting a source config fails too: the next save still shows "Saved"
    config_page.onReceiveMessage({ command: 'delete_source_config', source: 'lib/qrpglesrc/new.rpgle.pgm' });
    config_page.onReceiveMessage({ command: 'reload' });
    assert.strictEqual(save_errors().length, 3);
    sinon.assert.calledTwice(save_config);
    save_config.resetBehavior();
    save_config.callThrough();
    save();
    assert.match(await rendered(config), SAVED);
  });
});

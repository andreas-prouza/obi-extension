import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { OBITools } from '../../extension/utilities/OBITools';
import { Workspace } from '../../extension/utilities/Workspace';
import { DeploymentConfig } from '../../webview/deployment/DeploymentConfig';
import { Constants } from '../../shared/Constants';
import { run_in_page, wait_for } from './page_fixture';
import { reset_workspace } from './workspace_fixture';


const OLD_URL = 'http://old:8011';
const NEW_URL = 'http://new:8011';


suite('i-Releaser config page: removing the stored token', () => {

  let secrets: Map<string, string>;
  let error: sinon.SinonStub;

  const toml_file = () => path.join(Workspace.get_workspace(), Constants.DEPLOYMENT_CONFIG_FILE);
  const settings = () => DeploymentConfig.get_deployment_config()['i-releaser'];

  setup(async () => {
    await reset_workspace();
    await fse.outputFile(toml_file(), `# comment\n[i-releaser]\nurl = "${OLD_URL}"\ndefault-workflow = "A"\n`);
    secrets = new Map();
    const context = {
      ...OBITools.ext_context,
      extensionUri: vscode.Uri.file(Constants.EXTENSION_ROOT),
      secrets: {
        get: async (key: string) => secrets.get(key),
        store: async (key: string, value: string) => { secrets.set(key, value); },
        delete: async (key: string) => { secrets.delete(key); }
      }
    } as unknown as vscode.ExtensionContext;
    sinon.stub(OBITools, 'ext_context').value(context);
    error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    await DeploymentConfig.store_auth_token(OLD_URL, 'old token');
    await DeploymentConfig.store_auth_token(NEW_URL, 'token of the other URL');
  });

  teardown(async () => {
    DeploymentConfig.currentPanel?.dispose();
    sinon.restore();
    await reset_workspace();
  });

  /** Opens the real page and runs `script` in it */
  async function open_page(script: string): Promise<vscode.Webview> {
    await DeploymentConfig.render(OBITools.ext_context!);
    const webview = DeploymentConfig.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    run_in_page(webview, script);
    return webview;
  }


  test('saves what was changed on the page; the token of the saved URL is removed, a typed one isn\'t stored', async function () {
    this.timeout(30000);
    const webview = await open_page(`
      enter('i-releaser|url', '${NEW_URL}');
      enter('i-releaser|workflows', 'A\\nB');
      enter('i-releaser|auth-token', 'typed');
      click('#delete_auth_token');
    `);
    assert.ok(await wait_for(() => /class="cfg-saved"/.test(webview.html)), '"Saved"');
    assert.strictEqual(settings().url, NEW_URL);
    assert.deepStrictEqual(settings().workflows, ['A', 'B']);
    assert.strictEqual(await DeploymentConfig.get_auth_token(OLD_URL), undefined);
    assert.strictEqual(await DeploymentConfig.get_auth_token(NEW_URL), 'token of the other URL');
    assert.ok(!(await fse.readFile(toml_file(), 'utf8')).includes('typed'));
    assert.ok(error.notCalled);
  });


  test('without changes the file is not written', async function () {
    this.timeout(30000);
    const before = await fse.readFile(toml_file(), 'utf8');
    const webview = await open_page(`click('#delete_auth_token');`);
    assert.ok(await wait_for(() => !webview.html.includes('id="delete_auth_token"')), 'rendered again, without the button');
    assert.strictEqual(await DeploymentConfig.get_auth_token(OLD_URL), undefined);
    assert.strictEqual(await fse.readFile(toml_file(), 'utf8'), before);
    assert.doesNotMatch(webview.html, /class="cfg-saved"/);
  });


  test('if saving fails, the token stays and the page keeps what was entered', async function () {
    this.timeout(30000);
    const write = sinon.stub(DeploymentConfig as unknown as { write_config(data: unknown): void }, 'write_config').throws(new Error('disk full'));
    const webview = await open_page(`
      enter('i-releaser|main-branch', 'develop');
      click('#delete_auth_token');
    `);
    const shown = webview.html;
    assert.ok(await wait_for(() => error.called), 'error shown');
    assert.ok(write.calledOnce);
    assert.strictEqual(await DeploymentConfig.get_auth_token(OLD_URL), 'old token');
    assert.strictEqual(webview.html, shown);
  });
});

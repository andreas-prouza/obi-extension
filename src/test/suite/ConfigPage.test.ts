import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { AppConfig, SourceConfigList } from '../../extension/config/AppConfig';
import { ExtendedSourceProcessingList } from '../../extension/config/EspConfig';
import { ProjectState } from '../../extension/ProjectState';
import { LocalObi } from '../../extension/obi/LocalObi';
import { DirTool } from '../../extension/utilities/DirTool';
import { Workspace } from '../../extension/utilities/Workspace';
import { OBIConfiguration } from '../../webview/controller/OBIConfiguration';
import { OBISourceConfiguration } from '../../webview/controller/OBISourceConfiguration';
import { Constants } from '../../shared/Constants';
import { ask_page, run_in_page, wait_for } from './page_fixture';
import { reset_workspace } from './workspace_fixture';


const EXTENSION = vscode.Uri.file(Constants.EXTENSION_ROOT);
const ESP_FILES = [Constants.EXTENDED_SOURCE_PROCESS_CONFIG, Constants.EXTENDED_SOURCE_PROCESS_CONFIG_USER];
const file = (relative: string) => path.join(Workspace.get_workspace(), relative);

const context = {
  subscriptions: [],
  workspaceState: { get: () => undefined, update: async () => undefined },
  secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined }
} as unknown as vscode.ExtensionContext;


suite('Configuration page: adding and deleting entries', () => {

  let error: sinon.SinonStub;

  setup(async () => {
    await reset_workspace();
    for (const esp of ESP_FILES)
      fs.rmSync(file(esp), { force: true });
    AppConfig.reset();
    error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    sinon.stub(ProjectState, 'update').resolves();
  });

  teardown(async () => {
    OBIConfiguration.currentPanel?.dispose();
    sinon.restore();
    await reset_workspace();
    AppConfig.reset();
  });


  /** Opens the real page in a webview and runs `script` in it */
  async function open_page(script: string): Promise<void> {
    sinon.stub(LocalObi, 'check_local_obi').returns('');
    await OBIConfiguration.render(context, EXTENSION);
    const webview = OBIConfiguration.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    run_in_page(webview, script);
  }

  const rules = (user: boolean) => new ExtendedSourceProcessingList(user).extended_source_processing;


  test('Add rule (Extended compile) keeps what was entered before, in both scopes', async function () {
    this.timeout(30000);
    await open_page(`
      enter('project|general|local-base-dir', '/entered/in/project');
      click('#user_cfg-view .add_new_esp_block');
    `);
    assert.ok(await wait_for(() => rules(true).length === 1), 'rule added');
    assert.strictEqual(rules(false).length, 0);
    assert.strictEqual(AppConfig.get_project_app_config(Workspace.get_workspace_uri()).general['local-base-dir'], '/entered/in/project');
  });


  test('a field that isn\'t JSON: nothing is saved, the rule keeps its conditions', async function () {
    this.timeout(30000);
    fs.writeFileSync(file(Constants.EXTENDED_SOURCE_PROCESS_CONFIG), '[[extended_source_processing]]\nconditions = { SOURCE = ["lib/*"] }\nsteps = []\n');
    const before = ESP_FILES.concat(Constants.OBI_APP_CONFIG_FILE).map(name => fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : undefined);
    sinon.stub(OBIConfiguration as unknown as { run_connection_test(): void }, 'run_connection_test');
    const received = sinon.spy(OBIConfiguration as unknown as { handle_message(message: { command: string }): void }, 'handle_message');
    await open_page(`
      enter('project|esp|0|conditions', '{ "SOURCE": [');
      click('#project_cfg-view .add_step_to_esp');
      click('#save_config');
      // Sent last: everything before it was handled
      click('.test_connection');
    `);
    assert.ok(await wait_for(() => received.called), 'page script ran');
    assert.deepStrictEqual(received.args.map(([message]) => message.command), ['test_connection']);
    assert.deepStrictEqual(ESP_FILES.concat(Constants.OBI_APP_CONFIG_FILE).map(name => fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : undefined), before);
  });


  test('after a failed save the entry is not added, and the page is not rendered again', async () => {
    sinon.stub(LocalObi, 'check_local_obi').returns('');
    const webview = { html: 'opened', cspSource: 'vscode-webview:', asWebviewUri: (uri: vscode.Uri) => uri };
    const page = OBIConfiguration as unknown as { currentPanel: unknown; _context: unknown; _extensionUri: vscode.Uri; onReceiveMessage(raw: unknown): void };
    page._context = context;
    page._extensionUri = EXTENSION;
    page.currentPanel = { _panel: { webview }, dispose: () => { page.currentPanel = undefined; } };

    const save = sinon.stub(OBIConfiguration, 'save_config').onFirstCall().throws(new Error('project'));
    save.callThrough();
    const add = () => {
      page.onReceiveMessage({ command: 'save_config', target: 'project', data: {} });
      page.onReceiveMessage({ command: 'add_esp_block', user_project: 'user' });
      page.onReceiveMessage({ command: 'reload' });
    };
    add();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.strictEqual(error.args.filter(([text]) => String(text).startsWith('Saving failed')).length, 1);
    assert.strictEqual(rules(true).length, 0);
    assert.strictEqual(webview.html, 'opened');

    // The next try works
    add();
    assert.ok(await wait_for(() => webview.html !== 'opened'), 'rendered');
    assert.strictEqual(rules(true).length, 1);
    assert.match(webview.html, /class="cfg-saved"/);
  });


  test('the error banner shows local-obi-dir as text, never as HTML', async () => {
    const config = structuredClone(AppConfig.get_app_config());
    config.general['local-obi-dir'] = '/x<b id="injected">y</b>';
    sinon.stub(AppConfig, 'get_app_config').returns(config);
    await OBIConfiguration.render(context, EXTENSION);
    const html = OBIConfiguration.currentPanel?.['_panel'].webview.html ?? '';
    assert.ok(html.includes('/x&lt;b id=&quot;injected&quot;&gt;y&lt;/b&gt;'), 'banner');
    assert.ok(!html.includes('<b id="injected">'));
  });
});


suite('Configuration pages: rows for a new entry', () => {

  const SOURCE = 'lib/qrpglesrc/new.rpgle.pgm';

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    sinon.stub(ProjectState, 'update').resolves();
    sinon.stub(LocalObi, 'check_local_obi').returns('');
  });

  teardown(async () => {
    OBIConfiguration.currentPanel?.dispose();
    OBISourceConfiguration.currentPanel?.dispose();
    sinon.restore();
    await reset_workspace();
    AppConfig.reset();
  });

  async function config_page(): Promise<vscode.Webview> {
    await OBIConfiguration.render(context, EXTENSION);
    const webview = OBIConfiguration.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    return webview;
  }

  async function source_page(): Promise<vscode.Webview> {
    await OBISourceConfiguration.render(context, EXTENSION, SOURCE);
    const webview = OBISourceConfiguration.currentPanel?.['_panel'].webview;
    assert.ok(webview);
    return webview;
  }

  const saved = (webview: vscode.Webview) => wait_for(() => webview.html.includes('class="cfg-saved"'));
  /** As plain objects: the tables of a TOML file have no prototype */
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const project = () => plain(AppConfig.get_project_app_config(Workspace.get_workspace_uri()).global);
  const user = () => plain(AppConfig.get_user_app_config(Workspace.get_workspace_uri()).global);
  const source = () => plain(DirTool.read_toml_strict<SourceConfigList>(file(Constants.OBI_SOURCE_CONFIG_FILE)) ?? {})[SOURCE];


  test('Save stores what was entered there, in both scopes', async function () {
    this.timeout(30000);
    const before = project();
    const webview = await config_page();
    run_in_page(webview, `
      for (const scope of ['project', 'user']) {
        enter('new_global_variable_key_' + scope, ' NEW_LIBL ');
        enter('new_global_variable_value_' + scope, 'LIB1\\nLIB2');
        enter('new_global_variable_type_' + scope, 'list');
        enter('new_global_cmd_key_' + scope, 'new-cmd');
        enter('new_global_cmd_value_' + scope, 'cl "DSPLIBL"');
        enter('new_compile_cmd_key_' + scope, 'new.rpgle');
        enter('new_compile_cmd_value_' + scope, 'CRTBNDRPG');
        enter('new_global_step_key_' + scope, 'new.rpgle');
        enter('new_global_step_value_' + scope, 'global.cmds.new-cmd\\nglobal.compile-cmds."new.rpgle"');
        enter('add_language_settings_name_' + scope, scope === 'user' ? 'new.rpgle' : 'pf.file');
      }
      click('#save_config');
    `);
    assert.ok(await saved(webview), 'saved');
    for (const global of [project(), user()]) {
      assert.deepStrictEqual(global.variables?.NEW_LIBL, ['LIB1', 'LIB2']);
      assert.strictEqual(global.cmds?.['new-cmd'], 'cl "DSPLIBL"');
      assert.strictEqual(global['compile-cmds']?.['new.rpgle'], 'CRTBNDRPG');
      assert.deepStrictEqual(global.steps?.['new.rpgle'], ['global.cmds.new-cmd', 'global.compile-cmds."new.rpgle"']);
    }
    // The other entries stay, and an existing language keeps its settings
    assert.deepStrictEqual(Object.keys(project().cmds ?? {}), [...Object.keys(before.cmds ?? {}), 'new-cmd']);
    assert.ok(before.settings?.language?.['pf.file']);
    assert.deepStrictEqual(project().settings?.language, before.settings.language);
    // A user config with nothing but a language
    assert.deepStrictEqual(Object.keys(user().settings?.language ?? {}), ['new.rpgle']);

    // The next save keeps them, and writes no empty tables
    webview.html = '';
    await OBIConfiguration.update();
    const [project_file, user_file] = [project(), user()];
    run_in_page(webview, `click('#save_config');`);
    assert.ok(await saved(webview), 'saved again');
    assert.deepStrictEqual([project(), user()], [project_file, user_file]);
  });


  test('Save without a new entry adds no empty tables to the user config', async function () {
    this.timeout(30000);
    const webview = await config_page();
    run_in_page(webview, `click('#save_config');`);
    assert.ok(await saved(webview), 'saved');
    assert.strictEqual(user().settings, undefined);
    assert.strictEqual(user().variables, undefined);
  });


  test('Add and Delete store the other rows too', async function () {
    this.timeout(30000);
    const webview = await config_page();
    run_in_page(webview, `
      enter('new_global_cmd_key_user', 'other-cmd');
      enter('new_global_variable_key_project', 'NEW_VAR');
      enter('new_global_variable_value_project', 'a "quoted" value');
      click('.add_global_variable[config="project"]');
    `);
    assert.ok(await saved(webview), 'added');
    assert.strictEqual(project().variables?.NEW_VAR, 'a "quoted" value');
    assert.deepStrictEqual(user().cmds, { 'other-cmd': '' });

    webview.html = '';
    await OBIConfiguration.update();
    run_in_page(webview, `
      enter('new_compile_cmd_key_project', 'new.rpgle');
      enter('new_compile_cmd_value_project', 'CRTBNDRPG');
      click('.delete_global_variable[project_user="project"][key="global|variables|NEW_VAR"]');
    `);
    assert.ok(await saved(webview), 'deleted');
    assert.ok(!('NEW_VAR' in (project().variables ?? {})));
    assert.strictEqual(project()['compile-cmds']?.['new.rpgle'], 'CRTBNDRPG');
  });


  test('a value without a valid name: nothing is saved, the page says so and keeps it', async function () {
    this.timeout(30000);
    const files = [Constants.OBI_APP_CONFIG_FILE, AppConfig.get_current_profile_app_config_file(), Constants.OBI_SOURCE_CONFIG_FILE];
    const content = () => files.map(name => fs.readFileSync(file(name), 'utf8'));
    const before = content();
    const REFUSED = /^Nothing was saved: the new entry needs a valid name\.$|^Es wurde nichts gespeichert: Der neue Eintrag/;
    const state = `return [document.getElementById('alertBox').textContent, document.activeElement.id];`;

    const asks: [vscode.Webview, string, string, string][] = [];
    const config = await config_page();
    asks.push(
      [config, `enter('new_global_cmd_value_user', 'cl'); click('#save_config');`, 'new_global_cmd_key_user', 'value only'],
      [config, `enter('new_global_step_key_project', '__proto__'); click('#save_config');`, 'new_global_step_key_project', 'prototype key'],
      [config, `
        const add = document.querySelector('.add_language_settings[config="project"]');
        document.getElementById(add.closest('.tab-view').dataset.panel).click();   // its section
        add.click();`, 'add_language_settings_name_project', 'Add with an empty row']);
    for (const [webview, script, field, name] of asks) {
      await OBIConfiguration.update();
      const [text, focused] = await ask_page<string[]>(webview, script + state);
      assert.match(text, REFUSED, name);
      assert.strictEqual(focused, field, name);
    }

    const page = await source_page();
    for (const [script, field] of [
      [`enter('new_source_setting_value', 'x'); click('#save_config');`, 'new_source_setting_key'],
      [`enter('new_source_cmd_key', 'constructor'); click('#save_config');`, 'new_source_cmd_key'],
      [`click('#add_source_cmd');`, 'new_source_cmd_key']]) {
      await OBISourceConfiguration.update();
      const [text, focused] = await ask_page<string[]>(page, script + state);
      assert.match(text, REFUSED, script);
      assert.strictEqual(focused, field, script);
    }
    assert.deepStrictEqual(content(), before);
  });


  test('source config page: Save, Add and Delete store them too', async function () {
    this.timeout(30000);
    const webview = await source_page();
    run_in_page(webview, `
      enter('new_source_setting_key', 'LIBL');
      enter('new_source_setting_value', 'LIB1\\nLIB2');
      enter('new_source_setting_type', 'list');
      enter('new_source_cmd_key', 'new-cmd');
      enter('new_source_cmd_value', 'cl "DSPLIBL"');
      click('#save_config');
    `);
    assert.ok(await saved(webview), 'saved');
    assert.deepStrictEqual(source(), { 'source-cmds': { 'new-cmd': 'cl "DSPLIBL"' }, settings: { LIBL: ['LIB1', 'LIB2'] }, steps: [] });

    webview.html = '';
    await OBISourceConfiguration.update();
    run_in_page(webview, `
      enter('new_source_cmd_key', 'second-cmd');
      enter('new_source_setting_key', 'ACTGRP');
      enter('new_source_setting_value', '*NEW');
      click('#add_source_setting');
    `);
    assert.ok(await saved(webview), 'added');
    assert.deepStrictEqual(source(), { 'source-cmds': { 'new-cmd': 'cl "DSPLIBL"', 'second-cmd': '' }, settings: { LIBL: ['LIB1', 'LIB2'], ACTGRP: '*NEW' }, steps: [] });

    webview.html = '';
    await OBISourceConfiguration.update();
    run_in_page(webview, `
      enter('new_source_setting_key', 'TGTRLS');
      enter('new_source_setting_value', '*CURRENT');
      click('.delete_source_cmd[key="second-cmd"]');
    `);
    assert.ok(await saved(webview), 'deleted');
    assert.deepStrictEqual(source(), { 'source-cmds': { 'new-cmd': 'cl "DSPLIBL"' }, settings: { LIBL: ['LIB1', 'LIB2'], ACTGRP: '*NEW', TGTRLS: '*CURRENT' }, steps: [] });
  });
});

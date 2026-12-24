import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { RefreshCommands } from '../../extension/obi/RefreshCommands';
import { BuildListFile } from '../../extension/obi/BuildListFile';
import { LocalObi } from '../../extension/obi/LocalObi';
import { RegisteredViews } from '../../extension/obi/BuildViews';
import { RemoteBuild } from '../../extension/obi/RemoteBuild';
import { OBICommands } from '../../extension/obi/OBICommands';
import { BuildViews } from '../../extension/obi/BuildViews';
import { BranchBuild } from '../../extension/obi/BranchBuild';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { Constants } from '../../shared/Constants';
import { BuildSummary } from '../../webview/show_changes/BuildSummary';
import { CompileList } from '../../shared/CompileList';
import { reset_workspace } from './workspace_fixture';


const CURRENT = '.obi/build-output/compile-list.json';
const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';

const file = (relative: string) => path.join(Workspace.get_workspace(), relative);
const read = (relative: string = CURRENT): CompileList => fse.readJsonSync(file(relative));

/** The build list of HELLO with the commands of the current configuration, built successfully, and its stamp */
async function built_list(): Promise<CompileList> {
  BuildListFile.write_compile_list(file(CURRENT), { timestamp: 't', compiles: [{ level: 1, sources: [{ source: HELLO, cmds: [{ cmd: 'OLD', status: 'new' }] }] }] });
  const update = sinon.stub(vscode.window, 'showWarningMessage').callsFake(async (...args: unknown[]) => args[2] as vscode.MessageItem);
  await RefreshCommands.refresh_command();
  update.restore();

  const list = read();
  for (const cmd of list.compiles[0].sources[0].cmds!)
    Object.assign(cmd, { status: 'success', joblog: 'J' });
  BuildListFile.write_compile_list(file(CURRENT), list);
  return list;
}

/** A compile option changes: DBGVIEW(*ALL) → DBGVIEW(*LIST) in the CRTBNDRPG command */
async function change_config(): Promise<void> {
  const config = file(Constants.OBI_APP_CONFIG_FILE);
  await fse.writeFile(config, (await fse.readFile(config, 'utf8')).replace('DBGVIEW = "*ALL"', 'DBGVIEW = "*LIST"'));
  AppConfig.reset();
}


suite('Update the build commands from the configuration', () => {

  let original_views: BuildViews | undefined;

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    sinon.stub(AppConfig, 'attributes_missing').returns(false);
    original_views = RegisteredViews.current;
    BuildSummary['_current_compile_output_folder'] = undefined;
  });

  teardown(async () => {
    sinon.restore();
    RegisteredViews.current = original_views;
    await vscode.workspace.getConfiguration('obi').update('build.refreshCommands', undefined, vscode.ConfigurationTarget.Global);
    AppConfig.reset();
  });


  test('the stamp changes with a compile option and the profile config, not with a secret variable', async () => {
    const stamp = RefreshCommands.current_stamp();
    const config = file(Constants.OBI_APP_CONFIG_FILE);

    await fse.appendFile(config, '\n[global.variables]\nMY_VAR = "1"\n');
    AppConfig.reset();
    const with_variable = RefreshCommands.current_stamp();
    assert.notStrictEqual(with_variable, stamp, 'a variable is part of it');

    await fse.appendFile(config, 'secret_password = "x"\n');
    AppConfig.reset();
    assert.strictEqual(RefreshCommands.current_stamp(), with_variable, 'secret variables are not part of it');

    await change_config();
    assert.notStrictEqual(RefreshCommands.current_stamp(), stamp);
  });


  test('Preview build stamps the list; a list without stamp is never out of date', async () => {
    BuildListFile.write_compile_list(file(CURRENT), { timestamp: 't', compiles: [] });
    assert.ok(!RefreshCommands.is_outdated(read()));

    RefreshCommands.stamp_current_list();
    assert.strictEqual(read().config_stamp, RefreshCommands.current_stamp());
    assert.ok(!RefreshCommands.is_outdated(read()));

    await change_config();
    assert.ok(RefreshCommands.is_outdated(read()));
  });


  test('update: changed commands are new; the summary shows the banner only while out of date', async () => {
    await built_list();
    await change_config();
    const render = () => BuildSummary['generate_html'](vscode.Uri.file(Constants.EXTENSION_ROOT), { asWebviewUri: (uri: vscode.Uri) => uri, cspSource: 'x' } as unknown as vscode.Webview);
    assert.match(render(), /id="config_outdated"/);

    const ask = sinon.stub(vscode.window, 'showWarningMessage').callsFake(async (...args: unknown[]) => args[2] as vscode.MessageItem);
    await RefreshCommands.refresh_command();

    assert.match(String(ask.firstCall.args[0]), /^1 commands of 1 sources change\./);
    assert.match(String((ask.firstCall.args[1] as vscode.MessageOptions).detail), /1 sources that were built successfully must be built again/);
    const [chgatr, crtbndrpg] = read().compiles[0].sources[0].cmds!;
    assert.deepStrictEqual([chgatr.status, chgatr.joblog], ['success', 'J'], 'the same command keeps its result');
    assert.match(String(crtbndrpg.cmd), /DBGVIEW\(\*LIST\)/);
    assert.deepStrictEqual([crtbndrpg.status, crtbndrpg.joblog], ['new', undefined]);
    assert.strictEqual(read().config_stamp, RefreshCommands.current_stamp());
    assert.ok(!/id="config_outdated"/.test(render()));
  });


  test('cancelled or nothing changed: the list stays; Show changes opens a diff first', async () => {
    const before = await built_list();
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);

    await RefreshCommands.refresh_command();
    assert.ok(info.calledWith('The build commands are up to date.'));

    await change_config();
    const diff = sinon.stub(vscode.commands, 'executeCommand').callThrough().withArgs('vscode.diff').resolves();
    const ask = sinon.stub(vscode.window, 'showWarningMessage');
    ask.onFirstCall().resolves('Show changes' as unknown as vscode.MessageItem);
    ask.onSecondCall().resolves(undefined);
    await RefreshCommands.refresh_command();

    assert.ok(diff.calledOnce);
    assert.strictEqual((ask.secondCall.args[1] as vscode.MessageOptions).modal, false, 'asked again, not modal: the diff stays usable');
    assert.deepStrictEqual(ask.secondCall.args.slice(2), ['Update']);
    assert.deepStrictEqual(read().compiles, before.compiles);
  });


  test('before a build (ask): update and build, or build as it is; never: no question', async () => {
    await built_list();
    await change_config();
    const list = read();
    const ask = sinon.stub(vscode.window, 'showWarningMessage');

    ask.resolves('Build as it is' as unknown as vscode.MessageItem);
    assert.strictEqual(await RefreshCommands.before_build(list, CURRENT), list);

    ask.resolves('Update and build' as unknown as vscode.MessageItem);
    const updated = await RefreshCommands.before_build(list, CURRENT);
    assert.match(String(updated?.compiles[0].sources[0].cmds![1].cmd), /DBGVIEW\(\*LIST\)/);
    assert.strictEqual(updated?.config_stamp, RefreshCommands.current_stamp());

    ask.resolves(undefined);
    assert.strictEqual(await RefreshCommands.before_build(list, CURRENT), undefined, 'cancelled');

    ask.resetHistory();
    await vscode.workspace.getConfiguration('obi').update('build.refreshCommands', 'never', vscode.ConfigurationTarget.Global);
    assert.strictEqual(await RefreshCommands.before_build(list, CURRENT), list);
    // Only the question of the refresh: the stub catches every warning of the window, also those of background work
    assert.ok(!ask.getCalls().some(call => /configuration changed since this build list/.test(String(call.args[0]))),
      ask.getCalls().map(call => String(call.args[0])).join('\n'));
  });


  test('Continue build of an out-of-date list builds the updated commands', async () => {
    const list = await built_list();
    list.compiles[0].sources[0].cmds![1].status = 'failed';
    BuildListFile.write_compile_list(file(CURRENT), list);
    await change_config();
    RegisteredViews.register({
      run_finished: () => undefined, last_build_changed: () => undefined, show_build_summary: () => undefined,
      update_build_summary: async () => undefined, show_current_results: async () => undefined, shown_compile_list: () => CURRENT,
      apply_history_retention: async () => 0, reveal_history_build: async () => undefined,
    });
    sinon.stub(vscode.window, 'showWarningMessage').resolves('Update and build' as unknown as vscode.MessageItem);
    const run = sinon.stub(RemoteBuild, 'run_build_process').resolves(undefined);

    await OBICommands.rerun_build([], {});

    assert.deepStrictEqual(run.firstCall.args, [[HELLO], false]);
    assert.match(String(read().compiles[0].sources[0].cmds![1].cmd), /DBGVIEW\(\*LIST\)/);
  });


  test('a local OBI without refresh_cmds: an error with the Update button', async () => {
    BuildListFile.write_compile_list(file(CURRENT), { timestamp: 't', compiles: [{ level: 1, sources: [{ source: HELLO, cmds: [] }] }] });
    const real = AppConfig.get_app_config();
    sinon.stub(AppConfig, 'get_app_config').returns({ ...real, general: { ...real.general, 'local-obi-dir': '/obi' } } as unknown as AppConfig);
    sinon.stub(LocalObi, 'without_local_obi').returns(false);
    sinon.stub(BranchBuild, 'local_backend_version').returns(6);
    const error = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);

    await RefreshCommands.refresh_command();

    assert.match(String(error.firstCall.args[0]), /too old to update build commands \(version 7 needed\)/);
    assert.ok(error.firstCall.args.includes('Update' as unknown as vscode.MessageItem));
  });
});

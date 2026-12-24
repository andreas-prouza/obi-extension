import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { confirm_run } from '../../extension/utilities/ConfirmRun';
import { BuildListFile } from '../../extension/obi/BuildListFile';
import { RemoteBuild } from '../../extension/obi/RemoteBuild';
import { RemoteProject } from '../../extension/obi/RemoteProject';
import { SSH_Tasks } from '../../extension/utilities/SSH_Tasks';
import { OperationLock } from '../../extension/utilities/OperationLock';
import { AppConfig } from '../../extension/config/AppConfig';
import { Constants } from '../../shared/Constants';


interface Manifest {
  contributes: {
    commands: { command: string }[];
    keybindings: { command: string; when: string }[];
    walkthroughs: { steps: { media: { markdown: string } }[] }[];
  };
}

const manifest = JSON.parse(fs.readFileSync(path.join(Constants.EXTENSION_ROOT, 'package.json'), 'utf8')) as Manifest;


suite('Settings, walkthrough and keybindings', () => {

  teardown(async () => {
    sinon.restore();
    await vscode.workspace.getConfiguration('obi').update('build.confirmRun', undefined, vscode.ConfigurationTarget.Global);
  });


  test('defaults when nothing is configured', () => {
    assert.strictEqual(ExtensionSettings.log_write_files(), true);
    assert.strictEqual(ExtensionSettings.log_max_file_size_mb(), 5);
    assert.strictEqual(ExtensionSettings.build_reveal_output(), 'onError');
    assert.strictEqual(ExtensionSettings.confirm('build.confirmRun'), true);
    assert.strictEqual(ExtensionSettings.confirm('deployment.confirmRunStage'), true);
    assert.strictEqual(ExtensionSettings.status_bar_enabled(), true);
    assert.strictEqual(ExtensionSettings.build_history_max_builds(), 100);
    assert.strictEqual(ExtensionSettings.build_history_max_age_days(), 0);
    assert.strictEqual(ExtensionSettings.build_history_limit_configured(), false);
  });


  async function run_until_remote_check(): Promise<sinon.SinonStub> {
    const question = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    sinon.stub(AppConfig, 'get_app_config').returns({ general: { 'remote-base-dir': 'proj', 'remote-obi-dir': '/obi' }, connection: { 'remote-host': 'host' } } as unknown as AppConfig);
    sinon.stub(RemoteProject, 'get_remote_obi_python_path').resolves('/obi/venv/bin/python');
    const pase = sinon.stub(RemoteProject, 'check_remote_pase').resolves(false);
    sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    sinon.stub(SSH_Tasks, 'connect').resolves();
    sinon.stub(OperationLock, 'token').get(() => new vscode.CancellationTokenSource().token);
    await RemoteBuild.run_build_process(['lib/qrpglesrc/a.rpgle.pgm']).catch(() => undefined);
    return Object.assign(question, { pase });
  }


  test('the copybooks of the build list without build steps are uploaded with the sources to build', async () => {
    sinon.stub(AppConfig, 'get_app_config').returns({ general: { 'remote-base-dir': 'proj', 'remote-obi-dir': '/obi' }, connection: { 'remote-host': 'host' } } as unknown as AppConfig);
    sinon.stub(RemoteProject, 'get_remote_obi_python_path').resolves('/obi/venv/bin/python');
    sinon.stub(RemoteProject, 'check_remote_pase').resolves(true);
    sinon.stub(RemoteProject, 'check_remote').resolves(true);
    sinon.stub(BuildListFile, 'get_sources_without_commands_from_compile_list').returns(['lib/qcpysrc/c.rpgle.cpy', 'lib/qrpglesrc/a.rpgle.pgm']);
    const upload = sinon.stub(SSH_Tasks, 'transferSources').rejects(new Error('stop after the upload'));
    sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
    sinon.stub(OperationLock, 'token').get(() => new vscode.CancellationTokenSource().token);

    await RemoteBuild.run_build_process(['lib/qrpglesrc/a.rpgle.pgm'], true).catch(() => undefined);

    assert.deepStrictEqual(upload.firstCall?.args[0], ['lib/qrpglesrc/a.rpgle.pgm', 'lib/qcpysrc/c.rpgle.cpy']);
  });


  test('obi.build.confirmRun: the question before a build can be turned off', async () => {
    const asked = await run_until_remote_check();
    assert.ok(asked.calledOnce, 'asks by default');
    assert.ok((asked as unknown as { pase: sinon.SinonStub }).pase.notCalled, 'not confirmed: nothing happens');
    sinon.restore();

    await vscode.workspace.getConfiguration('obi').update('build.confirmRun', false, vscode.ConfigurationTarget.Global);
    const not_asked = await run_until_remote_check();
    assert.ok(not_asked.notCalled);
    assert.ok((not_asked as unknown as { pase: sinon.SinonStub }).pase.calledOnce, 'the build goes on');
  });


  test('"Build, don\'t ask again" builds and turns the question off', async () => {
    const question = sinon.stub(vscode.window, 'showWarningMessage').resolves("Build, don't ask again" as never);
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    assert.ok(await confirm_run('build.confirmRun', 'Build 1 source on host?', 'Build'));
    assert.deepStrictEqual(question.firstCall.args.slice(2), ['Build', "Build, don't ask again"]);
    assert.strictEqual(vscode.workspace.getConfiguration('obi').inspect('build.confirmRun')?.globalValue, false);
    assert.match(String(info.firstCall.args[0]), /obi\.build\.confirmRun/);
    assert.ok(ExtensionSettings.confirm('deployment.confirmRunStage'), 'the other question stays');

    assert.ok(await confirm_run('build.confirmRun', 'Build 1 source on host?', 'Build'));
    assert.ok(question.calledOnce, 'not asked again');
  });


  test('the walkthrough files and the commands of the keybindings exist', () => {
    const commands = manifest.contributes.commands.map(command => command.command);
    for (const step of manifest.contributes.walkthroughs[0].steps)
      assert.ok(fs.existsSync(path.join(Constants.EXTENSION_ROOT, step.media.markdown)), step.media.markdown);
    for (const binding of manifest.contributes.keybindings) {
      assert.ok(commands.includes(binding.command), binding.command);
      assert.ok(binding.when.includes('editorTextFocus'), 'not in the file explorer, where VS Code uses the same keys');
    }
  });
});

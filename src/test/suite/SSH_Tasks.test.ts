import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { NodeSSH, SSHExecCommandResponse } from 'node-ssh';
import { SSH_Tasks } from '../../extension/utilities/SSH_Tasks';
import { Workspace } from '../../extension/utilities/Workspace';
import { RemoteProject } from '../../extension/obi/RemoteProject';
import { UserCancelledError } from '../../shared/Errors';
import { logger } from '../../extension/utilities/Logger';


function response(stdout: string, code: number = 0): SSHExecCommandResponse {
  return { code, stdout, stderr: '', signal: null };
}


suite('SSH_Tasks remote paths and commands', () => {

  let exec: sinon.SinonStub;
  const ws_name = () => path.basename(Workspace.get_workspace());

  setup(() => {
    SSH_Tasks.reset_connection_state();
    sinon.stub(SSH_Tasks, 'connect').resolves();
    sinon.stub(SSH_Tasks, 'get_ssh_user').resolves('MAX');
    exec = sinon.stub(NodeSSH.prototype, 'execCommand');
  });

  teardown(() => {
    sinon.restore();
    SSH_Tasks.reset_connection_state();
  });


  test('leading ~ expands to $HOME of the SSH user, other placeholders are replaced everywhere', async () => {
    exec.withArgs('printf %s "$HOME"').resolves(response('/users/MAX'));

    assert.strictEqual(await SSH_Tasks.get_finalized_remote_path('~/proj'), '/users/MAX/proj');
    assert.strictEqual(await SSH_Tasks.get_finalized_remote_path('~'), '/users/MAX');
    assert.strictEqual(await SSH_Tasks.get_finalized_remote_path('my~proj'), 'my~proj');
    assert.strictEqual(await SSH_Tasks.get_finalized_remote_path('/home/$USER/x'), '/home/MAX/x');
    assert.strictEqual(await SSH_Tasks.get_finalized_remote_path('/home/$USERNAME'), '/home/$USERNAME');
    assert.strictEqual(
      await SSH_Tasks.get_finalized_remote_path('${workspaceFolderBasename}/x/${workspaceFolderBasename}'),
      `${ws_name()}/x/${ws_name()}`);
  });


  test('empty $HOME falls back to /home/<user>', async () => {
    exec.withArgs('printf %s "$HOME"').resolves(response(''));
    assert.strictEqual(await SSH_Tasks.get_remote_home(), '/home/MAX');
  });


  test('get_finalized_command quotes the whole command for bash -c', () => {
    assert.strictEqual(SSH_Tasks.get_finalized_command(`cd '/a b' && pwd`), `bash -c 'cd '\\''/a b'\\'' && pwd'`);
  });


  test('cleanup_directory refuses to delete the home directory', async () => {
    exec.withArgs('printf %s "$HOME"').resolves(response('/home/MAX'));
    exec.callsFake(async (cmd: string) => cmd.includes('pwd -P') ? response('/home/MAX') : response('/home/MAX'));
    const error_message = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);

    assert.strictEqual(await SSH_Tasks.cleanup_directory(), false);
    assert.ok(error_message.calledOnce);
    assert.ok(!exec.getCalls().some(call => String(call.args[0]).includes('rm -rf')), 'rm -rf must not be executed');
  });


  test('cleanup_directory deletes a confirmed project folder with a quoted absolute path', async () => {
    exec.callsFake(async (cmd: string) => {
      if (cmd === 'printf %s "$HOME"') return response('/home/MAX');
      if (cmd.includes('pwd -P')) return response('/home/MAX/my proj\n');
      return response('');                                    // marker test -f and rm -rf succeed
    });
    sinon.stub(vscode.window, 'showWarningMessage').resolves('Delete and transfer' as unknown as vscode.MessageItem);

    assert.strictEqual(await SSH_Tasks.cleanup_directory(), true);
    const rm = exec.getCalls().map(call => String(call.args[0])).filter(cmd => cmd.includes('rm -rf'));
    assert.deepStrictEqual(rm, [`bash -c 'rm -rf -- '\\''/home/MAX/my proj'\\'''`]);
  });


  test('cleanup_directory does nothing if the user cancels', async () => {
    exec.callsFake(async (cmd: string) => {
      if (cmd === 'printf %s "$HOME"') return response('/home/MAX');
      if (cmd.includes('pwd -P')) return response('/home/MAX/proj');
      return response('');
    });
    sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);

    await assert.rejects(() => SSH_Tasks.cleanup_directory(), UserCancelledError);
    assert.ok(!exec.getCalls().some(call => String(call.args[0]).includes('rm -rf')));
  });


  test('connect options: keepalive in milliseconds, explicit ready timeout, host key verifier', () => {
    const verifier = () => true;
    const config = SSH_Tasks.build_connect_config({ host: 'host', port: 22, username: 'user', password: 'pwd' }, verifier);
    assert.strictEqual(config.hostVerifier, verifier);
    assert.strictEqual(config.port, 22);
    assert.deepStrictEqual(config.authHandler, ['none', 'password']);
    assert.strictEqual(config.keepaliveInterval, 60000);
    assert.strictEqual(config.keepaliveCountMax, 3);
    assert.strictEqual(config.readyTimeout, 30000);
    assert.strictEqual(config.algorithms, undefined, 'compression not requested');
  });


  test('connect options: compression offers zlib first (compile-list-logs.md)', () => {
    const config = SSH_Tasks.build_connect_config({ host: 'host', port: 22, username: 'user', password: 'pwd', compression: true }, () => true);
    assert.deepStrictEqual(config.algorithms, { compress: ['zlib@openssh.com', 'zlib', 'none'] });
  });


  test('connect options: the agreed compression is logged, no other debug output', () => {
    const info = sinon.spy(logger, 'info');
    const debug = sinon.spy(logger, 'debug');
    const config = SSH_Tasks.build_connect_config({ host: 'host', port: 22, username: 'user', password: 'pwd' }, () => true);
    for (const line of ['Outbound: Sending USERAUTH_REQUEST (password)', 'Handshake: C->S compression: none', 'Handshake: S->C compression: none'])
      config.debug?.(line);
    assert.deepStrictEqual(info.getCalls().map(call => call.args[0]), ['SSH compression: C->S none, S->C none']);
    assert.ok(debug.notCalled);
  });


  test('first transfer (no project on the IBM i): only .obi/etc and the build output, no question, nothing deleted', async () => {
    sinon.stub(RemoteProject, 'check_remote_basics').resolves(false);
    const transfer = sinon.stub(SSH_Tasks, 'transfer_dir').resolves();
    const cleanup = sinon.stub(SSH_Tasks, 'cleanup_directory').resolves(true);
    const warning = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);

    const ws = Workspace.get_workspace();
    fs.mkdirSync(path.join(ws, '.obi', 'build-output'), { recursive: true });
    assert.strictEqual(await RemoteProject.check_remote(), true);
    assert.deepStrictEqual(transfer.getCalls().map(call => call.args[0]), [`${ws}/.obi/etc`, `${ws}/.obi/build-output`]);
    assert.ok(transfer.getCalls().every(call => call.args[1].endsWith(call.args[0].slice(ws.length))));
    assert.ok(cleanup.notCalled);
    assert.ok(warning.notCalled);
    assert.ok(info.calledWithMatch(sinon.match(/configuration is transferred first/)));
  });


  test('Transfer all → Only minimum: without a build output folder (fresh clone) only .obi/etc', async () => {
    const transfer = sinon.stub(SSH_Tasks, 'transfer_dir').resolves();
    sinon.stub(SSH_Tasks, 'cleanup_directory').resolves(true);
    sinon.stub(vscode.window, 'showWarningMessage').resolves('Only minimum' as unknown as vscode.MessageItem);
    sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);

    const ws = Workspace.get_workspace();
    const build_output = path.join(ws, '.obi', 'build-output');
    fs.rmSync(build_output, { recursive: true, force: true });
    assert.strictEqual(await RemoteProject.transfer_project_folder(false), true);
    assert.deepStrictEqual(transfer.getCalls().map(call => call.args[0]), [`${ws}/.obi/etc`]);

    transfer.resetHistory();
    fs.mkdirSync(build_output, { recursive: true });
    assert.strictEqual(await RemoteProject.transfer_project_folder(false), true);
    assert.deepStrictEqual(transfer.getCalls().map(call => call.args[0]), [`${ws}/.obi/etc`, `${ws}/.obi/build-output`]);
  });


  test('first transfer fails: error shown, check_remote reports failure', async () => {
    sinon.stub(RemoteProject, 'check_remote_basics').resolves(false);
    sinon.stub(SSH_Tasks, 'transfer_dir').rejects(new Error('connection lost'));
    sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    const error_message = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);

    assert.strictEqual(await RemoteProject.check_remote(), false);
    assert.ok(error_message.calledWithMatch(sinon.match(/Transfer to the IBM i failed/)));
  });


  test('project on the IBM i: no transfer', async () => {
    sinon.stub(RemoteProject, 'check_remote_basics').resolves(true);
    const transfer = sinon.stub(SSH_Tasks, 'transfer_dir').resolves();
    assert.strictEqual(await RemoteProject.check_remote(), true);
    assert.ok(transfer.notCalled);
  });


});

import assert from 'assert';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { AppConfig } from '../../extension/config/AppConfig';
import { BuildListFile } from '../../extension/obi/BuildListFile';
import { OBICommands } from '../../extension/obi/OBICommands';
import { RemoteBuild } from '../../extension/obi/RemoteBuild';
import { RemoteProject } from '../../extension/obi/RemoteProject';
import { RunningBuild } from '../../extension/obi/RunningBuild';
import { SSH_Tasks } from '../../extension/utilities/SSH_Tasks';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import type { RunningBuildState } from '../../shared/messages/BuildSummaryMessages';
import { BuildSummary } from '../../webview/show_changes/BuildSummary';
import { ask_page } from './page_fixture';
import { reset_workspace } from './workspace_fixture';


const SOURCE = 'lib/qrpglesrc/a.rpgle.pgm';

suite('Running build in the build summary', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
  });

  teardown(() => {
    RunningBuild.finish();
    BuildSummary.currentPanel?.['_panel'].dispose();
    sinon.restore();
  });


  suite('state while a build runs', () => {

    let states: (RunningBuildState | undefined)[];
    let subscription: vscode.Disposable;

    setup(() => {
      states = [];
      subscription = RunningBuild.on_did_change(state => states.push(state));
      sinon.stub(AppConfig, 'get_app_config').returns({ general: { 'remote-base-dir': 'proj', 'remote-obi-dir': '/obi' }, connection: { 'remote-host': 'host' } } as unknown as AppConfig);
      sinon.stub(RemoteProject, 'get_remote_obi_python_path').resolves('/obi/venv/bin/python');
      sinon.stub(RemoteProject, 'check_remote_pase').resolves(true);
      sinon.stub(RemoteProject, 'check_remote').resolves(true);
      sinon.stub(BuildListFile, 'get_sources_without_commands_from_compile_list').returns([]);
      sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    });

    teardown(() => subscription.dispose());


    test('from the start to the download of the results: every step, and the latest output line', async () => {
      sinon.stub(SSH_Tasks, 'transferSources').resolves();
      sinon.stub(RemoteBuild, 'transfer_build_list').resolves();
      sinon.stub(RemoteBuild as unknown as { get_remote_run_cmd: () => Promise<string> }, 'get_remote_run_cmd').resolves('run');
      sinon.stub(SSH_Tasks, 'execute_streaming').callsFake(async (_cmd, options) => { options?.on_line?.('  Run level 1  ', 'stdout'); return 0 as never; });
      sinon.stub(RemoteBuild, 'get_remote_build_output').resolves(undefined);
      sinon.stub(RemoteBuild as unknown as { report_branch_lib_error: () => boolean }, 'report_branch_lib_error').returns(false);

      await RemoteBuild.run_build_process([SOURCE], true);

      assert.deepStrictEqual(states.map(state => state && [state.step, state.line]), [
        ['', ''], ['Check remote project folder', ''], ['Transfer 1 sources', ''], ['Run build on IBM i', ''],
        ['Run build on IBM i', 'Run level 1'], ['Get all outputs back to you', ''], undefined]);
      assert.strictEqual(new Set(states.slice(0, -1).map(state => state?.started)).size, 1, 'one start time');
    });


    test('a failed build ends it too', async () => {
      sinon.stub(SSH_Tasks, 'transferSources').rejects(new Error('connection lost'));
      await assert.rejects(RemoteBuild.run_build_process([SOURCE], true), /connection lost/);
      assert.ok(states.length > 1);
      assert.strictEqual(states.at(-1), undefined);
      assert.strictEqual(RunningBuild.current, undefined);
    });


    test('nothing runs when the question before the build is cancelled', async () => {
      sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
      await RemoteBuild.run_build_process([SOURCE]);
      assert.deepStrictEqual(states, []);
    });
  });


  suite('page', () => {

    const LOCKED = ['#run_build', '#rerun_build', '#add_source', '#refresh_cmds', '.edit_cmd', '.build_source', '.build_source_cmd'];
    const PAGE = `
      const box = document.getElementById('running_build');
      const send = running => window.dispatchEvent(new MessageEvent('message', { data: { command: 'running_build', running } }));
      const state = () => ({
        shown: getComputedStyle(box).display !== 'none',
        texts: ['step', 'line', 'time'].map(name => document.getElementById('running_build_' + name).textContent),
        locked: ${JSON.stringify(LOCKED)}.filter(selector => document.querySelector(selector).disabled),
      });
    `;

    setup(() => {
      sinon.stub(BuildSummary, 'get_compile_list').callsFake(() => ({ timestamp: '2026-11-15T06:30:12.433Z', compiles: [{ level: 1, sources: [
        { source: SOURCE, cmds: [{ cmd: 'CRTBNDRPG', status: 'success' }, { cmd: 'CHGOBJD', status: 'new' }] }] }] }));
    });

    const open = () => {
      BuildSummary.render(vscode.Uri.file(Constants.EXTENSION_ROOT), Workspace.get_workspace_uri());
      return BuildSummary.currentPanel!['_panel'].webview;
    };


    test('no build: no box. A build that starts and ends while the page is open shows and hides it', async function () {
      this.timeout(20000);
      const states = await ask_page<{ shown: boolean; texts: string[]; locked: string[] }[]>(open(), `${PAGE}
        const states = [state()];
        send({ started: Date.now() - 65000, step: 'Transfer 2 sources', line: '' });
        states.push(state());
        send({ started: Date.now() - 65000, step: 'Run build on IBM i', line: '<b>level 1</b>' });
        states.push(state());
        send(undefined);
        states.push(state());
        return states;`);

      assert.deepStrictEqual([states[0].shown, states[0].locked], [false, []]);
      assert.deepStrictEqual(states[1], { shown: true, texts: ['Transfer 2 sources', '', '1:05'], locked: LOCKED });
      assert.deepStrictEqual(states[2], { shown: true, texts: ['Run build on IBM i', '<b>level 1</b>', '1:05'], locked: LOCKED });
      assert.deepStrictEqual([states[3].shown, states[3].locked], [false, []]);
    });


    test('opened during a build: the box is shown at once; its buttons', async function () {
      this.timeout(20000);
      RunningBuild.start();
      RunningBuild.report('Run build on IBM i', 'a "quoted" <line>');
      const cancel = sinon.stub(OBICommands, 'cancel_running');
      const state = await ask_page<{ shown: boolean; texts: string[]; locked: string[]; cancel_locked: boolean }>(open(), `${PAGE}
        const result = state();
        click('#cancel_build');
        return { ...result, cancel_locked: document.getElementById('cancel_build').disabled };`);

      assert.strictEqual(state.shown, true);
      assert.deepStrictEqual(state.texts.slice(0, 2), ['Run build on IBM i', 'a "quoted" <line>']);
      assert.deepStrictEqual(state.locked, LOCKED);
      assert.strictEqual(state.cancel_locked, true);
      assert.ok(cancel.calledOnce);

      RunningBuild.finish();
      BuildSummary.on_message({ command: 'cancel_build' });
      assert.ok(cancel.calledOnce, 'no build any more: another operation is not cancelled');
    });


    test('every change goes to the open page', () => {
      const post = sinon.spy(open(), 'postMessage');
      RunningBuild.start();
      RunningBuild.report('Transfer 2 sources');
      RunningBuild.finish();
      assert.deepStrictEqual(post.args.map(([message]) => { const { command, running } = message as { command: string; running?: RunningBuildState }; return [command, running?.step]; }),
        [['running_build', ''], ['running_build', 'Transfer 2 sources'], ['running_build', undefined]]);
    });
  });
});

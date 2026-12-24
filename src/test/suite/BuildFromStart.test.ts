import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { BuildListFile } from '../../extension/obi/BuildListFile';
import { RegisteredViews } from '../../extension/obi/BuildViews';
import { RemoteBuild } from '../../extension/obi/RemoteBuild';
import { OBICommands } from '../../extension/obi/OBICommands';
import { BuildViews } from '../../extension/obi/BuildViews';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { BuildSummary } from '../../webview/show_changes/BuildSummary';
import { reset_workspace } from './workspace_fixture';


const CURRENT = '.obi/build-output/compile-list.json';
const HISTORY = '.obi/build-history/2026-12-14T10-00-00/compile-list.json';
const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const OTHER = 'prouzalib/qrpglesrc/other.rpgle.pgm';

interface Cmd { cmd: string; status?: string; [key: string]: unknown }
interface List { compiles: { level: number; sources: { source: string; ignore?: boolean; status?: string; cmds: Cmd[] }[] }[]; [key: string]: unknown }


/** A complete build: HELLO built with SQL, OTHER unchecked */
const built = (): List => ({
  timestamp: '2026-12-14 10:00:00',
  custom_data: { 'i-releaser': { id: 7 } },
  compiles: [{ level: 1, sources: [
    { source: HELLO, status: 'success', cmds: [
      { cmd: 'cl -v "RUNSQLSTM SRCSTMF(x)"', status: 'success', updated: 't', joblog: 'J', stdout: 'S' },
      { cmd: 'CRTBNDRPG HELLO', status: 'success', updated: 't', joblog: 'J' },
    ] },
    { source: OTHER, ignore: true, cmds: [{ cmd: 'CRTBNDRPG OTHER', status: 'success' }] },
  ] }],
});

const file = (relative: string) => path.join(Workspace.get_workspace(), relative);
const read = (relative: string): List => fse.readJsonSync(file(relative));


suite('Rerun build', () => {

  let original_views: BuildViews | undefined;
  let shown = CURRENT;

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    sinon.stub(AppConfig, 'attributes_missing').returns(false);
    original_views = RegisteredViews.current;
    shown = CURRENT;
    RegisteredViews.register({
      run_finished: () => undefined,
      last_build_changed: () => undefined,
      show_build_summary: () => undefined,
      update_build_summary: async () => undefined,
      show_current_results: async () => undefined,
      shown_compile_list: () => shown,
      apply_history_retention: async () => 0,
      reveal_history_build: async () => undefined,
    });
  });

  teardown(() => {
    sinon.restore();
    RegisteredViews.current = original_views;
  });


  test('update_compile_list: from the start every command is new and without output; otherwise the build continues', () => {
    BuildListFile.write_compile_list(file(CURRENT), built());

    BuildListFile.update_compile_list([OTHER], {}, CURRENT);
    assert.strictEqual(read(CURRENT).compiles[0].sources[0].cmds[1].status, 'success', 'continue: statuses kept');

    BuildListFile.update_compile_list([OTHER], {}, CURRENT, true);
    const list = read(CURRENT);
    const [hello, other] = list.compiles[0].sources;
    assert.deepStrictEqual(hello.cmds.map(cmd => cmd.status), ['new', 'new']);
    assert.ok(hello.cmds.every(cmd => !('joblog' in cmd) && !('updated' in cmd)));
    assert.strictEqual(other.ignore, true);
    assert.deepStrictEqual(list.custom_data, {}, 'the deployment of the previous run is removed');
  });


  test('a build of the history is reset in the current build list; its own file stays as recorded', () => {
    BuildListFile.write_compile_list(file(HISTORY), built());
    const recorded = read(HISTORY);

    BuildListFile.update_compile_list([OTHER], {}, HISTORY);

    assert.deepStrictEqual(read(CURRENT).compiles[0].sources[0].cmds.map(cmd => cmd.status), ['new', 'new']);
    assert.deepStrictEqual(read(HISTORY), recorded, 'history unchanged, logs included');
    assert.strictEqual(recorded.compiles[0].sources[0].cmds[0].joblog, 'J');
  });


  test('asks first (also with obi.build.confirmRun off), naming the commands that run again; cancelled: nothing is built', async () => {
    BuildListFile.write_compile_list(file(CURRENT), built());
    const ask = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    const run = sinon.stub(RemoteBuild, 'run_build_process').resolves(undefined);

    await OBICommands.rerun_build([OTHER], {}, true);

    assert.ok(ask.calledOnce);
    assert.match(String(ask.firstCall.args[0]), /^Rerun the build of 1 object on /);
    assert.match(String((ask.firstCall.args[1] as vscode.MessageOptions).detail), /2 commands that already succeeded run again, including SQL scripts/);
    assert.ok(run.notCalled);
    assert.strictEqual(read(CURRENT).compiles[0].sources[0].cmds[1].status, 'success', 'cancelled: the list is unchanged');
  });


  test('confirmed: every checked source is built, without the second question of obi.build.confirmRun', async () => {
    BuildListFile.write_compile_list(file(CURRENT), built());
    sinon.stub(vscode.window, 'showWarningMessage').callsFake(async (...args: unknown[]) => args[2] as vscode.MessageItem);
    const run = sinon.stub(RemoteBuild, 'run_build_process').resolves(undefined);

    await OBICommands.run_build_from_start();

    assert.ok(run.calledOnce);
    assert.deepStrictEqual(run.firstCall.args, [[HELLO], true]);
    assert.deepStrictEqual(read(CURRENT).compiles[0].sources[0].cmds.map(cmd => cmd.status), ['new', 'new']);
  });


  test('continue (button Continue build): no extra question, only the sources not built yet', async () => {
    const list = built();
    list.compiles[0].sources[0].cmds[1].status = 'failed';
    BuildListFile.write_compile_list(file(CURRENT), list);
    const ask = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    const run = sinon.stub(RemoteBuild, 'run_build_process').resolves(undefined);

    await OBICommands.rerun_build([OTHER], {}, false);

    assert.ok(ask.notCalled);
    assert.deepStrictEqual(run.firstCall.args, [[HELLO], false]);
    assert.strictEqual(read(CURRENT).compiles[0].sources[0].cmds[0].status, 'success', 'succeeded commands stay');
  });


  test('an unreadable build list is not overwritten', () => {
    fse.outputFileSync(file(CURRENT), '{ broken');
    assert.throws(() => BuildListFile.update_compile_list([], {}, CURRENT, true), /could not be read/);
    assert.strictEqual(fse.readFileSync(file(CURRENT), 'utf8'), '{ broken');
  });


  test('without a build list: a message, nothing is built', async () => {
    await fse.remove(file(CURRENT));
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    const run = sinon.stub(RemoteBuild, 'run_build_process').resolves(undefined);

    await OBICommands.run_build_from_start();

    assert.ok(info.calledOnceWith('There is no build list yet. Create one with Preview build.'));
    assert.ok(run.notCalled);
  });


  test('the build summary page sends from_start, and older custom templates may leave it out', () => {
    const rerun = sinon.stub(OBICommands, 'rerun_build').resolves();
    BuildSummary.on_message({ command: 'run_build', ignore_sources: [], ignore_sources_cmd: {}, from_start: true });
    BuildSummary.on_message({ command: 'run_build', ignore_sources: [], ignore_sources_cmd: {} });
    BuildSummary.on_message({ command: 'run_build', ignore_sources: [], ignore_sources_cmd: {}, from_start: 'yes' });

    assert.deepStrictEqual(rerun.args, [[[], {}, true], [[], {}, false]]);
  });
});

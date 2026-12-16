import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { BuildStatisticsView } from '../../webview/build_history/BuildStatisticsView';
import { BuildIndex } from '../../webview/build_history/BuildIndex';
import { OBICommands } from '../../extension/obi/OBICommands';
import { PhaseTimer } from '../../extension/obi/ResultDownload';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { logger } from '../../extension/utilities/Logger';
import { Constants } from '../../shared/Constants';
import { history_dir_name } from '../../shared/HistoryTimestamp';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const OTHER = 'prouzalib/qrpglesrc/other.rpgle.pgm';

const ws = (relative: string) => path.join(Workspace.get_workspace(), relative);
const extension_uri = () => vscode.Uri.file(Constants.EXTENSION_ROOT);

const DAY = 24 * 60 * 60 * 1000;
const YESTERDAY = new Date(Date.now() - DAY).toISOString();
const LAST_WEEK = new Date(Date.now() - 5 * DAY).toISOString();

function cmd(status: string, started: string | undefined, seconds: number) {
  const updated = new Date(Date.parse(YESTERDAY) + seconds * 1000).toISOString();
  return started ? { cmd: 'CRTBNDRPG', status, started, updated } : { cmd: 'CRTBNDRPG', status, updated };
}

async function history_build(timestamp: string, sources: { source: string; cmds: unknown[] }[], extra: Record<string, unknown> = {}, timing?: unknown): Promise<string> {
  const dir = history_dir_name(timestamp);
  await fse.outputJson(ws(path.join(Constants.BUILD_HISTORY_DIR, dir, 'compile-list.json')), { timestamp, ...extra, compiles: [{ level: 1, sources }] });
  if (timing)
    await fse.outputJson(ws(path.join(Constants.BUILD_HISTORY_DIR, dir, Constants.BUILD_TIMING_FILE)), timing);
  return dir;
}


suite('Build statistics', () => {

  let failed_dir: string;

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await fse.outputFile(path.join(DirTool.get_local_source_dir(), OTHER), '**free\n');
    // yesterday: hello failed after 12 s, other built in 3 s (new backend, with timing.json); last week: older backend
    failed_dir = await history_build(YESTERDAY, [
      { source: HELLO, cmds: [cmd('failed', YESTERDAY, 12)] },
      { source: OTHER, cmds: [cmd('success', YESTERDAY, 3)] },
    ], { git: { branch: 'main' }, package: { name: 'release' } }, { upload_ms: 2000, run_ms: 20000, total_ms: 30000 });
    await history_build(LAST_WEEK, [{ source: HELLO, cmds: [cmd('success', undefined, 5)] }], { git: { branch: 'feature/x' } });
    BuildIndex.reset();
  });

  teardown(() => {
    BuildStatisticsView['current']?.['panel'].dispose();
    sinon.restore();
  });


  test('the page shows builds, most failed, slowest sources and the build phases', async () => {
    await BuildStatisticsView.show(extension_uri());
    const page = BuildStatisticsView.open_page;
    assert.ok(page?.statistics);
    const statistics = page.statistics;
    assert.deepStrictEqual([statistics.builds, statistics.failed_builds, statistics.builds_with_durations], [2, 1, 1]);
    assert.deepStrictEqual(statistics.most_failed.map(row => [row.source, row.failed, row.builds, row.last_failed.dir]), [[HELLO, 1, 2, failed_dir]]);
    assert.deepStrictEqual(statistics.slowest.map(row => [row.source, row.median_ms, row.builds]), [[HELLO, 12000, 1], [OTHER, 3000, 1]]);
    assert.deepStrictEqual(statistics.phases.map(row => row.phase), ['upload_ms', 'run_ms', 'total_ms']);
    assert.deepStrictEqual(statistics.branches, ['feature/x', 'main']);
    assert.deepStrictEqual(statistics.packages, ['release']);

    const html = page.html;
    assert.match(html, /2 builds, 1 with failed sources \(50 %\)/);
    assert.ok(html.includes(`data-source="${HELLO}"`));
    assert.ok(html.includes(`data-dir="${failed_dir}"`));
    assert.match(html, /12 s/);
    assert.match(html, /1 of 2 builds have durations\./);
    assert.match(html, /Run on IBM i/);
    assert.match(html, /build_statistics\.js/);
    assert.ok(!/<script>/.test(html), 'no inline script');
  });

  test('filter: period, branch and package; unknown choices are ignored', async () => {
    await BuildStatisticsView.show(extension_uri());
    await BuildStatisticsView.handle({ command: 'set_filter', period: '7', package: '', branch: 'feature/x' });
    assert.deepStrictEqual(BuildStatisticsView.open_page?.filter, { period: '7', package: undefined, branch: 'feature/x' });
    assert.strictEqual(BuildStatisticsView.open_page?.statistics?.builds, 1);
    assert.deepStrictEqual(BuildStatisticsView.open_page?.statistics?.slowest, []);
    assert.match(BuildStatisticsView.open_page?.html ?? '', /No durations yet: the OBI backend/);

    await BuildStatisticsView.handle({ command: 'set_filter', period: 'all', package: 'nope', branch: '' });
    assert.deepStrictEqual(BuildStatisticsView.open_page?.filter, { period: 'all', package: undefined, branch: undefined });
    assert.strictEqual(BuildStatisticsView.open_page?.statistics?.builds, 2);

    await BuildStatisticsView.handle({ command: 'set_filter', period: '30', package: 'release', branch: '' });
    assert.strictEqual(BuildStatisticsView.open_page?.statistics?.builds, 1);
  });

  test('links: build summary of builds in the history only; sources of the project only', async () => {
    await BuildStatisticsView.show(extension_uri());
    const execute = sinon.stub(vscode.commands, 'executeCommand').resolves();
    await BuildStatisticsView.handle({ command: 'open_build', dir: failed_dir });
    await BuildStatisticsView.handle({ command: 'open_build', dir: '../../etc' });
    assert.ok(execute.calledOnce);
    assert.deepStrictEqual(execute.firstCall.args, ['obi.open_build_summary', `${Constants.BUILD_HISTORY_DIR}/${failed_dir}`]);

    await BuildStatisticsView.handle({ command: 'open_source', source: OTHER });
    assert.strictEqual(execute.secondCall.args[0], 'vscode.open');
    assert.strictEqual((execute.secondCall.args[1] as vscode.Uri).fsPath, path.join(DirTool.get_local_source_dir(), OTHER));

    const warning = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    await BuildStatisticsView.handle({ command: 'open_source', source: 'prouzalib/qrpglesrc/gone.rpgle.pgm' });
    assert.ok(warning.calledOnce);
    assert.strictEqual(execute.callCount, 2);
  });

  test('malformed messages are rejected', async () => {
    await BuildStatisticsView.show(extension_uri());
    const warn = sinon.stub(logger, 'warn');
    await BuildStatisticsView.handle({ command: 'set_filter', period: '365', package: '', branch: '' });
    await BuildStatisticsView.handle({ command: 'open_build' });
    await BuildStatisticsView.handle({ command: 'run_build' });
    assert.strictEqual(warn.callCount, 3);
    assert.strictEqual(BuildStatisticsView.open_page?.filter.period, '30');
  });

  test('an empty history', async () => {
    await fse.remove(ws(Constants.BUILD_HISTORY_DIR));
    BuildIndex.reset();
    await BuildStatisticsView.show(extension_uri());
    assert.strictEqual(BuildStatisticsView.open_page?.statistics?.builds, 0);
    assert.match(BuildStatisticsView.open_page?.html ?? '', /No builds in the build history for this selection\./);
  });

  test('timing.json is written into the history folder of a build; the command is registered', async () => {
    let now = 0;
    const phases = new PhaseTimer(() => now);
    await phases.run('upload sources', async () => { now += 1500; });
    await phases.run('remote run', async () => { now += 60000; });
    OBICommands['write_build_timing'](failed_dir, phases);
    assert.deepStrictEqual(await fse.readJson(ws(path.join(Constants.BUILD_HISTORY_DIR, failed_dir, Constants.BUILD_TIMING_FILE))),
      { upload_ms: 1500, run_ms: 60000, total_ms: 61500 });
    assert.ok((await vscode.commands.getCommands(true)).includes('obi.build-history.statistics'));
  });
});

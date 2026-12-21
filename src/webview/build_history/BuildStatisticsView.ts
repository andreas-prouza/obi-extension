// Page with statistics of the build history (docs/features/done/build-statistics.md)

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { getUri } from '../../extension/utilities/getUri';
import { DirTool } from '../../extension/utilities/DirTool';
import { OBITools } from '../../extension/utilities/OBITools';
import { Workspace } from '../../extension/utilities/Workspace';
import { logger } from '../../extension/utilities/Logger';
import { Constants } from '../../shared/Constants';
import { BUILD_STATISTICS_REQUESTS } from '../../shared/messages/BuildStatisticsMessages';
import { parse_message } from '../../shared/messages/MessageGuard';
import { render_template } from '../Templates';
import { BuildIndex } from './BuildIndex';
import { BuildEntry } from './HistoryIndex';
import { BuildStatistics, BuildTiming, StatisticsFilter, TimingPhase, build_statistics, format_duration, parse_timing } from './BuildStatistics';
import { with_obi_icon } from '../PanelIcon';


export class BuildStatisticsView {

  private static current: BuildStatisticsView | undefined;

  private filter: StatisticsFilter = { period: '30' };
  private entries: BuildEntry[] = [];
  private statistics: BuildStatistics | undefined;
  /** Key: history folder; timing.json is read once per folder */
  private readonly timings = new Map<string, BuildTiming | undefined>();
  private readonly disposables: vscode.Disposable[] = [];


  private constructor(private readonly panel: vscode.WebviewPanel, private readonly extension_uri: vscode.Uri) {
    panel.onDidDispose(() => this.dispose(), null, this.disposables);
    panel.webview.onDidReceiveMessage(message => this.on_message(message), null, this.disposables);
    this.disposables.push(BuildIndex.on_changed(() => { this.update().catch((e: unknown) => logger.error(`Build statistics: ${String(e)}`)); }));
  }


  public static async show(extension_uri: vscode.Uri): Promise<void> {
    if (BuildStatisticsView.current) {
      BuildStatisticsView.current.panel.reveal();
      await BuildStatisticsView.current.update();
      return;
    }
    const panel = vscode.window.createWebviewPanel('obi_build_statistics', vscode.l10n.t('Build statistics'), vscode.ViewColumn.Active, {
      enableScripts: true,
      enableFindWidget: true,
      localResourceRoots: [vscode.Uri.joinPath(extension_uri, 'out'), vscode.Uri.joinPath(extension_uri, 'asserts')],
      retainContextWhenHidden: true,
    });
    with_obi_icon(panel);
    BuildStatisticsView.current = new BuildStatisticsView(panel, extension_uri);
    await BuildStatisticsView.current.update();
  }


  /** The open page, for tests */
  public static get open_page(): { filter: StatisticsFilter; statistics: BuildStatistics | undefined; html: string } | undefined {
    const view = BuildStatisticsView.current;
    return view ? { filter: { ...view.filter }, statistics: view.statistics, html: view.panel.webview.html } : undefined;
  }


  public static async handle(message: unknown): Promise<void> {
    await BuildStatisticsView.current?.on_message(message);
  }


  private static history_root(): string {
    return path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR);
  }


  private async timing(dir: string): Promise<BuildTiming | undefined> {
    if (this.timings.has(dir))
      return this.timings.get(dir);
    let timing: BuildTiming | undefined;
    try {
      timing = parse_timing(JSON.parse(await fs.promises.readFile(path.join(BuildStatisticsView.history_root(), dir, Constants.BUILD_TIMING_FILE), 'utf8')));
    }
    catch {
      timing = undefined;   // builds before timing.json, or a broken file
    }
    this.timings.set(dir, timing);
    return timing;
  }


  private async update(): Promise<void> {
    this.entries = BuildIndex.list(BuildStatisticsView.history_root());
    const timings = new Map<string, BuildTiming>();
    await Promise.all(this.entries.map(async entry => {
      const timing = await this.timing(entry.dir);
      if (timing)
        timings.set(entry.dir, timing);
    }));
    const statistics = build_statistics(this.entries, timings, this.filter, new Date());
    this.statistics = statistics;

    const max_builds = Math.max(1, ...statistics.buckets.map(bucket => bucket.builds));
    const phase_labels: Record<TimingPhase, string> = {
      upload_ms: vscode.l10n.t('Upload sources'),
      build_list_ms: vscode.l10n.t('Build list'),
      run_ms: vscode.l10n.t('Run on IBM i'),
      download_ms: vscode.l10n.t('Download results'),
      total_ms: vscode.l10n.t('Total'),
    };
    const name_parts = (source: string) => {
      const parts = source.split('/');
      return { name: parts[parts.length - 1], folder: parts.slice(0, -1).join('/') };
    };
    const webview = this.panel.webview;
    webview.html = render_template('build_statistics/index.html', {
      global_stuff: OBITools.get_global_stuff(webview, this.extension_uri),
      main_java_script: getUri(webview, this.extension_uri, ['out', 'webview', 'build_statistics.js']),
      filter: this.filter,
      statistics,
      summary_text: vscode.l10n.t('{0} builds, {1} with failed sources ({2} %)', statistics.builds, statistics.failed_builds,
        statistics.builds > 0 ? Math.round(statistics.failed_builds / statistics.builds * 100) : 0),
      durations_note: vscode.l10n.t('{0} of {1} builds have durations.', statistics.builds_with_durations, statistics.builds),
      bars: statistics.buckets.map(bucket => ({
        ...bucket,
        height: Math.round(bucket.builds / max_builds * 100),
        failed_share: bucket.builds > 0 ? Math.round(bucket.failed / bucket.builds * 100) : 0,
        tooltip: vscode.l10n.t('{0}: {1} builds, {2} failed', bucket.label, bucket.builds, bucket.failed),
      })),
      most_failed: statistics.most_failed.map(source => ({
        ...source,
        ...name_parts(source.source),
        last_failed_text: source.last_failed.time.toLocaleString(),
      })),
      slowest: statistics.slowest.map(source => ({
        ...source,
        ...name_parts(source.source),
        median_text: format_duration(source.median_ms),
        max_text: format_duration(source.max_ms),
      })),
      phases: statistics.phases.map(phase => ({
        ...phase,
        label: phase_labels[phase.phase],
        median_text: format_duration(phase.median_ms),
        max_text: format_duration(phase.max_ms),
      })),
    });
  }


  private async on_message(raw: unknown): Promise<void> {
    const message = parse_message('Build statistics', raw, BUILD_STATISTICS_REQUESTS, text => logger.warn(text));
    if (!message)
      return;

    switch (message.command) {
      case 'set_filter': {
        // Only choices the page offered
        const choice = (value: string, choices: string[] | undefined) => value !== '' && choices?.includes(value) ? value : undefined;
        this.filter = {
          period: message.period,
          package: choice(message.package, this.statistics?.packages),
          branch: choice(message.branch, this.statistics?.branches),
        };
        await this.update();
        return;
      }
      case 'open_build':
        // Only builds of the index: no other folder can be opened
        if (this.entries.some(entry => entry.dir === message.dir))
          await vscode.commands.executeCommand('obi.open_build_summary', `${Constants.BUILD_HISTORY_DIR}/${message.dir}`);
        return;
      case 'open_source': {
        const file = path.join(DirTool.get_local_source_dir(), message.source);
        if (DirTool.to_obi_source(file) !== message.source || !DirTool.file_exists(file)) {
          vscode.window.showWarningMessage(vscode.l10n.t('Source {0} not found in the OBI project', message.source));
          return;
        }
        await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
        return;
      }
    }
  }


  private dispose(): void {
    BuildStatisticsView.current = undefined;
    this.panel.dispose();
    while (this.disposables.length)
      this.disposables.pop()?.dispose();
  }
}

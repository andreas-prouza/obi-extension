import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { build_context_of } from '../../shared/BranchBuild';
import { CompileList } from '../../shared/CompileList';
import { strip_cmd_logs } from '../../shared/CompileListLogs';
import { Constants } from '../../shared/Constants';
import { get_error_message, UserCancelledError } from '../../shared/Errors';
import { history_dir_name } from '../../shared/HistoryTimestamp';
import { config_without_secrets } from '../../shared/Redact';
import { sh_quote } from '../../shared/ShellQuote';
import * as source from '../../shared/Source';
import { StatusBar } from '../StatusBar';
import { AppConfig } from '../config/AppConfig';
import { BackendUpdate } from './BackendUpdate';
import { BuildListFile } from './BuildListFile';
import { RegisteredViews } from './BuildViews';
import { CompiledObjectList } from './CompiledObjectList';
import { PackageLastBuilds } from './PackageLastBuilds';
import { RemoteProject } from './RemoteProject';
import { PhaseTimer, result_download_plan } from './ResultDownload';
import { RunningBuild } from './RunningBuild';
import { CompileDiagnostics } from '../source/CompileDiagnostics';
import { BuildOutput } from '../utilities/BuildOutput';
import { confirm_run } from '../utilities/ConfirmRun';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { OperationLock } from '../utilities/OperationLock';
import { format_elapsed, OBI_PID_PREFIX, truncate } from '../utilities/OutputLines';
import { SSH_Tasks } from '../utilities/SSH_Tasks';
import { Workspace } from '../utilities/Workspace';


/** Runs the current build list on the IBM i and downloads the results. Without lock: see OBICommands */
export class RemoteBuild {

  /**
   * Builds `sources` with the current build list (PreviewBuild creates it).
   * `confirmed`: the caller already asked (Rerun build), so `obi.build.confirmRun` doesn't ask again
   */
  public static async run_build_process(sources: string[], confirmed: boolean = false): Promise<string | undefined> {

    const config = AppConfig.get_app_config();
    const remote_base_dir: string | undefined = config.general['remote-base-dir'];
    const remote_obi_dir: string | undefined = config.general['remote-obi-dir'];

    if (!remote_base_dir || !remote_obi_dir)
      throw Error(`Missing 'remote_base_dir' or 'remote_obi_dir'`);

    const remote_obi: string | undefined = await RemoteProject.get_remote_obi_python_path();
    if (!remote_obi)
      throw Error(vscode.l10n.t('OBI path is not correct'));

    return await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t('Run build'),
      cancellable: true
    },
      async (progress, progress_token): Promise<string | undefined> => {

        // The cancel button of the notification and of the OBI Build view cancel the same operation
        const cancel_subscription = progress_token.onCancellationRequested(() => OperationLock.cancel());
        const token = OperationLock.token;
        const check_cancelled = () => {
          if (token.isCancellationRequested)
            throw new UserCancelledError(vscode.l10n.t('Build cancelled'));
        };
        // Duration of each phase in the log, to see what takes the time
        let timer: PhaseTimer | undefined;
        const report = (message: string) => {
          progress.report({ message });
          RunningBuild.report(message);
        };

        try {

          // Ask before building
          const host = AppConfig.get_app_config().connection['remote-host'] ?? 'IBM i';
          const build = vscode.l10n.t('Build');
          const question = sources.length === 1 ? vscode.l10n.t('Build 1 source on {0}?', host) : vscode.l10n.t('Build {0} sources on {1}?', sources.length, host);
          if (!confirmed && !await confirm_run('build.confirmRun', question, build))
            return undefined;

          BuildOutput.start(`Run build · ${sources.length} source${sources.length > 1 ? 's' : ''} on ${host}`);
          RunningBuild.start();
          timer = new PhaseTimer();
          const phases = timer;

          if (! await RemoteProject.check_remote_pase()) {
            vscode.window.showErrorMessage(vscode.l10n.t('Remote PASE is not configured correctly. Please check your configuration.'));
            return undefined;
          }

          report(vscode.l10n.t('Check remote project folder'));

          let check: boolean = await RemoteProject.check_remote();

          if (!check) {
            return undefined;
          }
          check_cancelled();

          // With the copybooks of the list that have no build steps: the objects include them
          const upload = [...new Set([...sources, ...BuildListFile.get_sources_without_commands_from_compile_list()])];
          report(vscode.l10n.t('Transfer {0} sources', upload.length));
          await phases.run('upload sources', () => SSH_Tasks.transferSources(upload));
          check_cancelled();

          await phases.run('build list', () => RemoteBuild.transfer_build_list(report));
          check_cancelled();

          report(vscode.l10n.t('Run build on IBM i'));

          await phases.run('remote run', () => RemoteBuild.execute_remote_build(progress, token));

          report(vscode.l10n.t('Get all outputs back to you'));

          const history = await phases.run('download results', () => RemoteBuild.get_remote_build_output());
          if (history)
            RemoteBuild.write_build_timing(history, phases);
          // Branch build: no source was built if a branch library couldn't be created (spec C5)
          if (RemoteBuild.report_branch_lib_error()) {
            BuildOutput.finished('failed', vscode.l10n.t('Branch library not created'));
            return history;
          }
          const duration = format_elapsed(phases.total_ms());
          BuildOutput.finished('succeeded', vscode.l10n.t('in {0} min', duration));
          vscode.window.showInformationMessage(vscode.l10n.t('Build finished in {0} min', duration));
          return history;

        }
        catch (e: unknown) {
          if (e instanceof UserCancelledError) {
            BuildOutput.finished('cancelled');
            StatusBar.show_cancelled();
          }
          else
            BuildOutput.finished('failed', get_error_message(e));
          throw e;
        }
        finally {
          cancel_subscription.dispose();
          RunningBuild.finish();
          if (timer)
            logger.info(`Build timings: ${timer.summary()}`);
        }
      });
  }


  /**
   * Remote command that runs the build with the Python OBI in the remote project folder.
   * All paths are resolved locally and quoted, so the remote shell expands nothing.
   */
  private static async get_remote_run_cmd(): Promise<string> {
    const remote_base_dir = await SSH_Tasks.get_remote_base_dir();
    const remote_obi_dir = await SSH_Tasks.get_remote_obi_dir();

    // The shell prints its pid and exec keeps it for Python, so a cancel can stop the build
    return `cd ${sh_quote(remote_base_dir)} || exit 1; rm log/* .obi/log/* 2> /dev/null || true; `
      + `echo "${OBI_PID_PREFIX}$$"; exec `
      + `${sh_quote(`${remote_obi_dir}/${Constants.REMOTE_OBI_PYTHON_PATH}`)} -X utf8 ${sh_quote(`${remote_obi_dir}/main.py`)} -a run -p .`;
  }


  /**
   * Uploads the build list without the logs of earlier runs (docs/features/compile-list-logs.md): the backend overwrites
   * them anyway. The local file keeps its logs for the build summary. A file that isn't valid JSON goes up unchanged.
   */
  private static async upload_build_list_without_logs(config: AppConfig): Promise<void> {

    const compile_list = config.general['compile-list'];
    if (!compile_list || !config.general['local-base-dir'])
      throw Error(`Config attribute 'general.compile-list' or 'general.local-base-dir' missing`);

    const local = path.join(Workspace.get_workspace(), config.general['local-base-dir'], compile_list);
    let content: string;
    try {
      const data: unknown = JSON.parse(fs.readFileSync(local, 'utf8'));
      if (typeof data !== 'object' || data === null || Array.isArray(data))
        throw new Error('not a JSON object');
      content = JSON.stringify(strip_cmd_logs(data as Record<string, unknown>));
    }
    catch (e: unknown) {
      logger.warn(`Build list ${local} is uploaded with its logs: ${get_error_message(e)}`);
      await SSH_Tasks.transfer_files([compile_list]);
      return;
    }
    await SSH_Tasks.upload_content(path.posix.join(...compile_list.split(/[\\/]/)), content);
  }


  public static async transfer_build_list(report: (message: string) => void): Promise<void> {

    const config = AppConfig.get_app_config();

    report(vscode.l10n.t('Transfer build list to the IBM i'));
    await RemoteBuild.upload_build_list_without_logs(config);
    // The OBI needs the lists of changed and dependent objects, not the compile messages of earlier builds (.obi/tmp/evfevent)
    const tmp_dir = path.join(Workspace.get_workspace(), Constants.OBI_TMP_DIR);
    const tmp_files = DirTool.dir_exists(tmp_dir)
      ? fs.readdirSync(tmp_dir, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => `${Constants.OBI_TMP_DIR}/${entry.name}`)
      : [];
    await SSH_Tasks.upload_project_files(tmp_files);

  }


  /** Runs the build on the IBM i; output goes to "OBI Build", the progress and the build summary show the elapsed time and the latest line */
  public static async execute_remote_build(progress?: vscode.Progress<{ message?: string }>, token?: vscode.CancellationToken) {

    await BackendUpdate.update_remote_once(token);
    const ssh_cmd = await RemoteBuild.get_remote_run_cmd();
    const started = Date.now();
    let last_report = 0;

    await SSH_Tasks.execute_streaming(ssh_cmd, {
      report_pid: true,
      token,
      on_line: line => {
        BuildOutput.line(line);
        const now = Date.now();
        if (now - last_report >= 500 && line.trim().length > 0) {
          last_report = now;
          RunningBuild.report(vscode.l10n.t('Run build on IBM i'), truncate(line.trim(), 200));
          progress?.report({ message: vscode.l10n.t('Run build on IBM i ({0}): {1}', format_elapsed(now - started), truncate(line.trim(), 80)) });
        }
      }
    });
  }


  /** build_context.error of the downloaded build list: shown with the stderr and a button for the details. True if there is one */
  private static report_branch_lib_error(): boolean {
    const error = build_context_of(BuildListFile.get_compile_list(Workspace.get_workspace_uri()))?.error;
    if (!error)
      return false;
    const lib = String(error.lib ?? '').toUpperCase();
    logger.error(`Branch library ${lib} could not be created: ${JSON.stringify(error)}`);
    const details = vscode.l10n.t('Show details');
    vscode.window.showErrorMessage(vscode.l10n.t('Branch library {0} could not be created, so no source was built: {1}', lib, String(error.stderr ?? '')), details)
      .then(async answer => {
        if (answer !== details)
          return;
        const text = ['cmd', 'exit-code', 'stdout', 'stderr', 'joblog'].map(key => `${key}:\n${String(error[key] ?? '')}`).join('\n\n');
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: text, language: 'log' }));
      });
    return true;
  }


  public static async get_remote_build_output(): Promise<string | undefined> {

    const config = AppConfig.get_app_config();
    const remote_base_dir: string | undefined = config.general['remote-base-dir'];
    const ws: string = Workspace.get_workspace();
    const ws_uri: vscode.Uri = Workspace.get_workspace_uri();

    // compile-list.json first and on its own: if it is missing, the local (old) one must not be used
    // for the build history and object-builds.json
    const compile_list_file: string = config.general['compile-list'];
    try {
      await SSH_Tasks.getRemoteFile(path.join(ws, compile_list_file), `${remote_base_dir}/${compile_list_file}`);
    }
    catch (e: unknown) {
      throw new Error(vscode.l10n.t('Build results could not be downloaded ({0}): {1}', compile_list_file, get_error_message(e)));
    }

    // Only the results of this build: earlier builds' outputs and compile messages collect on the IBM i
    const downloaded_compile_list = BuildListFile.get_compile_list(ws_uri) || {};
    const results = await SSH_Tasks.download_build_results(result_download_plan(downloaded_compile_list, config.general));
    logger.info(`Downloaded ${results.reduce((sum, result) => sum + result.transferred, 0)} result files`);

    const failed = results.flatMap(result => result.failed);
    if (failed.length > 0)
      vscode.window.showWarningMessage(vscode.l10n.t('Build finished, but {0} result file(s) could not be downloaded (joblogs or compile messages may be missing). See the OBI log.', failed.length));

    if (DirTool.file_exists(path.join(ws, config.general['compile-list']))) {

      const compile_list = BuildListFile.get_compile_list(ws_uri) ?? { compiles: [] };
      const historyDirName = RemoteBuild.write_build_history(ws, compile_list, config);
      // In the background: it may ask once before the first deletion
      RegisteredViews.current?.apply_history_retention(historyDirName).catch((e: unknown) => logger.warn(`Build history retention failed: ${e}`));

      const sources = BuildListFile.get_sources_info_from_compile_list();
      const source_hashes: source.ISource = CompiledObjectList.get_source_hash_list(Workspace.get_workspace()) || {};

      for (const source of sources) {
        if (source.status == 'success' && source.hash !== undefined) {
          source_hashes[source.source] = source.hash;
        }
      }
      // If the file couldn't be parsed, source_hashes would only contain this build: don't overwrite it
      DirTool.update_json(path.join(ws, config.general['compiled-object-list']), source_hashes);

      // Compile messages of all built sources (and their copybooks) into the Problems view
      CompileDiagnostics.load_for_compile_list(compile_list, CompileDiagnostics.evfevent_root());
      StatusBar.build_finished(compile_list);

      return historyDirName;
    }

    return undefined;
  }


  /**
   * Stores the build in the build history: compile list (with the user profile of the build, '' = default),
   * config without secret* variables (bugs.md #1) and .obi/tmp
   */
  public static write_build_history(ws: string, compile_list: CompileList, config: AppConfig): string {
    const timestamp: string = compile_list.timestamp || new Date().toISOString();

    // Windows compatibility for directory name
    const historyDirName = history_dir_name(timestamp);
    const historyDir = path.join(ws, Constants.BUILD_HISTORY_DIR, historyDirName);
    BuildListFile.write_compile_list(path.join(historyDir, 'compile-list.json'), { ...compile_list, profile: Workspace.get_current_profile() ?? '' });
    DirTool.write_json(path.join(historyDir, Constants.BUILD_HISTORY_CONFIG_FILE), config_without_secrets(config));
    DirTool.copy_dir(path.join(ws, Constants.OBI_TMP_DIR), historyDir);
    // Last build of its build package (status and link to this build summary in the Build packages view)
    try {
      const build_package = new PackageLastBuilds(ws).record(historyDirName, compile_list);
      if (build_package)
        logger.info(`Last build of build package ${build_package}: ${historyDirName}`);
    }
    catch (e: unknown) {
      logger.warn(`The last build of the build package could not be stored: ${get_error_message(e)}`);
    }
    return historyDirName;
  }


  /** Durations of the phases of this build into its history folder, for the build statistics */
  private static write_build_timing(history_dir_name: string, phases: PhaseTimer): void {
    const durations = phases.durations();
    const timing = {
      upload_ms: durations['upload sources'],
      build_list_ms: durations['build list'],
      run_ms: durations['remote run'],
      download_ms: durations['download results'],
      total_ms: phases.total_ms(),
    };
    try {
      DirTool.write_json(path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR, history_dir_name, Constants.BUILD_TIMING_FILE), timing);
    }
    catch (e: unknown) {
      logger.warn(`Build timings not saved: ${e}`);
    }
  }
}

import * as vscode from 'vscode';

import { OBITools } from '../utilities/OBITools';
import { Workspace } from '../utilities/Workspace';

import * as source from '../../shared/Source';
import { SSH_Tasks } from '../utilities/SSH_Tasks';
import { AppConfig } from '../config/AppConfig';
import * as path from 'path';
import { DirTool } from '../utilities/DirTool';
import { Constants } from '../../shared/Constants';
import { logger } from '../utilities/Logger';
import { SystemCmdExecution } from '../utilities/SystemCmdExecution';
import { Uri } from 'vscode';
import { BuildViews } from './BuildViews';
import { BuildPackageStore } from './BuildPackageStore';
import { BranchBuild, BranchBuildRefusal } from './BranchBuild';
import { build_context_of, is_unknown_branch_argument } from '../../shared/BranchBuild';
import { suggest_package_name } from '../../shared/BuildPackage';
import { GitInfo } from '../utilities/GitInfo';
import { history_dir_name } from '../../shared/HistoryTimestamp';
import { sh_quote, assert_valid_source_path } from '../../shared/ShellQuote';
import { UserCancelledError, get_error_message } from '../../shared/Errors';
import { OperationLock } from '../utilities/OperationLock';
import { ask, show_error } from '../utilities/Notify';
import { BuildOutput } from '../utilities/BuildOutput';
import { OBI_PID_PREFIX, format_elapsed, truncate } from '../utilities/OutputLines';
import { CompileDiagnostics } from '../source/CompileDiagnostics';
import { StatusBar } from '../StatusBar';
import { require_trust } from '../utilities/Trust';
import { config_without_secrets } from '../../shared/Redact';
import { strip_cmd_logs } from '../../shared/CompileListLogs';
import { rebuild_summary, unchecked_of } from '../../shared/CompileListReset';
import { RefreshCommands } from './RefreshCommands';
import * as fs from 'fs';
import { PhaseTimer, result_download_plan } from './ResultDownload';
import { ExtensionSettings } from '../utilities/ExtensionSettings';
import { BackendUpdate } from './BackendUpdate';
import { has_extension, md5_file } from './compile_list/modules/source_hashes';
import { ALL_CHANGES, BuildScope, single_source_scope } from './compile_list/BuildScope';
import { is_valid_package_name } from '../../shared/BuildPackage';
import { PackageLastBuilds } from './PackageLastBuilds';
import { DependencyCheck } from './DependencyCheck';



export class OBICommands {

  // Concurrency: user-facing entry points run inside OperationLock.run(...); the do_* functions don't lock.

  /** The views (src/webview), registered by extension.ts */
  private static views: BuildViews | undefined;

  public static register_views(views: BuildViews): void {
    OBICommands.views = views;
  }


  /** `confirmed`: the caller already asked (Rerun build), so `obi.build.confirmRun` doesn't ask again */
  public static async run_build_process(sources?: string[], generate_compile_list?: boolean, confirmed: boolean = false): Promise<string | undefined> {

    const ws = Workspace.get_workspace();
    const config = AppConfig.get_app_config();
    const remote_base_dir: string | undefined = config.general['remote-base-dir'];
    const remote_obi_dir: string | undefined = config.general['remote-obi-dir'];

    if (!remote_base_dir || !remote_obi_dir)
      throw Error(`Missing 'remote_base_dir' or 'remote_obi_dir'`);

    const remote_obi: string | undefined = await OBITools.get_remote_obi_python_path();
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

        try {

          progress.report({
            message: vscode.l10n.t('Get changed source list')
          });

          let source_list: string[] = sources || [];
          if (!sources)
            source_list = await OBITools.generate_source_change_lists();

          if (source_list.length == 0) {
            vscode.window.showWarningMessage(vscode.l10n.t('No changed sources to build'));
            return undefined;
          }

          // Ask before building
          const host = AppConfig.get_app_config().connection['remote-host'] ?? 'IBM i';
          const build = vscode.l10n.t('Build');
          const question = source_list.length === 1 ? vscode.l10n.t('Build 1 source on {0}?', host) : vscode.l10n.t('Build {0} sources on {1}?', source_list.length, host);
          if (!confirmed && ExtensionSettings.build_confirm_run() && await ask(question, [build]) !== build)
            return undefined;

          BuildOutput.start(`Run build · ${source_list.length} source${source_list.length > 1 ? 's' : ''} on ${host}`);
          timer = new PhaseTimer();
          const phases = timer;

          if (! await OBITools.check_remote_pase()) {
            vscode.window.showErrorMessage(vscode.l10n.t('Remote PASE is not configured correctly. Please check your configuration.'));
            return undefined;
          }

          progress.report({
            message: vscode.l10n.t('Check remote project folder')
          });

          let check: boolean = await OBITools.check_remote();

          if (!check) {
            return undefined;
          }
          check_cancelled();

          // With the copybooks of the list that have no build steps: the objects include them
          const upload = [...new Set([...source_list, ...(generate_compile_list === false ? OBITools.get_sources_without_commands_from_compile_list() : [])])];
          progress.report({
            message: vscode.l10n.t('Transfer {0} sources', upload.length)
          });
          await phases.run('upload sources', () => SSH_Tasks.transferSources(upload));
          check_cancelled();

          await phases.run('build list', () => generate_compile_list === false
            ? OBICommands.transfer_build_list(progress)
            : OBICommands.generate_build_script(progress, source_list, token));
          check_cancelled();

          progress.report({
            message: vscode.l10n.t('Run build on IBM i')
          });

          await phases.run('remote run', () => OBICommands.execute_remote_build(progress, token));

          progress.report({
            message: vscode.l10n.t('Get all outputs back to you')
          });

          const history = await phases.run('download results', () => OBICommands.get_remote_build_output());
          if (history)
            OBICommands.write_build_timing(history, phases);
          // Branch build: no source was built if a branch library couldn't be created (spec C5)
          if (OBICommands.report_branch_lib_error()) {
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
          if (timer)
            logger.info(`Build timings: ${timer.summary()}`);
        }
      });
  }



  /**
   * Remote command that runs the Python OBI with `action` in the remote project folder.
   * All paths are resolved locally and quoted, so the remote shell expands nothing.
   */
  private static async get_remote_obi_cmd(action: string, source?: string, report_pid: boolean = false): Promise<string> {
    const remote_base_dir = await SSH_Tasks.get_remote_base_dir();
    const remote_obi_dir = await SSH_Tasks.get_remote_obi_dir();

    // report_pid: the shell prints its pid and exec keeps it for Python, so a cancel can stop the build
    let cmd = `cd ${sh_quote(remote_base_dir)} || exit 1; rm log/* .obi/log/* 2> /dev/null || true; `
      + (report_pid ? `echo "${OBI_PID_PREFIX}$$"; exec ` : '')
      + `${sh_quote(`${remote_obi_dir}/${Constants.REMOTE_OBI_PYTHON_PATH}`)} -X utf8 ${sh_quote(`${remote_obi_dir}/main.py`)} -a ${action} -p .`;

    if (source) {
      assert_valid_source_path(source);
      cmd = `${cmd} --source=${sh_quote(source)}`;
    }
    return cmd;
  }



  /** Cancel button (OBI Build view, status bar menu): the running operation and all local OBI processes */
  public static cancel_running(): void {
    OperationLock.cancel();
    SystemCmdExecution.abort_all();
    OBITools.cancel_source_hashing();
  }



  /** Python of the local OBI (venv) */
  public static local_obi_python(): string {
    // local-obi-dir comes from the (committed) project configuration: a program from the workspace
    if (!require_trust(vscode.l10n.t('Running the local OBI')))
      throw new UserCancelledError('Workspace not trusted');
    const python = OBITools.get_local_obi_python_path();
    if (!python)
      throw new Error('Local OBI not found (local-obi-dir with venv)');
    return python;
  }


  /** Arguments for the local OBI's main.py. Passed without a shell; the source is still validated. */
  public static local_obi_args(config: AppConfig, action: string, source?: string, extra: string[] = []): string[] {
    const local_obi_dir = config.general['local-obi-dir'] ? DirTool.resolve_env_in_path(config.general['local-obi-dir']) : '';
    const args = ['-X', 'utf8', path.join(local_obi_dir, 'main.py'), '-a', action, '-p', '.'];
    if (source) {
      assert_valid_source_path(source);
      args.push(`--source=${source}`);
    }
    return [...args, ...extra];
  }



  public static async generate_build_script(progress: vscode.Progress<{
    message?: string;
    increment?: number;
  }>, source_list: string[], token?: vscode.CancellationToken) {

    const config = AppConfig.get_app_config();

    // Branch build: only with a local OBI of version 6 or newer. Not on IBM i: .git isn't transferred (spec B3, B4)
    BranchBuild.check_local_backend();

    if (!OBITools.without_local_obi() && config.general['local-obi-dir']) {

      progress.report({
        message: vscode.l10n.t('Generate build script with the local OBI')
      });

      const args = [...OBICommands.local_obi_args(config, 'create', source_list.length == 1 ? source_list[0] : undefined), ...BranchBuild.args()];

      // A cancel (UserCancelledError) ends the build without an error message
      let unknown_branch_argument = false;
      try {
        await SystemCmdExecution.run_system_cmd(Workspace.get_workspace(), OBICommands.local_obi_python(), args, 'generate_build_script', { token, on_line: line => {
          BuildOutput.line(line);
          if (is_unknown_branch_argument(line))
            unknown_branch_argument = true;
        } });
      }
      catch (e: unknown) {
        throw unknown_branch_argument ? new BranchBuildRefusal(BranchBuild.local_too_old_text()) : e;
      }
      OBICommands.record_created_list();

      await OBICommands.transfer_build_list(progress);
    }
    else {

      progress.report({
        message: vscode.l10n.t('Generate build script on the IBM i. If it takes too long, use OBI locally (see documentation).')
      });
      await BackendUpdate.update_remote_once(token);
      const ssh_cmd = await OBICommands.get_remote_obi_cmd('create', source_list.length == 1 ? source_list[0] : undefined, true);
      await SSH_Tasks.execute_streaming(ssh_cmd, { report_pid: true, token, on_line: line => BuildOutput.line(line) });

    }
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



  public static async transfer_build_list(progress: vscode.Progress<{
    message?: string;
    increment?: number;
  }>) {

    const config = AppConfig.get_app_config();

    progress.report({
      message: vscode.l10n.t('Transfer build list to the IBM i')
    });
    await OBICommands.upload_build_list_without_logs(config);
    // The OBI needs the lists of changed and dependent objects, not the compile messages of earlier builds (.obi/tmp/evfevent)
    const tmp_dir = path.join(Workspace.get_workspace(), Constants.OBI_TMP_DIR);
    const tmp_files = DirTool.dir_exists(tmp_dir)
      ? fs.readdirSync(tmp_dir, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => `${Constants.OBI_TMP_DIR}/${entry.name}`)
      : [];
    await SSH_Tasks.upload_project_files(tmp_files);

  }





  /** Runs the build on the IBM i; output goes to "OBI Build", the progress shows the elapsed time and the latest line */
  public static async execute_remote_build(progress?: vscode.Progress<{ message?: string }>, token?: vscode.CancellationToken) {

    await BackendUpdate.update_remote_once(token);
    const ssh_cmd = await OBICommands.get_remote_obi_cmd('run', undefined, true);
    const started = Date.now();
    let last_report = 0;

    await SSH_Tasks.execute_streaming(ssh_cmd, {
      report_pid: true,
      token,
      on_line: line => {
        BuildOutput.line(line);
        const now = Date.now();
        if (progress && now - last_report >= 500 && line.trim().length > 0) {
          last_report = now;
          progress.report({ message: vscode.l10n.t('Run build on IBM i ({0}): {1}', format_elapsed(now - started), truncate(line.trim(), 80)) });
        }
      }
    });
  }



  /**
   * Stores the build in the build history: compile list (with the user profile of the build, '' = default),
   * config without secret* variables (bugs.md #1) and .obi/tmp
   */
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


  public static write_build_history(ws: string, compile_list: { timestamp?: string }, config: AppConfig): string {
    const timestamp: string = compile_list.timestamp || new Date().toISOString();

    // Windows compatibility for directory name
    const historyDirName = history_dir_name(timestamp);
    const historyDir = path.join(ws, Constants.BUILD_HISTORY_DIR, historyDirName);
    OBITools.write_compile_list(path.join(historyDir, 'compile-list.json'), { ...compile_list, profile: Workspace.get_current_profile() ?? '' });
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



  public static async get_remote_build_output(): Promise<string | undefined> {

    const config = AppConfig.get_app_config();
    const remote_base_dir: string | undefined = config.general['remote-base-dir'];
    const ws: string = Workspace.get_workspace();
    const ws_uri: Uri = Workspace.get_workspace_uri();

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
    const downloaded_compile_list = OBITools.get_compile_list(ws_uri) || {};
    const results = await SSH_Tasks.download_build_results(result_download_plan(downloaded_compile_list, config.general));
    logger.info(`Downloaded ${results.reduce((sum, result) => sum + result.transferred, 0)} result files`);

    const failed = results.flatMap(result => result.failed);
    if (failed.length > 0)
      vscode.window.showWarningMessage(vscode.l10n.t('Build finished, but {0} result file(s) could not be downloaded (joblogs or compile messages may be missing). See the OBI log.', failed.length));

    if (DirTool.file_exists(path.join(ws, config.general['compile-list']))) {

      const compile_list: any = OBITools.get_compile_list(ws_uri) || {};
      const historyDirName = OBICommands.write_build_history(ws, compile_list, config);
      // In the background: it may ask once before the first deletion
      OBICommands.views?.apply_history_retention(historyDirName).catch((e: unknown) => logger.warn(`Build history retention failed: ${e}`));

      const sources: source.SourceCompileList[] = OBITools.get_sources_info_from_compile_list();
      const source_hashes: source.ISource = OBITools.get_source_hash_list(Workspace.get_workspace()) || {};

      for (const source of sources) {
        if (source.status == 'success') {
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



  public static get_current_active_source(): string | undefined {

    if (!vscode.window.activeTextEditor) {
      vscode.window.showWarningMessage(vscode.l10n.t('No active source'));
      return undefined;
    }

    const config = AppConfig.get_app_config();

    const file_name = vscode.window.activeTextEditor.document.fileName;
    const source = DirTool.to_obi_source(file_name);
    if (!source) {
      vscode.window.showWarningMessage(DirTool.not_in_source_dir_message(file_name));
      return undefined;
    }

    if (!config.general['supported-object-types'].includes(source.split('.').pop() ?? '')) {
      vscode.window.showWarningMessage(vscode.l10n.t('{0} is not a supported source type', source));
      return undefined;
    }

    if (!DirTool.file_exists(file_name)) {
      vscode.window.showWarningMessage(vscode.l10n.t('{0} does not exist in the source folder ({1})', source, DirTool.get_local_source_dir()));
      return undefined;
    }

    logger.info(`Source: ${source}`);

    return source
  }



  public static async run_single_build(context: vscode.ExtensionContext) {

    const source = OBICommands.get_current_active_source();

    if (!source)
      return OBICommands.views?.run_finished('run_build');

    OBICommands.run_build(context, single_source_scope(source));
  }




  public static async run_build(context: vscode.ExtensionContext, scope: BuildScope = ALL_CHANGES) {

    await OperationLock.run('Run build', async () => {
      if (await OBICommands.do_show_changes(context, scope))
        await OBICommands.do_rerun_build([], {});
    });

    OBICommands.views?.run_finished('run_build');
  }




  /**
   * Build of the current build summary (button in the build summary). `from_start`: every command runs again, also
   * those that succeeded (docs/features/done/build-from-start.md); otherwise the build continues where it stopped.
   */
  public static async rerun_build(ignore_sources: string[], ignore_sources_cmd: Record<string, string[]>, from_start: boolean = false) {

    await OperationLock.run('Run build', () => OBICommands.do_rerun_build(ignore_sources, ignore_sources_cmd, from_start));
    OBICommands.views?.run_finished('run_build');
  }




  /** Command *Rerun build*: the shown build list with its unchecked sources and commands */
  public static async run_build_from_start() {

    await OperationLock.run('Run build', async () => {
      const shown_list = OBICommands.views?.shown_compile_list() ?? AppConfig.get_app_config().general['compile-list'];
      const compile_list = OBITools.get_compile_list(Workspace.get_workspace_uri(), shown_list);
      if (!compile_list || !Array.isArray(compile_list['compiles'])) {
        vscode.window.showInformationMessage(vscode.l10n.t('There is no build list yet. Create one with Preview build.'));
        return;
      }
      const unchecked = unchecked_of(compile_list);
      await OBICommands.do_rerun_build(unchecked.ignore_sources, unchecked.ignore_sources_cmd, true);
    });
    OBICommands.views?.run_finished('run_build');
  }




  /**
   * Asks before a build from the start: it runs commands again that already succeeded, e.g. SQL scripts.
   * Always asked, whatever `obi.build.confirmRun` says.
   */
  private static async confirm_build_from_start(compile_list: unknown, ignore_sources: string[]): Promise<boolean> {

    const summary = rebuild_summary(compile_list);
    const sources = summary.sources.filter(source => !ignore_sources.includes(source));
    if (sources.length === 0)
      return true;   // nothing to build: "No sources to build" follows

    const connection = AppConfig.get_app_config().connection ?? {};
    const host = connection['remote-host'] || 'IBM i';
    const target = `${Workspace.get_current_profile() || 'default'} (${connection['ssh-user'] ? `${connection['ssh-user']}@` : ''}${host})`;

    const detail: string[] = [];
    if (summary.succeeded_cmds > 0)
      detail.push(summary.runs_sql
        ? vscode.l10n.t('{0} commands that already succeeded run again, including SQL scripts. They can change data.', summary.succeeded_cmds)
        : vscode.l10n.t('{0} commands that already succeeded run again.', summary.succeeded_cmds));

    const changed = await OBICommands.changed_since_created(sources, summary.hashes);
    if (changed > 0)
      detail.push(vscode.l10n.t('{0} sources changed since this build list was created. They are built with their current content; for a new build list, use Preview build.', changed));

    const build = vscode.l10n.t('Rerun build');
    const question = sources.length === 1
      ? vscode.l10n.t('Rerun the build of 1 object on {0}?', target)
      : vscode.l10n.t('Rerun the build of {0} objects on {1}?', sources.length, target);
    return await ask(question, [build], true, detail.join('\n\n') || undefined) === build;
  }


  /** True if the build list (relative to the workspace) is not the current one, but one of the build history */
  private static is_history_list(compile_list_name: string): boolean {
    const ws = Workspace.get_workspace();
    return path.resolve(ws, compile_list_name) !== path.resolve(ws, AppConfig.get_app_config().general['compile-list']);
  }


  /** Number of the sources whose file differs from the hash in the build list (missing files aren't counted) */
  private static async changed_since_created(sources: string[], hashes: Record<string, string>): Promise<number> {
    const source_dir = DirTool.get_local_source_dir();
    const changed = await Promise.all(sources.filter(source => hashes[source]).map(async source => {
      try {
        return await md5_file(path.join(source_dir, source)) !== hashes[source];
      }
      catch {
        return false;
      }
    }));
    return changed.filter(Boolean).length;
  }




  private static async do_rerun_build(ignore_sources: string[], ignore_sources_cmd: Record<string, string[]>, from_start: boolean = false) {

    const shown_list = OBICommands.views?.shown_compile_list() ?? AppConfig.get_app_config().general['compile-list'];
    try {

      // Branch build: the list must belong to the current branch, and the OBI on IBM i must create the libraries (spec B7, B5)
      const shown = OBITools.get_compile_list(Workspace.get_workspace_uri(), shown_list);
      await BranchBuild.check_run(shown);

      // The configuration changed since the list was created: update its commands first (setting obi.build.refreshCommands)
      const compile_list = Array.isArray(shown?.['compiles']) ? await RefreshCommands.before_build(shown, shown_list) : shown;
      if (compile_list === undefined)
        return;

      // A build of the history always starts from the beginning
      const restart = from_start || OBICommands.is_history_list(shown_list);
      if (restart && !await OBICommands.confirm_build_from_start(compile_list, ignore_sources))
        return;

      OBITools.update_compile_list(ignore_sources, ignore_sources_cmd, shown_list, restart, compile_list);

      const sources: string[] = OBITools.get_sources_2_build_from_compile_list(true);
      let history_dir_name: string | undefined;
      if (sources.length > 0) {
        history_dir_name = await OBICommands.run_build_process(sources, false, restart);
      }
      else {
        vscode.window.showInformationMessage(vscode.l10n.t('No sources to build'));
      }

      await OBICommands.views?.show_current_results();
      if (history_dir_name) {
        await OBICommands.views?.reveal_history_build(history_dir_name);
      }
      OBICommands.views?.last_build_changed();
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Build failed'), e, OBICommands.new_build_list_actions(e, shown_list));
    }
  }



  /** build_context.error of the downloaded build list: shown with the stderr and a button for the details. True if there is one */
  private static report_branch_lib_error(): boolean {
    const error = build_context_of(OBITools.get_compile_list(Workspace.get_workspace_uri()))?.error;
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



  /** "Create a new build list" for a refused branch build: of the same build package, or of the changed sources */
  public static new_build_list_actions(e: unknown, compile_list_name: string): { title: string; run: () => unknown }[] {
    if (!(e instanceof BranchBuildRefusal) || !e.new_build_list)
      return [];
    const compile_list = OBITools.get_compile_list(Workspace.get_workspace_uri(), compile_list_name);
    const command = compile_list?.['package'] ? 'obi.build-package.show-build-list' : 'obi.show_changes';
    return [{ title: vscode.l10n.t('Create a new build list'), run: () => vscode.commands.executeCommand(command) }];
  }



  public static async show_single_changes(context: vscode.ExtensionContext): Promise<boolean> {
    const source = OBICommands.get_current_active_source();

    if (!source) {
      OBICommands.views?.run_finished('show_changes');
      return false;
    }

    return await OBICommands.show_changes(context, single_source_scope(source));
  }




  public static async show_changes(context: vscode.ExtensionContext, scope: BuildScope = ALL_CHANGES): Promise<boolean> {

    const is_success = await OperationLock.run('Preview build', () => OBICommands.do_show_changes(context, scope));

    OBICommands.views?.run_finished('show_changes');
    OBICommands.views?.last_build_changed();

    return is_success ?? false;
  }




  /**
   * The local OBI has just created the build list: its `git` is the branch and commit of now, kept by later writes
   * (deployment guard D1). With branch build also `dirty`: uncommitted changes in the source folder (D4).
   */
  private static record_created_list(): void {
    const file = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compile-list']);
    const created = OBITools.get_compile_list(Workspace.get_workspace_uri());
    if (!created)
      return;
    GitInfo.attach_git_info(created, Workspace.get_workspace());
    if (BranchBuild.is_active() && created['git']) {
      const dirty = BranchBuild.source_dir_dirty();
      if (dirty !== undefined)
        created['git']['dirty'] = dirty;
    }
    OBITools.write_compile_list(file, created);

    // Branch build on, but a main build: e.g. no git repository or a detached HEAD (spec C3)
    const context = build_context_of(created);
    if (context?.warning)
      vscode.window.showWarningMessage(vscode.l10n.t('Branch build: {0}', context.warning));
    if (context?.mode === 'branch' && !created['package'])
      OBICommands.offer_branch_package(context.branch ?? undefined);
  }


  /**
   * Spec P3: a branch build of changed or single sources, and no build package named after the branch yet: offer
   * once per branch to create one. Only package builds can be deployed.
   */
  private static offer_branch_package(branch: string | undefined): void {
    const name = suggest_package_name(branch);
    const state = OBITools.ext_context?.workspaceState;
    const key = `obi.branch-build.package-offered|${branch}`;
    if (!name || !state || state.get<boolean>(key))
      return;
    if (new BuildPackageStore(Workspace.get_workspace()).names().some(existing => existing.toLowerCase() === name.toLowerCase()))
      return;
    state.update(key, true);
    const create = vscode.l10n.t('Create build package');
    vscode.window.showInformationMessage(vscode.l10n.t('Branch {0} has no build package yet. Only package builds can be deployed: create one with the name of the branch?', branch ?? ''), create)
      .then(answer => { if (answer === create) vscode.commands.executeCommand('obi.build-package.create'); });
  }



  /** Arguments of `create` for the local OBI: `--source` for one source, `--package` for a build package */
  private static local_obi_create_args(config: AppConfig, scope: BuildScope): string[] {
    if (scope.kind === 'changes')
      return OBICommands.local_obi_args(config, 'create');
    if (scope.package) {
      if (!is_valid_package_name(scope.package.name))
        throw new Error(`Invalid build package name '${scope.package.name}'`);
      return OBICommands.local_obi_args(config, 'create', undefined, [`--package=${scope.package.name}`]);
    }
    if (scope.sources.length !== 1)
      throw new Error('The OBI backend creates a build list for one source or a build package only');
    return OBICommands.local_obi_args(config, 'create', scope.sources[0]);
  }



  private static async do_show_changes(context: vscode.ExtensionContext, scope: BuildScope = ALL_CHANGES): Promise<boolean> {

    let is_success: boolean = false;
    OBITools.self_check();

    const config = AppConfig.get_app_config();

    if (config.attributes_missing()) {
      vscode.window.showErrorMessage(vscode.l10n.t('Missing config settings. Please check your configuration.'));
      vscode.commands.executeCommand('obi.controller.config');
      return false;
    }

    try {
      // Branch build: only with a local OBI of version 6 or newer (spec B3, B4)
      BranchBuild.check_local_backend();
      if (OBITools.without_local_obi() || !config.general['local-obi-dir'])
        await OBITools.generate_source_change_lists(scope);
      else {
        logger.info(`WS: ${Workspace.get_workspace()}`);
        const args = [...OBICommands.local_obi_create_args(config, scope), ...BranchBuild.args()];
        BuildOutput.start(scope.kind === 'sources' && scope.package ? `Build package ${scope.package.name} (local OBI)` : 'Preview build (local OBI)');
        let unknown_package_argument = false;
        let unknown_branch_argument = false;
        try {
          await SystemCmdExecution.run_system_cmd(Workspace.get_workspace(), OBICommands.local_obi_python(), args, 'show_changes', {
            token: OperationLock.token,
            on_line: line => {
              BuildOutput.line(line);
              // argparse of a local OBI older than build packages, or than branch builds
              if (/unrecognized arguments:.*--package/.test(line))
                unknown_package_argument = true;
              if (is_unknown_branch_argument(line))
                unknown_branch_argument = true;
            }
          });
        }
        catch (e: unknown) {
          if (unknown_branch_argument)
            throw new BranchBuildRefusal(BranchBuild.local_too_old_text());
          if (!unknown_package_argument)
            throw e;
          // The old backend stopped before it wrote status.json, so check_obi_response can't offer the update
          const local_obi_dir = OBITools.get_local_obi_dir();
          show_error(
            vscode.l10n.t('Preview build failed'),
            new Error(vscode.l10n.t('The local OBI is too old for build packages. Update it in {0} (e.g. git pull).', local_obi_dir ?? ''), { cause: e }),
            local_obi_dir ? [{ title: vscode.l10n.t('Update'), run: () => BackendUpdate.update_now(local_obi_dir, false).catch((err: unknown) => show_error(vscode.l10n.t('Updating the OBI backend in {0} failed', local_obi_dir), err)) }] : []
          );
          return false;
        }

        // The backend ends with exit code 0 also after an error (e.g. an invalid build package), which can leave the
        // previous build list in place: don't show or build it. The OBI Build view shows the message (OBIController.check_obi_response).
        // On success there is none: create deletes the build output
        const status_file = path.join(Workspace.get_workspace(), Constants.OBI_STATUS_FILE);
        const status = DirTool.file_exists(status_file) ? DirTool.get_json(status_file, false) : undefined;
        if (status && status['status'] === 'error') {
          logger.error(`Local OBI could not create the build list: ${status['message']}`);
          return false;
        }

        // Python OBI doesn't know about git info: add it to the compile-list it just wrote
        OBICommands.record_created_list();
      }

      // Fingerprint of the configuration, to see later whether the commands are out of date
      RefreshCommands.stamp_current_list();
      OBICommands.views?.show_build_summary();
      is_success = true;
      // Not awaited: the summary is shown meanwhile
      DependencyCheck.after_preview().catch((e: unknown) => logger.warn(`Dependency check after Preview build failed: ${e}`));
    }
    catch (error: unknown) {
      show_error(vscode.l10n.t('Preview build failed'), error);
    }

    return is_success;
  }




  public static async reset_compiled_object_list() {
    await OperationLock.run('Reset compiled object list', () => OBICommands.do_reset_compiled_object_list());
  }



  private static async do_reset_compiled_object_list() {

    const config = AppConfig.get_app_config();

    try {
      if (!config.general['compiled-object-list'])
        throw Error(`Invalid config for config.general['compiled-object-list']: ${config.general['compiled-object-list']}`);

      const object_list_file: string = config.general['compiled-object-list'];
      // Without cache: the reset is the way out if a change wasn't detected
      const source_hashes = await OBITools.retrieve_current_source_hashes(false);
      DirTool.write_json(path.join(Workspace.get_workspace(), object_list_file), source_hashes);
      vscode.window.showInformationMessage(vscode.l10n.t('Object list created'));

      //await SSH_Tasks.transfer_files([object_list_file]);
      //vscode.window.showInformationMessage(`Object list transferred to IBM i`);
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Resetting the compiled object list failed'), e);
    }
  }



  /**
   * Stores the current hash of a source in the compiled object list: the source counts as built
   * and is not part of the next build (unless something it depends on changed).
   */
  public static async store_source_hash(source: string): Promise<void> {

    const object_list_file = AppConfig.get_app_config().general['compiled-object-list'];
    const file = path.join(DirTool.get_local_source_dir(), source);
    if (!has_extension(source, AppConfig.get_app_config().general['supported-object-types'] || [])) {
      vscode.window.showWarningMessage(vscode.l10n.t('{0} is not a supported source type', source));
      return;
    }
    if (!DirTool.file_exists(file)) {
      vscode.window.showErrorMessage(vscode.l10n.t('Source {0} not found in the OBI project', source));
      return;
    }

    await OperationLock.run('Edit compiled object list', async () => {
      try {
        const hash = await md5_file(file);
        const previous = OBITools.set_source_hash(source, hash);
        logger.info(`Compiled object list: hash of ${source} set to ${hash} (before: ${previous ?? 'none'})`);
        vscode.window.showInformationMessage(previous === hash
          ? vscode.l10n.t('{0}: the current hash is already stored in {1}.', source, object_list_file)
          : vscode.l10n.t('{0}: current hash stored in {1}. It counts as built.', source, object_list_file));
      }
      catch (e: unknown) {
        DirTool.show_save_error(e);
      }
    });
  }



  /** Removes the hash of a source from the compiled object list: the source counts as new and is part of the next build */
  public static async remove_source_hash(source: string): Promise<void> {

    const object_list_file = AppConfig.get_app_config().general['compiled-object-list'];

    await OperationLock.run('Edit compiled object list', async () => {
      try {
        const previous = OBITools.set_source_hash(source, undefined);
        logger.info(`Compiled object list: hash of ${source} removed (was: ${previous ?? 'none'})`);
        vscode.window.showInformationMessage(previous === undefined
          ? vscode.l10n.t('{0} has no hash in {1}.', source, object_list_file)
          : vscode.l10n.t('{0}: hash removed from {1}. It counts as new at the next build.', source, object_list_file));
      }
      catch (e: unknown) {
        DirTool.show_save_error(e);
      }
    });
  }



  public static async get_remote_build_results() {
    await OperationLock.run('Get build results', () => OBICommands.do_get_remote_build_results());
  }



  private static async do_get_remote_build_results() {

    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t('Run build'),
    },
      async progress => {
        
        progress.report({
          message: vscode.l10n.t('Get all outputs back to you')
        });
        await OBICommands.get_remote_build_output();

        progress.report({
          message: vscode.l10n.t('Update views')
        });

        await OBICommands.views?.update_build_summary();
        OBICommands.views?.last_build_changed();
      });

    vscode.window.showInformationMessage(vscode.l10n.t('Build results retrieved'));
  }

}
import * as vscode from 'vscode';
import * as path from 'path';
import { rebuild_summary, unchecked_of } from '../../shared/CompileListReset';
import { AppConfig } from '../config/AppConfig';
import { BranchBuild, BranchBuildRefusal } from './BranchBuild';
import { BuildListFile } from './BuildListFile';
import { RegisteredViews } from './BuildViews';
import { PreviewBuild } from './PreviewBuild';
import { RefreshCommands } from './RefreshCommands';
import { RemoteBuild } from './RemoteBuild';
import { CurrentSourceHashes } from '../utilities/CurrentSourceHashes';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { ask, show_error } from '../utilities/Notify';
import { OperationLock } from '../utilities/OperationLock';
import { SystemCmdExecution } from '../utilities/SystemCmdExecution';
import { Workspace } from '../utilities/Workspace';
import { ALL_CHANGES, BuildScope, single_source_scope } from './compile_list/BuildScope';
import { md5_file } from './compile_list/modules/source_hashes';


/**
 * The build commands (extension.ts registers them). These entry points run inside OperationLock.run(...); the modules
 * they call (PreviewBuild, RemoteBuild) and the do_* functions don't lock.
 */
export class OBICommands {

  /** Cancel button (OBI Build view, status bar menu): the running operation and all local OBI processes */
  public static cancel_running(): void {
    OperationLock.cancel();
    SystemCmdExecution.abort_all();
    CurrentSourceHashes.cancel();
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


  public static async run_single_build() {

    const source = OBICommands.get_current_active_source();

    if (!source)
      return RegisteredViews.current?.run_finished('run_build');

    OBICommands.run_build(single_source_scope(source));
  }


  public static async run_build(scope: BuildScope = ALL_CHANGES) {

    await OperationLock.run('Run build', async () => {
      if (await PreviewBuild.create(scope))
        await OBICommands.do_rerun_build([], {});
    });

    RegisteredViews.current?.run_finished('run_build');
  }


  /**
   * Build of the current build summary (button in the build summary). `from_start`: every command runs again, also
   * those that succeeded (docs/features/done/build-from-start.md); otherwise the build continues where it stopped.
   */
  public static async rerun_build(ignore_sources: string[], ignore_sources_cmd: Record<string, string[]>, from_start: boolean = false) {

    await OperationLock.run('Run build', () => OBICommands.do_rerun_build(ignore_sources, ignore_sources_cmd, from_start));
    RegisteredViews.current?.run_finished('run_build');
  }


  /** Command *Rerun build*: the shown build list with its unchecked sources and commands */
  public static async run_build_from_start() {

    await OperationLock.run('Run build', async () => {
      const shown_list = RegisteredViews.current?.shown_compile_list() ?? AppConfig.get_app_config().general['compile-list'];
      const compile_list = BuildListFile.get_compile_list(Workspace.get_workspace_uri(), shown_list);
      if (!compile_list || !Array.isArray(compile_list['compiles'])) {
        vscode.window.showInformationMessage(vscode.l10n.t('There is no build list yet. Create one with Preview build.'));
        return;
      }
      const unchecked = unchecked_of(compile_list);
      await OBICommands.do_rerun_build(unchecked.ignore_sources, unchecked.ignore_sources_cmd, true);
    });
    RegisteredViews.current?.run_finished('run_build');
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

    const shown_list = RegisteredViews.current?.shown_compile_list() ?? AppConfig.get_app_config().general['compile-list'];
    try {

      // Branch build: the list must belong to the current branch, and the OBI on IBM i must create the libraries (spec B7, B5)
      const shown = BuildListFile.get_compile_list(Workspace.get_workspace_uri(), shown_list);
      await BranchBuild.check_run(shown);

      // The configuration changed since the list was created: update its commands first (setting obi.build.refreshCommands)
      const compile_list = Array.isArray(shown?.['compiles']) ? await RefreshCommands.before_build(shown, shown_list) : shown;
      if (compile_list === undefined)
        return;

      // A build of the history always starts from the beginning
      const restart = from_start || OBICommands.is_history_list(shown_list);
      if (restart && !await OBICommands.confirm_build_from_start(compile_list, ignore_sources))
        return;

      BuildListFile.update_compile_list(ignore_sources, ignore_sources_cmd, shown_list, restart, compile_list);

      const sources: string[] = BuildListFile.get_sources_2_build_from_compile_list(true);
      let history_dir_name: string | undefined;
      if (sources.length > 0) {
        history_dir_name = await RemoteBuild.run_build_process(sources, restart);
      }
      else {
        vscode.window.showInformationMessage(vscode.l10n.t('No sources to build'));
      }

      await RegisteredViews.current?.show_current_results();
      if (history_dir_name) {
        await RegisteredViews.current?.reveal_history_build(history_dir_name);
      }
      RegisteredViews.current?.last_build_changed();
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Build failed'), e, OBICommands.new_build_list_actions(e, shown_list));
    }
  }


  /** "Create a new build list" for a refused branch build: of the same build package, or of the changed sources */
  public static new_build_list_actions(e: unknown, compile_list_name: string): { title: string; run: () => unknown }[] {
    if (!(e instanceof BranchBuildRefusal) || !e.new_build_list)
      return [];
    const compile_list = BuildListFile.get_compile_list(Workspace.get_workspace_uri(), compile_list_name);
    const command = compile_list?.['package'] ? 'obi.build-package.show-build-list' : 'obi.show_changes';
    return [{ title: vscode.l10n.t('Create a new build list'), run: () => vscode.commands.executeCommand(command) }];
  }


  public static async show_single_changes(): Promise<boolean> {
    const source = OBICommands.get_current_active_source();

    if (!source) {
      RegisteredViews.current?.run_finished('show_changes');
      return false;
    }

    return await OBICommands.show_changes(single_source_scope(source));
  }


  public static async show_changes(scope: BuildScope = ALL_CHANGES): Promise<boolean> {

    const is_success = await OperationLock.run('Preview build', () => PreviewBuild.create(scope));

    RegisteredViews.current?.run_finished('show_changes');
    RegisteredViews.current?.last_build_changed();

    return is_success ?? false;
  }


  public static async get_remote_build_results() {
    await OperationLock.run('Get build results', () => OBICommands.do_get_remote_build_results());
  }


  private static async do_get_remote_build_results() {

    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t('Download results'),
    },
      async progress => {
        
        progress.report({
          message: vscode.l10n.t('Get all outputs back to you')
        });
        await RemoteBuild.get_remote_build_output();

        progress.report({
          message: vscode.l10n.t('Update views')
        });

        await RegisteredViews.current?.update_build_summary();
        RegisteredViews.current?.last_build_changed();
      });

    vscode.window.showInformationMessage(vscode.l10n.t('Build results retrieved'));
  }
}

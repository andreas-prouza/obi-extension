// Updating the commands of a build list from the configuration (docs/features/done/build-list-refresh-commands.md)

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfig } from '../config/AppConfig';
import { Workspace } from '../utilities/Workspace';
import { DirTool } from '../utilities/DirTool';
import { OBITools } from '../utilities/OBITools';
import { OperationLock } from '../utilities/OperationLock';
import { SystemCmdExecution } from '../utilities/SystemCmdExecution';
import { ExtensionSettings } from '../utilities/ExtensionSettings';
import { logger } from '../utilities/Logger';
import { ask, show_error } from '../utilities/Notify';
import { Constants } from '../../shared/Constants';
import { config_without_secrets } from '../../shared/Redact';
import { is_unknown_branch_argument } from '../../shared/BranchBuild';
import { BranchBuild, BranchBuildRefusal } from './BranchBuild';
import { BackendUpdate } from './BackendUpdate';
import { DependencyList } from './Dependency';
import { getActiveExtendedSourcesConfig } from './compile_list/modules/app_config_tools';
import { getSourceBuildCmds } from './compile_list/modules/build_cmds';
import { getSourceVariables } from './compile_list/modules/properties';
import { create_build_list_context } from './compile_list/modules/context';
import { report_unresolved_variables } from './compile_list/createBuildList';
import { FreshSource, List, REFRESH_CMDS_BACKEND_VERSION, RefreshResult, cmds_text, config_stamp, merge_refreshed_cmds } from './compile_list/modules/refresh_cmds';


/** What this module needs from OBICommands and the build summary, registered by extension.ts (no import cycle) */
export interface RefreshHooks {
  local_obi_python(): string;
  local_obi_args(config: AppConfig, action: string, source?: string, extra?: string[]): string[];
  /** The open build summary shows the list again */
  list_changed(): Promise<void>;
}


export class RefreshCommands {

  /** Scheme of the two read-only documents of "Show changes" */
  public static readonly SCHEME = 'obi-refresh';

  private static hooks: RefreshHooks | undefined;
  private static readonly texts = new Map<string, string>();
  /** Stamp the notification after saving the configuration was shown for: once per stamp */
  private static offered_stamp: string | undefined;


  public static init(context: vscode.ExtensionContext, hooks: RefreshHooks): void {
    RefreshCommands.hooks = hooks;
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(RefreshCommands.SCHEME, {
      provideTextDocumentContent: uri => RefreshCommands.texts.get(uri.path) ?? ''
    }));
  }


  /** Fingerprint of everything the commands are generated from (without secrets, connection and dependencies) */
  public static current_stamp(): string {
    const config = config_without_secrets(AppConfig.get_app_config());
    const ws = Workspace.get_workspace();
    const read = (file: string): unknown => {
      try {
        const text = fs.readFileSync(file, 'utf8');
        try {
          return file.endsWith('.json') ? JSON.parse(text) : DirTool.read_toml_strict(file);
        }
        catch {
          return text;   // broken: its text, so a fix changes the stamp too
        }
      }
      catch {
        return null;   // missing
      }
    };
    return config_stamp({
      general: config.general,
      global: config.global,
      esp: getActiveExtendedSourcesConfig().extended_source_processing,
      source_config: read(path.join(ws, Constants.OBI_SOURCE_CONFIG_FILE)),
      source_infos: config.general['source-infos'] ? read(path.join(ws, config.general['source-infos'])) : null,
      profile: Workspace.get_current_profile() ?? '',
    });
  }


  /** True if the list was created with another configuration. Lists without a stamp (older ones) never are */
  public static is_outdated(compile_list: unknown): boolean {
    const stamp = typeof compile_list === 'object' && compile_list !== null ? (compile_list as List).config_stamp : undefined;
    if (typeof stamp !== 'string')
      return false;
    try {
      return stamp !== RefreshCommands.current_stamp();
    }
    catch (e: unknown) {
      logger.warn(`Configuration stamp: ${e}`);
      return false;
    }
  }


  /** After Preview build: the current build list gets the stamp of the configuration it was created with */
  public static stamp_current_list(): void {
    const file = RefreshCommands.current_list_path();
    const compile_list = OBITools.get_compile_list(Workspace.get_workspace_uri());
    if (!compile_list || !Array.isArray(compile_list['compiles']))
      return;
    compile_list['config_stamp'] = RefreshCommands.current_stamp();
    OBITools.write_compile_list(file, compile_list);
  }


  private static current_list_path(): string {
    return path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compile-list']);
  }


  /** Commands and variables of the sources of the list, from the engine Preview build uses */
  private static async generate(compile_list: List, list_name: string): Promise<Record<string, FreshSource>> {

    // Branch build: only the local OBI knows the branch libraries
    BranchBuild.check_local_backend();
    const config = AppConfig.get_app_config();

    if (OBITools.without_local_obi() || !config.general['local-obi-dir']) {
      const ctx = create_build_list_context();
      const esp = getActiveExtendedSourcesConfig();
      const source_dir = DirTool.get_local_source_dir();
      const fresh: Record<string, FreshSource> = {};
      for (const level of compile_list.compiles) {
        for (const entry of level.sources ?? []) {
          if (fresh[entry.source] || !DirTool.file_exists(path.join(source_dir, entry.source)))
            continue;
          fresh[entry.source] = { cmds: getSourceBuildCmds(entry.source, config, esp, ctx), variables: getSourceVariables(config, entry.source, ctx) };
        }
      }
      report_unresolved_variables();
      return fresh;
    }

    const version = BranchBuild.local_backend_version();
    if (version !== undefined && version < REFRESH_CMDS_BACKEND_VERSION)
      throw new LocalObiTooOld();
    const hooks = RefreshCommands.hooks;
    if (!hooks)
      throw new Error('RefreshCommands is not initialised');

    const args = hooks.local_obi_args(config, 'refresh_cmds', undefined, [`--compile-list-dir=${path.dirname(list_name)}`, ...BranchBuild.args()]);
    let unknown_branch_argument = false;
    try {
      await SystemCmdExecution.run_system_cmd(Workspace.get_workspace(), hooks.local_obi_python(), args, 'refresh_cmds', {
        token: OperationLock.token,
        on_line: line => { if (is_unknown_branch_argument(line)) unknown_branch_argument = true; }
      });
    }
    catch (e: unknown) {
      throw unknown_branch_argument ? new BranchBuildRefusal(BranchBuild.local_too_old_text()) : e;
    }
    // The backend ends with exit code 0 also after an error, e.g. a list of another ticket
    const status = DirTool.get_json(path.join(Workspace.get_workspace(), Constants.OBI_STATUS_FILE), false);
    if (status?.['status'] === 'error') {
      const message = String(status['message'] ?? '');
      throw /Create a new build list/i.test(message) ? new BranchBuildRefusal(message, true) : new Error(message);
    }
    if (typeof status?.['sources'] !== 'object' || status['sources'] === null)
      throw new Error(vscode.l10n.t('The local OBI did not return the commands.'));
    return status['sources'] as Record<string, FreshSource>;
  }


  private static async merge(compile_list: List, list_name: string): Promise<{ plain: RefreshResult; with_edited: RefreshResult }> {
    const fresh = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Generating the build commands…') },
      () => RefreshCommands.generate(compile_list, list_name));
    const dependencies = await DependencyList.get_dependencies();
    return {
      plain: merge_refreshed_cmds(compile_list, fresh, dependencies, false),
      with_edited: merge_refreshed_cmds(compile_list, fresh, dependencies, true),
    };
  }


  /** Errors of generate: an outdated local OBI gets the Update button */
  private static show_failure(e: unknown): void {
    if (e instanceof LocalObiTooOld) {
      const local_obi_dir = OBITools.get_local_obi_dir();
      show_error(vscode.l10n.t('Updating the build commands failed'), e,
        local_obi_dir ? [{ title: vscode.l10n.t('Update'), run: () => BackendUpdate.update_now(local_obi_dir, false).catch((err: unknown) => show_error(vscode.l10n.t('Updating the OBI backend in {0} failed', local_obi_dir), err)) }] : []);
      return;
    }
    show_error(vscode.l10n.t('Updating the build commands failed'), e);
  }


  /** Lines for the questions and the log: what else the update does or leaves out */
  private static details(result: RefreshResult): string[] {
    const lines: string[] = [];
    if (result.reset.length > 0)
      lines.push(vscode.l10n.t('{0} sources that were built successfully must be built again.', result.reset.length));
    if (result.edited_skipped.length > 0)
      lines.push(vscode.l10n.t('{0} sources have commands you edited; they are not updated: {1}', result.edited_skipped.length, result.edited_skipped.join(', ')));
    if (result.ignore_dropped > 0)
      lines.push(vscode.l10n.t('{0} unchecked commands change and are checked again.', result.ignore_dropped));
    if (result.no_cmds.length > 0)
      lines.push(vscode.l10n.t('The configuration has no commands for {0} any more; they stay as they are.', result.no_cmds.join(', ')));
    if (result.missing.length > 0)
      lines.push(vscode.l10n.t('These sources no longer exist; their commands stay as they are: {0}', result.missing.join(', ')));
    return lines;
  }


  /** Command *Update build commands* (also from the build summary): the current build list */
  public static async refresh_command(): Promise<void> {
    await OperationLock.run('Update build commands', async () => {
      try {
        await RefreshCommands.do_refresh();
      }
      catch (e: unknown) {
        RefreshCommands.show_failure(e);
      }
    });
  }


  private static async do_refresh(): Promise<void> {

    const file = RefreshCommands.current_list_path();
    const list_name = AppConfig.get_app_config().general['compile-list'];
    const compile_list = OBITools.get_compile_list(Workspace.get_workspace_uri()) as List | undefined;
    if (!compile_list || !Array.isArray(compile_list.compiles)) {
      vscode.window.showInformationMessage(vscode.l10n.t('There is no build list yet. Create one with Preview build.'));
      return;
    }

    const { plain, with_edited } = await RefreshCommands.merge(compile_list, list_name);
    const stamp = RefreshCommands.current_stamp();

    if (with_edited.changed_sources.length === 0) {
      plain.compile_list.config_stamp = stamp;
      OBITools.write_compile_list(file, plain.compile_list);
      await RefreshCommands.hooks?.list_changed();
      vscode.window.showInformationMessage(vscode.l10n.t('The build commands are up to date.'));
      return;
    }

    const update = vscode.l10n.t('Update');
    const update_edited = vscode.l10n.t('Update, also edited commands');
    const show = vscode.l10n.t('Show changes');
    // Only edited commands change: Update alone would change nothing
    const buttons = [
      ...(plain.changed_sources.length > 0 ? [update] : []),
      ...(plain.edited_skipped.length > 0 ? [update_edited] : []),
      show,
    ];
    const question = vscode.l10n.t('{0} commands of {1} sources change.', with_edited.changed_cmds, with_edited.changed_sources.length);
    const detail = RefreshCommands.details(plain).join('\n\n') || undefined;

    let choice = await ask(question, buttons, true, detail);
    if (choice === show) {
      await RefreshCommands.show_diff(compile_list, with_edited);
      // Not modal: the diff stays usable
      choice = await ask(question, buttons.filter(button => button !== show), false, detail);
    }
    if (choice !== update && choice !== update_edited)
      return;

    const result = choice === update_edited ? with_edited : plain;
    result.compile_list.config_stamp = stamp;
    OBITools.write_compile_list(file, result.compile_list);
    logger.info(`Build commands updated: ${result.changed_cmds} commands of ${result.changed_sources.join(', ')}; reset: ${result.reset.join(', ')}`);
    await RefreshCommands.hooks?.list_changed();
    vscode.window.showInformationMessage(vscode.l10n.t('{0} commands of {1} sources updated.', result.changed_cmds, result.changed_sources.length));
  }


  private static async show_diff(before: List, result: RefreshResult): Promise<void> {
    const id = Date.now().toString(36);
    RefreshCommands.texts.set(`/${id}/current`, cmds_text(before, result.changed_sources));
    RefreshCommands.texts.set(`/${id}/updated`, cmds_text(result.compile_list, result.changed_sources));
    await vscode.commands.executeCommand('vscode.diff',
      vscode.Uri.from({ scheme: RefreshCommands.SCHEME, path: `/${id}/current` }),
      vscode.Uri.from({ scheme: RefreshCommands.SCHEME, path: `/${id}/updated` }),
      vscode.l10n.t('Build commands: current ↔ from the configuration'));
  }


  /**
   * Before a build (setting `obi.build.refreshCommands`): the list to build, with updated commands if its configuration
   * changed and the user wants it; undefined to cancel. Edited commands are never replaced here.
   */
  public static async before_build(compile_list: List, list_name: string): Promise<List | undefined> {

    if (!RefreshCommands.is_outdated(compile_list))
      return compile_list;
    const mode = ExtensionSettings.build_refresh_commands();
    if (mode === 'never')
      return compile_list;

    if (mode === 'ask') {
      const update = vscode.l10n.t('Update and build');
      const as_is = vscode.l10n.t('Build as it is');
      const choice = await ask(vscode.l10n.t('The configuration changed since this build list was created. Update its commands before the build?'), [update, as_is], true);
      if (choice === undefined)
        return undefined;
      if (choice === as_is)
        return compile_list;
    }

    try {
      const { plain } = await RefreshCommands.merge(compile_list, list_name);
      plain.compile_list.config_stamp = RefreshCommands.current_stamp();
      logger.info(`Build commands updated before the build: ${plain.changed_cmds} commands of ${plain.changed_sources.join(', ') || 'no source'}`);
      const details = RefreshCommands.details(plain);
      if (details.length > 0)
        details.forEach(line => logger.info(line));
      if (plain.edited_skipped.length > 0)
        vscode.window.showWarningMessage(vscode.l10n.t('{0} sources have commands you edited; they are not updated: {1}', plain.edited_skipped.length, plain.edited_skipped.join(', ')));
      return plain.compile_list;
    }
    catch (e: unknown) {
      RefreshCommands.show_failure(e);
      return undefined;
    }
  }


  /** After the configuration was saved: offers the update once, if the current build list isn't complete and is out of date */
  public static offer_after_save(): void {
    try {
      const compile_list = OBITools.get_compile_list(Workspace.get_workspace_uri());
      if (!compile_list || OBITools.is_compile_list_completed(compile_list) || !RefreshCommands.is_outdated(compile_list))
        return;
      const stamp = RefreshCommands.current_stamp();
      if (RefreshCommands.offered_stamp === stamp)
        return;
      RefreshCommands.offered_stamp = stamp;

      const update = vscode.l10n.t('Update');
      vscode.window.showInformationMessage(vscode.l10n.t('The configuration changed. Update the commands of the build list?'), update, vscode.l10n.t('Not now'))
        .then(choice => { if (choice === update) vscode.commands.executeCommand('obi.refresh_build_commands'); });
    }
    catch (e: unknown) {
      logger.warn(`Offer to update the build commands: ${e}`);
    }
  }
}


/** The local OBI has no action refresh_cmds yet */
class LocalObiTooOld extends Error {
  constructor() {
    super(vscode.l10n.t('The local OBI is too old to update build commands (version {0} needed). Update it in {1} (e.g. git pull).', REFRESH_CMDS_BACKEND_VERSION, OBITools.get_local_obi_dir() ?? ''));
    this.name = 'LocalObiTooOld';
  }
}

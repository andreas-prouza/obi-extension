import * as vscode from 'vscode';
import * as path from 'path';
import { sources_to_build, sources_without_commands } from '../../shared/BuildStatus';
import { CompileList, CompileSource } from '../../shared/CompileList';
import { reset_for_rebuild } from '../../shared/CompileListReset';
import { AppConfig } from '../config/AppConfig';
import { DirTool } from '../utilities/DirTool';
import { GitInfo } from '../utilities/GitInfo';
import { Workspace } from '../utilities/Workspace';


/** Reads and writes the build list (compile-list.json), the current one or one of the build history */
export class BuildListFile {

  public static get_compile_list(workspaceUri: vscode.Uri, compileListFileName: string|undefined=undefined): CompileList | undefined {

    if (AppConfig.attributes_missing())
      return undefined;
    
    const config = AppConfig.get_app_config();

    if (!compileListFileName) {
      if (!config.general['compile-list']) {
        vscode.window.showErrorMessage(vscode.l10n.t('OBI config is invalid'));
        throw Error('OBI config is invalid');
      }
    }

    const file_path: string = compileListFileName ? path.join(workspaceUri.fsPath, compileListFileName) : path.join(workspaceUri.fsPath, config.general['compile-list']);

    // Converting to JSON 
    const compile_list = DirTool.get_json<CompileList>(file_path);

    if (typeof compile_list != 'object' || compile_list == null || (compile_list instanceof Array) || (compile_list instanceof Date))
      return undefined;

    if (!compile_list['compiles'] || !compile_list['timestamp'])
      return undefined;

    return compile_list
  }


  /**
   * Writes a compile-list object to disk. Its `git` (branch and commit) is the one of the moment the list was
   * created (createBuildList, PreviewBuild.record_created_list) and is kept: an edit after switching the branch must
   * not make the list claim the new branch (deployment guard D1). A list without `git` gets the current one.
   */
  public static write_compile_list(file_path: string, compile_list: CompileList): void {
    if (!('git' in compile_list))
      GitInfo.attach_git_info(compile_list, Workspace.get_workspace());
    DirTool.write_json(file_path, compile_list);
  }


  /**
   * Applies the checkboxes of the build summary to the shown build list and writes it to the default path, which the
   * build transfers. With `from_start` (and always for a build of the history) every command is reset to `new` first,
   * without the output of the previous run (docs/features/done/build-from-start.md). `list`: the shown list as already read
   * (e.g. with updated commands), instead of reading it again.
   */
  public static update_compile_list(ignore_sources: string[], ignore_sources_cmd: Record<string, string[]>, compileListFileName?: string, from_start: boolean = false, list?: CompileList): void {
    let compile_list = list ?? BuildListFile.get_compile_list(Workspace.get_workspace_uri(), compileListFileName);

    const default_path = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compile-list']);
    const current_path = compileListFileName ? path.join(Workspace.get_workspace(), compileListFileName) : default_path;
    const from_history = current_path !== default_path;

    // Never write an empty list over the current one
    if (!compile_list || !Array.isArray(compile_list['compiles']))
      throw new Error(vscode.l10n.t('The build list {0} could not be read.', current_path));

    if (from_start || from_history)
      compile_list = reset_for_rebuild(compile_list);

    for (const level_item of compile_list['compiles']) {
      for (const source of level_item['sources']) {
        source['ignore'] = false;
        if (ignore_sources.includes(source['source'])) {
          source['ignore'] = true;
        }
        for (const cmd of source['cmds']) {
          cmd['ignore'] = false;
          if (ignore_sources_cmd[source['source']] && ignore_sources_cmd[source['source']]?.includes(cmd['cmd'])) {
            cmd['ignore'] = true;
          }
        }
      }
    }

    // The build always transfers the default path. A build of the history stays as it was recorded:
    // the reset copy only goes to the default path.
    BuildListFile.write_compile_list(default_path, compile_list);
  }


  /** All sources of the current build list */
  public static get_sources_info_from_compile_list(): CompileSource[] {
    return (BuildListFile.get_compile_list(Workspace.get_workspace_uri())?.compiles ?? []).flatMap(level_item => level_item['sources']);
  }


  public static get_sources_2_build_from_compile_list(skip_ignored: boolean=false): string[] {
    return sources_to_build(BuildListFile.get_compile_list(Workspace.get_workspace_uri()), skip_ignored);
  }


  /** Sources of the build list without commands (copybooks without build steps): uploaded with every build */
  public static get_sources_without_commands_from_compile_list(): string[] {
    return sources_without_commands(BuildListFile.get_compile_list(Workspace.get_workspace_uri()), true);
  }


  public static is_compile_list_completed(compile_list: CompileList | undefined): boolean {

    if (!compile_list || !('compiles' in compile_list))
      return false;

    for (const level_item of compile_list['compiles']) {
      for (const source of level_item['sources']) {
        if (source['ignore'])
          continue;
        for (const cmd of source['cmds']) {
          if (cmd['status'] != 'success' && !cmd['ignore'])
            return false;
        }
      }
    }

    return true;
  }
}

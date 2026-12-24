import * as vscode from 'vscode';
import * as path from 'path';
import * as source from '../../shared/Source';
import { AppConfig } from '../config/AppConfig';
import { CurrentSourceHashes } from '../utilities/CurrentSourceHashes';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { show_error } from '../utilities/Notify';
import { OperationLock } from '../utilities/OperationLock';
import { Workspace } from '../utilities/Workspace';
import { compare_hashes, has_extension, md5_file } from './compile_list/modules/source_hashes';


/** The compiled object list (source → hash of its last successful build): decides which sources changed */
export class CompiledObjectList {

  public static get_source_hash_list(workspace: string): source.ISource | undefined {

    const config = AppConfig.get_app_config();
    if (!config.general['compiled-object-list'])
      return undefined

    const file: string = path.join(workspace, config.general['compiled-object-list'])

    return DirTool.get_json(file)

  }


  /** Sources that are new or changed since the last successful build */
  public static async get_changed_sources(): Promise<source.ISourceList> {
    const hashes = await CurrentSourceHashes.retrieve();
    return { ...compare_hashes(hashes, CompiledObjectList.get_source_hash_list(Workspace.get_workspace()) || {}), 'old-sources': [] };
  }


  /**
   * Sets the hash of a source in the compiled object list, or removes it (hash undefined).
   * Returns the previous hash (undefined: none). Throws ConfigFileError if the file isn't valid JSON (nothing written).
   */
  public static set_source_hash(source: string, hash: string | undefined): string | undefined {

    const config = AppConfig.get_app_config();
    if (!config.general['compiled-object-list'])
      throw Error(`Invalid config for config.general['compiled-object-list']: ${config.general['compiled-object-list']}`);

    const file: string = path.join(Workspace.get_workspace(), config.general['compiled-object-list']);
    const parsed: unknown = DirTool.read_json_strict<unknown>(file);
    const source_hash_list: Record<string, unknown> = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};

    const previous = typeof source_hash_list[source] === 'string' ? source_hash_list[source] as string : undefined;
    const unchanged = hash === undefined ? !Object.hasOwn(source_hash_list, source) : previous === hash;
    if (unchanged)
      return previous;
    if (hash === undefined)
      delete source_hash_list[source];
    else
      source_hash_list[source] = hash;

    DirTool.write_json(file, source_hash_list);
    return previous;
  }


  /** Renamed sources (old → new name) keep their hash. Written once, only if one of them is in the list. */
  public static rename_sources_in_object_list(names: ReadonlyMap<string, string>): void {

    const config = AppConfig.get_app_config();
    if (!config.general['compiled-object-list']) {
      return;
    }

    const file: string = path.join(Workspace.get_workspace(), config.general['compiled-object-list']);
    const source_hash_list: source.ISource = DirTool.read_json_strict<source.ISource>(file) || {};
    const renamed = [...names].filter(([old_source]) => old_source in source_hash_list);

    for (const [old_source, new_source] of renamed) {
      source_hash_list[new_source] ??= source_hash_list[old_source];
      delete source_hash_list[old_source];
    }

    if (renamed.length > 0)
      DirTool.update_json(file, source_hash_list);
  }


  public static async reset_compiled_object_list() {
    await OperationLock.run('Reset compiled object list', () => CompiledObjectList.do_reset_compiled_object_list());
  }


  private static async do_reset_compiled_object_list() {

    const config = AppConfig.get_app_config();

    try {
      if (!config.general['compiled-object-list'])
        throw Error(`Invalid config for config.general['compiled-object-list']: ${config.general['compiled-object-list']}`);

      const object_list_file: string = config.general['compiled-object-list'];
      // Without cache: the reset is the way out if a change wasn't detected
      const source_hashes = await CurrentSourceHashes.retrieve(false);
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
        const previous = CompiledObjectList.set_source_hash(source, hash);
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
        const previous = CompiledObjectList.set_source_hash(source, undefined);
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
}

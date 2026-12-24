import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { Constants } from '../../shared/Constants';
import { AppConfig } from '../config/AppConfig';
import { DependencyList } from './Dependency';
import { write_initial_gitignore } from './GitignoreCheck';
import { LocalObi } from './LocalObi';
import { migrate_project, replace_with_shipped } from './ProjectMigration';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { show_error } from '../utilities/Notify';
import { OBITools } from '../utilities/OBITools';
import { is_home_like_remote_base_dir } from '../utilities/RemotePathGuard';
import { Workspace } from '../utilities/Workspace';


/** The files of an OBI project: created from the template, checked and brought to the current schema */
export class ProjectSetup {

  /** Copies the project template (obi-media) into the workspace, without overwriting files. Returns whether it worked. */
  public static async initialize_folder(): Promise<boolean> {

    if (!vscode.workspace.workspaceFolders || !OBITools.ext_context) {
      vscode.window.showErrorMessage(vscode.l10n.t('No workspace is opened!'));
      return false;
    }

    const ws = Workspace.get_workspace();
    const template_ws = path.join(OBITools.ext_context.asAbsolutePath('.'), 'obi-media');

    try {
      const tmpDirs = await fs.promises.readdir(template_ws, { withFileTypes: true });
      // Don't overwrite existing files, and don't throw if a file exists
      await Promise.all(tmpDirs.map(dirent => fs.promises.cp(path.join(template_ws, dirent.name), path.join(ws, dirent.name), { recursive: true, force: false, errorOnExist: false })));
      write_initial_gitignore(ws);
      vscode.window.showInformationMessage(vscode.l10n.t('{0} files copied', tmpDirs.length));
      return true;
    }
    catch (reason: unknown) {
      show_error(vscode.l10n.t('Copying the project template failed'), reason);
      return false;
    }
  }


  /** Self check of the project: missing folders and files are created, wrong folders of the configuration are an error */
  public static self_check() {
    if (!vscode.workspace.workspaceFolders || !OBITools.ext_context) {
      vscode.window.showErrorMessage(vscode.l10n.t('No workspace is opened!'));
      return;
    }

    const ws = Workspace.get_workspace();
    const ext_ws = path.join(OBITools.ext_context.asAbsolutePath('.'), 'obi-media');
    const config: AppConfig = AppConfig.get_app_config();

    if (config.general['local-base-dir'] == '/')
      throw Error("Root for 'local-base-dir' is not allowed!");

    if (config.general['remote-base-dir'] == '/')
      throw Error("Root for 'remote-base-dir' is not allowed!");

    if (config.general['remote-base-dir'] && is_home_like_remote_base_dir(config.general['remote-base-dir']))
      throw Error(`'remote-base-dir' must not be the home directory of the SSH user ('${config.general['remote-base-dir']}'). Use a sub folder, e.g. '~/${path.basename(ws)}'.`);

    if (config.general['local-obi-dir'] == '/')
      throw Error("Root for 'local-obi-dir' is not allowed!");

    if (config.general['remote-obi-dir'] == '/')
      throw Error("Root for 'remote-obi-dir' is not allowed!");


    if (!DirTool.dir_exists(path.join(ws, '.obi', 'log'))) {
      fs.mkdirSync(path.join(ws, '.obi', 'log'), { recursive: true });
    }
    // A new filter folder gets the filter "All sources". An existing (also empty) one is left alone:
    // this runs on every config change and must not bring back a deleted filter.
    if (!DirTool.dir_exists(path.join(ws, Constants.SOURCE_FILTER_FOLDER_NAME))) {
      fs.mkdirSync(path.join(ws, Constants.SOURCE_FILTER_FOLDER_NAME), { recursive: true });
      fs.copyFileSync(path.join(ext_ws, Constants.SOURCE_FILTER_FOLDER_NAME, 'All sources.json'), path.join(ws, Constants.SOURCE_FILTER_FOLDER_NAME, 'All sources.json'));
    }
    if (!DirTool.dir_exists(path.join(ws, '.obi', 'tmp'))) {
      fs.mkdirSync(path.join(ws, '.obi', 'tmp'), { recursive: true });
    }
    // All three files are JSON objects (source → …); the defaults are the ones the readers use
    for (const file of [config.general['source-infos'] || Constants.SOURCE_INFOS, config.general['dependency-list'] || Constants.DEPENDENCY_LIST, config.general['compiled-object-list'] || Constants.COMPILED_OBJECT_LIST]) {
      if (!DirTool.file_exists(path.join(ws, file)))
        DirTool.write_file(path.join(ws, file), '{}');
    }

    if (!DirTool.file_exists(path.join(ws, '.obi', 'etc', 'logger_config.py'))) {
      fs.copyFileSync(path.join(ext_ws, '.obi', 'etc', 'logger_config.py'), path.join(ws, '.obi', 'etc', 'logger_config.py'));
    }

    if (!DirTool.file_exists(path.join(ws, '.obi', 'etc', 'constants.py'))) {
      fs.copyFileSync(path.join(ext_ws, '.obi', 'etc', 'constants.py'), path.join(ws, '.obi', 'etc', 'constants.py'));
    }

    LocalObi.check_local_obi();

    DependencyList.get_dependencies().then(dependency_list => {;
      if (!dependency_list || Object.keys(dependency_list).length === 0) {
        vscode.window.showWarningMessage(vscode.l10n.t('Missing source dependencies'));
      }
    });


  }


  /**
   * Brings the project files to the current schema (once per project, the version is stored in the project).
   * Missing settings are added, nothing is overwritten; differing OBI Python config files are only replaced on request.
   */
  public static migrate_project_files(context: vscode.ExtensionContext): void {

    const ws = Workspace.get_workspace();
    const media_dir = path.join(context.extensionPath, 'obi-media');
    const result = migrate_project(ws, media_dir);

    if (result.from_version == result.to_version)
      return;

    logger.info(`Project migrated from schema ${result.from_version} to ${result.to_version}: ${result.changed_files.join(', ')}`);
    AppConfig.reset();

    if (result.changed_files.length > 0)
      vscode.window.showInformationMessage(vscode.l10n.t('OBI updated project files to schema version {0}: {1}. Please review and commit them.', result.to_version, result.changed_files.join(', ')));

    for (const file of result.differing_files) {
      const replace = vscode.l10n.t('Replace (keep backup)');
      vscode.window.showInformationMessage(
        vscode.l10n.t('{0} differs from the version shipped with this OBI extension. Replace it with the shipped version?', file),
        replace, vscode.l10n.t('Keep')).then(choice => {
          if (choice !== replace)
            return;
          const backup = replace_with_shipped(ws, media_dir, file);
          vscode.window.showInformationMessage(vscode.l10n.t('{0} replaced. Backup: {1}', file, backup));
        });
    }
  }
}

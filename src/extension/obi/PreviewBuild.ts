import * as vscode from 'vscode';
import * as path from 'path';
import { build_context_of, is_unknown_branch_argument } from '../../shared/BranchBuild';
import { is_valid_package_name, suggest_package_name } from '../../shared/BuildPackage';
import { Constants } from '../../shared/Constants';
import { ObiStatus } from '../../shared/ObiStatus';
import * as source from '../../shared/Source';
import { AppConfig } from '../config/AppConfig';
import { BackendUpdate } from './BackendUpdate';
import { BranchBuild, BranchBuildRefusal } from './BranchBuild';
import { BuildListFile } from './BuildListFile';
import { BuildPackageStore } from './BuildPackageStore';
import { RegisteredViews } from './BuildViews';
import { CompiledObjectList } from './CompiledObjectList';
import { DependencyCheck } from './DependencyCheck';
import { LocalObi } from './LocalObi';
import { ProjectSetup } from './ProjectSetup';
import { RefreshCommands } from './RefreshCommands';
import { BuildOutput } from '../utilities/BuildOutput';
import { DirTool } from '../utilities/DirTool';
import { GitInfo } from '../utilities/GitInfo';
import { logger } from '../utilities/Logger';
import { show_error } from '../utilities/Notify';
import { OBITools } from '../utilities/OBITools';
import { OperationLock } from '../utilities/OperationLock';
import { SystemCmdExecution } from '../utilities/SystemCmdExecution';
import { Workspace } from '../utilities/Workspace';
import { ALL_CHANGES, BuildScope } from './compile_list/BuildScope';
import { createBuildList } from './compile_list/createBuildList';


/** Creates the build list (Preview build), with the local OBI or with the TypeScript port. Without lock: see OBICommands */
export class PreviewBuild {

  /** Creates the build list for `scope` and shows it in the build summary. Returns whether it worked. */
  public static async create(scope: BuildScope = ALL_CHANGES): Promise<boolean> {

    let is_success: boolean = false;
    ProjectSetup.self_check();

    const config = AppConfig.get_app_config();

    if (config.attributes_missing()) {
      vscode.window.showErrorMessage(vscode.l10n.t('Missing config settings. Please check your configuration.'));
      vscode.commands.executeCommand('obi.controller.config');
      return false;
    }

    try {
      // Branch build: only with a local OBI of version 6 or newer (spec B3, B4)
      BranchBuild.check_local_backend();
      if (LocalObi.without_local_obi() || !config.general['local-obi-dir'])
        await PreviewBuild.generate_source_change_lists(scope);
      else {
        logger.info(`WS: ${Workspace.get_workspace()}`);
        const args = [...PreviewBuild.local_obi_create_args(config, scope), ...BranchBuild.args()];
        BuildOutput.start(scope.kind === 'sources' && scope.package ? `Build package ${scope.package.name} (local OBI)` : 'Preview build (local OBI)');
        let unknown_package_argument = false;
        let unknown_branch_argument = false;
        try {
          await SystemCmdExecution.run_system_cmd(Workspace.get_workspace(), LocalObi.local_obi_python(), args, 'show_changes', {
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
          const local_obi_dir = LocalObi.get_local_obi_dir();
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
        const status = DirTool.file_exists(status_file) ? DirTool.get_json<ObiStatus>(status_file, false) : undefined;
        if (status && status['status'] === 'error') {
          logger.error(`Local OBI could not create the build list: ${status['message']}`);
          return false;
        }

        // Python OBI doesn't know about git info: add it to the compile-list it just wrote
        PreviewBuild.record_created_list();
      }

      // Fingerprint of the configuration, to see later whether the commands are out of date
      RefreshCommands.stamp_current_list();
      RegisteredViews.current?.show_build_summary();
      is_success = true;
      // Not awaited: the summary is shown meanwhile
      DependencyCheck.after_preview().catch((e: unknown) => logger.warn(`Dependency check after Preview build failed: ${e}`));
    }
    catch (error: unknown) {
      show_error(vscode.l10n.t('Preview build failed'), error);
    }

    return is_success;
  }


  /** Arguments of `create` for the local OBI: `--source` for one source, `--package` for a build package */
  private static local_obi_create_args(config: AppConfig, scope: BuildScope): string[] {
    if (scope.kind === 'changes')
      return LocalObi.local_obi_args(config, 'create');
    if (scope.package) {
      if (!is_valid_package_name(scope.package.name))
        throw new Error(`Invalid build package name '${scope.package.name}'`);
      return LocalObi.local_obi_args(config, 'create', undefined, [`--package=${scope.package.name}`]);
    }
    if (scope.sources.length !== 1)
      throw new Error('The OBI backend creates a build list for one source or a build package only');
    return LocalObi.local_obi_args(config, 'create', scope.sources[0]);
  }


  /**
   * The local OBI has just created the build list: its `git` is the branch and commit of now, kept by later writes
   * (deployment guard D1). With branch build also `dirty`: uncommitted changes in the source folder (D4).
   */
  private static record_created_list(): void {
    const file = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compile-list']);
    const created = BuildListFile.get_compile_list(Workspace.get_workspace_uri());
    if (!created)
      return;
    GitInfo.attach_git_info(created, Workspace.get_workspace());
    if (BranchBuild.is_active() && created['git']) {
      const dirty = BranchBuild.source_dir_dirty();
      if (dirty !== undefined)
        created['git']['dirty'] = dirty;
    }
    BuildListFile.write_compile_list(file, created);

    // Branch build on, but a main build: e.g. no git repository or a detached HEAD (spec C3)
    const context = build_context_of(created);
    if (context?.warning)
      vscode.window.showWarningMessage(vscode.l10n.t('Branch build: {0}', context.warning));
    if (context?.mode === 'branch' && !created['package'])
      PreviewBuild.offer_branch_package(context.branch ?? undefined);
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


  /** Creates the build list for `scope` and the lists of changed and dependent sources; returns all sources to build */
  public static async generate_source_change_lists(scope: BuildScope = ALL_CHANGES): Promise<string[]> {
    const ws = Workspace.get_workspace();

    DirTool.clean_dir(path.join(ws, '.obi', 'tmp'));
    DirTool.clean_dir(path.join(ws, '.obi', 'build-output'));

    logger.info(scope.kind === 'changes' ? 'Get changed sources' : `Build list for ${scope.package ? `build package ${scope.package.name}` : scope.sources.join(', ')}`);
    const changed = scope.kind === 'changes' ? await CompiledObjectList.get_changed_sources() : undefined;

    // Dependents come from the build order (computed once)
    const build = await createBuildList(scope, changed);
    const changed_sources: source.ISourceList = { ...build.changed, 'old-sources': [] };
    const dependend_sources: string[] = build.dependents;

    logger.info('Clean dir');
    DirTool.clean_dir(path.join(Workspace.get_workspace(), '.obi', 'tmp'));
    DirTool.write_file(path.join(Workspace.get_workspace(), Constants.CHANGED_OBJECT_LIST), JSON.stringify(changed_sources, undefined, 2));
    DirTool.write_file(path.join(Workspace.get_workspace(), Constants.DEPENDEND_OBJECT_LIST), JSON.stringify(dependend_sources, undefined, 2));

    return [...changed_sources['changed-sources'], ...changed_sources['new-objects'], ...dependend_sources];
  }
}

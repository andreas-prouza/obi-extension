import { Constants } from "./shared/Constants";
import { FileCallback } from "./extension/utilities/HealthyWatchdog";
import { DependencyList } from "./extension/obi/Dependency";
import { DependencyGraphView } from "./webview/dependency_graph/DependencyGraphView";
import { LocalSourceList } from "./extension/utilities/LocalSourceList";
import { Workspace } from "./extension/utilities/Workspace";
import { BuildHistoryProvider } from "./webview/build_history/BuildHistoryProvider";
import { BuildIndex } from "./webview/build_history/BuildIndex";
import { AppConfig } from "./extension/config/AppConfig";
import { SourceListProvider } from "./webview/source_list/SourceListProvider";
import { DeploymentsView } from "./webview/deployment/DeploymentsView";
import { BuildPackagesProvider } from "./webview/build_packages/BuildPackagesProvider";
import { PACKAGE_LAST_BUILDS_FILE } from "./extension/obi/PackageLastBuilds";
import { RefreshCommands } from "./extension/obi/RefreshCommands";
import { BuildSummary } from "./webview/show_changes/BuildSummary";
import { DependencyCheck } from "./extension/obi/DependencyCheck";
import { DependencyDetection } from "./extension/obi/DependencyDetection";
import { BuildDecorations } from "./webview/decorations/BuildDecorations";
import { SourceCodeLens } from "./webview/codelens/SourceCodeLens";


/**
 * A file the build commands are generated from changed: banner in the build summary, offer to update the build list
 * (docs/features/done/build-list-refresh-commands.md). The dependency check depends on supported-object-types and dependency-list.
 */
async function build_config_changed(): Promise<void> {
  DependencyCheck.schedule();
  DependencyDetection.refresh_open();   // INCDIR
  BuildDecorations.refresh();   // supported-object-types, compiled-object-list
  SourceCodeLens.refresh();
  await BuildSummary.update();
  RefreshCommands.offer_after_save();
}


/** What happens when files of the project change (see HealthyWatchdog) */
export const FILE_CALLBACKS: FileCallback[] = [
  // The config caches check the files themselves; the reset is a second safeguard (e.g. for coarse file times).
  // The build commands are generated from these files (and the profile): build_config_changed
  { pattern: Constants.OBI_APP_CONFIG_FILE, delay: 200, action: () => { AppConfig.reset(); return build_config_changed(); } },
  { pattern: Constants.OBI_SOURCE_CONFIG_FILE, delay: 200, action: () => { AppConfig.reset(); return build_config_changed(); } },
  { pattern: `${Constants.OBI_APP_CONFIG_DIR}/${Constants.OBI_APP_CONFIG_USER_PREFIX}*.toml`, delay: 200, action: () => { AppConfig.reset(); return build_config_changed(); } },
  { pattern: `${Constants.OBI_CONFIGS_DIR}/*extended-source-processing-config*.toml`, delay: 200, action: () => build_config_changed() },
  { pattern: Constants.OBI_WORKSPACE_SETTINGS_FILE, delay: 200, action: () => { Workspace.apply_profile_from_settings(); return build_config_changed(); } },
  { pattern: Constants.SOURCE_INFOS, delay: 200, action: async () => {
    await LocalSourceList.load_source_infos();
    SourceListProvider.get_instance().refresh();
    await build_config_changed();
  } },
  { pattern: Constants.DEPENDENCY_LIST, delay: 200, action: async () => {
    await DependencyList.load_dependencies();
    DependencyCheck.schedule();
    DependencyDetection.refresh_open();
    SourceCodeLens.refresh();
    DependencyGraphView.refresh();
  } },
  // Hashes of the last successful builds: decorations in the Explorer (docs/features/done/explorer-build-decorations.md)
  { pattern: Constants.COMPILED_OBJECT_LIST, delay: 200, action: () => BuildDecorations.refresh() },
  // Rejected proposals of the dependency detection
  { pattern: Constants.DEPENDENCY_DETECT_FILE, delay: 200, action: () => DependencyDetection.refresh_open() },
  // The folders themselves too (deleted)
  { pattern: `${Constants.SOURCE_FILTER_FOLDER_NAME}{,/**}`, delay: 200, action: () => SourceListProvider.get_instance().refresh() },
  // Also changed by git (checkout, pull, merge)
  { pattern: `${Constants.BUILD_PACKAGE_DIR}{,/**}`, delay: 200, action: () => BuildPackagesProvider.get_instance()?.refresh() },
  // Last build of each package (written after a build)
  { pattern: PACKAGE_LAST_BUILDS_FILE, delay: 200, action: () => BuildPackagesProvider.get_instance()?.refresh() },
  { pattern: `${Constants.BUILD_HISTORY_DIR}{,/*,/*/compile-list.json}`, delay: 500, action: () => {
    BuildHistoryProvider.get_instance().refresh();
    BuildIndex.changed();   // Timeline
  } },
  // URL, project and run-stages of i-Releaser: the deployments view
  { pattern: Constants.DEPLOYMENT_CONFIG_FILE, delay: 200, action: () => DeploymentsView.get_instance()?.config_changed() },
];

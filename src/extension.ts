import * as path from 'path';
import * as fs from 'fs';
import * as vscode from 'vscode';
import { BuildSummary } from './webview/show_changes/BuildSummary';
import { OBIController } from './webview/controller/OBIController';
import { SourceListItem, SourceListProvider } from './webview/source_list/SourceListProvider';
import { CompiledObjectList } from './extension/obi/CompiledObjectList';
import { LocalObi } from './extension/obi/LocalObi';
import { ProjectSetup } from './extension/obi/ProjectSetup';
import { RegisteredViews } from './extension/obi/BuildViews';
import { RemoteProject } from './extension/obi/RemoteProject';
import { OBICommands } from './extension/obi/OBICommands';
import { OBITools } from './extension/utilities/OBITools';
import { OBIConfiguration } from './webview/controller/OBIConfiguration';
import { SSH_Tasks } from './extension/utilities/SSH_Tasks';
import { AppConfig } from './extension/config/AppConfig';
import { CONFIG_INVALID_VIEW, WELCOME_VIEW, register_welcome_view } from './webview/controller/WelcomeViews';
import { logger } from './extension/utilities/Logger';
import { SourceInfos } from './webview/source_list/SourceInfos';
import { Workspace } from './extension/utilities/Workspace';
import { OBISourceConfiguration } from './webview/controller/OBISourceConfiguration';
import { DirTool } from './extension/utilities/DirTool';
import { DeploymentConfig } from './webview/deployment/DeploymentConfig';
import { DeploymentWatcher } from './webview/deployment/DeploymentWatcher';
import { DeploymentsView } from './webview/deployment/DeploymentsView';
import { OBISourceDependency } from './webview/controller/OBISourceDependency';
import { LocalSourceList } from './extension/utilities/LocalSourceList';
import { BuildHistoryProvider } from './webview/build_history/BuildHistoryProvider';
import { BuildTimeline } from './webview/timeline/BuildTimeline';
import { sourceQuickSearch } from './source-quick-search';
import { CompileDiagnostics } from './extension/source/CompileDiagnostics';
import { choose_diagnostics } from './extension/source/DiagnosticsFilter';
import { StatusBar } from './extension/StatusBar';
import { offer_gitignore_entries } from './extension/obi/GitignoreCheck';
import { HealthyWatchdog } from './extension/utilities/HealthyWatchdog';
import { Constants } from './shared/Constants';
import { SystemCmdExecution } from './extension/utilities/SystemCmdExecution';
import { register_command } from './extension/utilities/Registration';
import { HostKeyStore } from './extension/utilities/HostKeyStore';
import { BuildOutput } from './extension/utilities/BuildOutput';
import { add_log_files, register_output_channel, set_secret_values } from './extension/utilities/Logger';
import { secret_values } from './shared/Redact';
import { renamed_sources } from './shared/SourceRename';
import { show_error } from './extension/utilities/Notify';
import { show_connection_test } from './extension/utilities/ConnectionTest';
import { restore_project_folder, switch_project_folder } from './extension/utilities/ProjectFolderSwitch';
import { manage_branch_libraries } from './extension/obi/BranchLibraries';
import { remove_secrets_from_history } from './extension/obi/HistorySecrets';
import { ProjectState } from './extension/ProjectState';
import { BackendUpdate } from './extension/obi/BackendUpdate';
import { FILE_CALLBACKS } from './file_callbacks';
import { RefreshCommands } from './extension/obi/RefreshCommands';
import { DependencyCheck } from './extension/obi/DependencyCheck';
import { DependencyDetection, DetectedChanges } from './extension/obi/DependencyDetection';
import { BuildDecorations } from './webview/decorations/BuildDecorations';
import { SourceCodeLens } from './webview/codelens/SourceCodeLens';
import { DependencyGraphView } from './webview/dependency_graph/DependencyGraphView';
import { BuildStatisticsView } from './webview/build_history/BuildStatisticsView';
import { LanguageModelTools } from './webview/ai/LanguageModelTools';
import { PrPreviewWorkflowFile } from './extension/obi/PrPreviewWorkflowFile';
import { BuildPackagesProvider } from './webview/build_packages/BuildPackagesProvider';
import { BuildPackageCommands } from './webview/build_packages/BuildPackageCommands';



/** globalState: the config tab state of older versions was removed from the keychain */
const LEGACY_UI_SECRETS_REMOVED = 'obi.legacy-ui-secrets-removed';

export function activate(context: vscode.ExtensionContext) {

	// With several OBI projects in the workspace: the one chosen before (before anything asks for the folder)
	restore_project_folder(context);
	register_output_channel(context);

	logger.info('Congratulations, your extension "obi" is now active!');

	logger.info('Start app');

	logger.info(`vscode.env.remoteName: ${vscode.env.remoteName}`);
	logger.info(`vscode.env.uriScheme: ${vscode.env.uriScheme}`);
	logger.info(`vscode.env.appHost: ${vscode.env.appHost}`);

	SSH_Tasks.context = context;
	OBITools.ext_context = context;

	// Older versions kept the selected config tab in the OS keychain; it's in workspaceState now. Removed once.
	if (!context.globalState.get<boolean>(LEGACY_UI_SECRETS_REMOVED)) {
		Promise.all(['obi|config|panel', 'obi|config|panel_tab'].map(key => context.secrets.delete(key)))
			.then(() => context.globalState.update(LEGACY_UI_SECRETS_REMOVED, true))
			.catch((e: unknown) => logger.warn(`Removing old UI state from the keychain failed: ${e}`));
	}



	// Host keys are stored globally, so this works in every window
	register_command(context, 'obi.ssh.forget-host-key', () => HostKeyStore.forget(context.globalState));
	BuildOutput.register(context);
	// Also without a project: this creates it
	// The OBI views and commands appear without reloading the window
	register_command(context, 'obi.initialize-folder', async () => {
		if (await ProjectSetup.initialize_folder())
			await ProjectState.update();
	});

	// Without a project: VS Code's welcome content (open a folder, initialize)
	register_welcome_view(context, WELCOME_VIEW);

	// Sets obi.contains_obi_project / obi.valid-config, and registers and starts the rest when a project is found
	// and its configuration is valid; config changes and Initialize update it without reloading the window
	ProjectState.init(context, { on_project_found: register_project_features, on_valid: start_project_services });

	// The build commands show their results in the views: src/extension imports nothing from src/webview
	RegisteredViews.register({
		run_finished: process => OBIController.run_finished(process),
		last_build_changed: () => OBIController.update_build_summary_timestamp(),
		show_build_summary: () => BuildSummary.render(context.extensionUri, Workspace.get_workspace_uri()),
		update_build_summary: () => BuildSummary.update(),
		show_current_results: () => BuildSummary.show_current_results(),
		shown_compile_list: () => BuildSummary.get_current_compile_list_name(),
		apply_history_retention: keep => BuildHistoryProvider.apply_retention(keep),
		reveal_history_build: history_dir_name => BuildHistoryProvider.reveal_build(history_dir_name),
	});
	RefreshCommands.init(context);
	ProjectState.update().catch((e: unknown) => show_error(vscode.l10n.t('OBI could not be started'), e));
}



/** Commands, views and listeners of an OBI project; once per window, as soon as a project is found */
function register_project_features(context: vscode.ExtensionContext): void {

	const rootPath = Workspace.get_workspace();
	const ws_uri = Workspace.get_workspace_uri();

	add_log_files(rootPath);
	offer_gitignore_entries(context, rootPath).catch(e => logger.warn(`.gitignore check failed: ${e}`));
	// Older versions stored the build config with secret* variables in the history (bugs.md #1)
	if (!context.workspaceState.get<boolean>('obi.history.secrets_removed')) {
		const cleaned = remove_secrets_from_history(path.join(rootPath, Constants.BUILD_HISTORY_DIR));
		logger.info(`Secret variables removed from ${cleaned} build history entries`);
		context.workspaceState.update('obi.history.secrets_removed', true);
	}
	set_secret_values(() => secret_values(AppConfig.get_app_config().global?.variables));

	// Configuration incomplete: welcome content with a link to the configuration
	register_welcome_view(context, CONFIG_INVALID_VIEW);

	register_command(context, 'obi.controller.config', () => {
		OBIConfiguration.render(context, context.extensionUri)
	})
	// Also with an incomplete configuration: it says what is missing on the IBM i
	register_command(context, 'obi.test-connection', () => show_connection_test());
	register_command(context, 'obi.switch-project-folder', () => switch_project_folder(context));
	register_command(context, 'obi.branch-libraries', () => manage_branch_libraries(DeploymentConfig.get_deployment_config()['i-releaser']['main-branch'] ?? ''));
	context.subscriptions.push(Workspace.on_did_change_profile(() => OBIConfiguration.update()));

	try {
		ProjectSetup.migrate_project_files(context);
	}
	catch (e: unknown) {
		show_error(vscode.l10n.t('OBI could not update the project files'), e);
	}

	register_command(context, 'obi.source-quick-search', () => {
		sourceQuickSearch();
	});

	register_command(context, 'obi.open.file', async () => {
		const source_list = await LocalSourceList.get_source_list();
		if (source_list) {
			const source = await vscode.window.showQuickPick(source_list);
			if (source) {
				// The list contains OBI source names (relative to the source folder)
				vscode.commands.executeCommand('vscode.open', DirTool.get_file_URI(path.join(DirTool.get_local_source_dir_relative(), source)));
			}
		}
	});

	// Create new source list provider
	const source_list_provider = new SourceListProvider(rootPath);
	source_list_provider.register(context);

	// Build packages: named source lists, committed with the project
	const build_packages_provider = new BuildPackagesProvider(rootPath);
	build_packages_provider.register(context);
	BuildPackageCommands.register(context, build_packages_provider);

	//--------------------------------------------------------
	// i-Releaser
	//--------------------------------------------------------
	// URL and token of i-Releaser, for "Start i-Releaser workflow" in the build summary
	register_command(context, 'obi.deployment.maintain', () => DeploymentConfig.render(context));
	register_command(context, 'obi.deployment.open-web-app', () => DeploymentConfig.open_web_app());
	// Status of the deployments shown in the build summary or started in this window
	DeploymentWatcher.register(context, {
		get_auth_token: url => DeploymentConfig.get_auth_token(url),
		is_token_key: key => DeploymentConfig.is_token_key(key)
	});
	// Deployments of the project with their stages and steps; run a stage, cancel, show logs
	// The build summary runs stages and shows logs through the i-Releaser view
	BuildSummary.set_stage_actions(DeploymentsView.register(context));


	//--------------------------------------------------------
	// Controller OBI
	//--------------------------------------------------------
	register_command(context, 'obi.copy-profile-config', () => {
		OBIController.copy_current_profile()
	});



	register_command(context, 'obi.reset-compiled-object-list', () => {
		// Only available with workspaces
		CompiledObjectList.reset_compiled_object_list();
	});

	register_command(context, 'obi.get-remote-build-results', () => {
		// Only available with workspaces
		OBICommands.get_remote_build_results();
	});

	register_command(context, 'obi.controller.dependency-list', () => {
		vscode.commands.executeCommand('vscode.open', vscode.Uri.joinPath(ws_uri, Constants.DEPENDENCY_LIST));
	});

	register_command(context, 'obi.dependency.check', () => {
		// Wrong entries of dependency.json in the Problems view (docs/features/done/dependency-check.md)
		DependencyCheck.check_command().catch((e: unknown) => show_error(vscode.l10n.t('Checking the dependencies failed'), e));
	});

	register_command(context, 'obi.dependency.detect', (item?: SourceListItem | vscode.Uri, items?: vscode.Uri[]) => {
		// Copybooks the sources include that dependency.json lacks (docs/features/done/dependency-detection.md)
		let scopes: string[] | undefined;
		if (item instanceof SourceListItem)
			scopes = [[item.src_lib, item.src_file, item.src_member].filter(part => part).join('/')];
		else if (item instanceof vscode.Uri) {
			// Explorer: one or several files and folders; the source folder itself means all sources
			const source_dir = path.resolve(DirTool.get_local_source_dir());
			scopes = (items && items.length > 0 ? items : [item]).flatMap(uri => {
				if (path.resolve(uri.fsPath) === source_dir)
					return [''];
				const source = DirTool.to_obi_source(uri.fsPath);
				return source ? [source] : [];
			});
			if (scopes.length === 0) {
				vscode.window.showErrorMessage(DirTool.not_in_source_dir_message(item.fsPath));
				return;
			}
		}
		DependencyDetection.detect_command(scopes).catch((e: unknown) => show_error(vscode.l10n.t('Detecting dependencies failed'), e));
	});

	register_command(context, 'obi.dependency.show-graph', (item?: SourceListItem | vscode.Uri) => {
		// Dependencies and dependents of one source as a graph (docs/features/done/dependency-graph-view.md)
		if (item instanceof SourceListItem) {
			if (item.src_lib && item.src_file && item.src_member)
				DependencyGraphView.show(context.extensionUri, `${item.src_lib}/${item.src_file}/${item.src_member}`);
			return;
		}
		const uri = item instanceof vscode.Uri ? item : vscode.window.activeTextEditor?.document.uri;
		if (!uri) {
			vscode.window.showInformationMessage(vscode.l10n.t('Open a source to show its dependency graph.'));
			return;
		}
		const source = DirTool.to_obi_source(uri.fsPath);
		if (!source) {
			vscode.window.showErrorMessage(DirTool.not_in_source_dir_message(uri.fsPath));
			return;
		}
		DependencyGraphView.show(context.extensionUri, source);
	});

	register_command(context, 'obi.dependency.apply-detected', (changes: DetectedChanges) => {
		// Quick fixes of the dependency detection in the editor
		return DependencyDetection.apply(changes);
	});

	register_command(context, 'obi.show_changes', () => {
		// Only available with workspaces
		OBICommands.show_changes();
	});

	register_command(context, 'obi.show_single_changes', () => {
		// Only available with workspaces
		OBICommands.show_single_changes();
	});

	register_command(context, 'obi.run_build', () => {
		// Only available with workspaces
		OBICommands.run_build();
	});

	register_command(context, 'obi.rerun_build', () => {
		// The build list the build summary shows, every command again (docs/features/done/build-from-start.md)
		OBICommands.run_build_from_start();
	});

	register_command(context, 'obi.refresh_build_commands', () => {
		// The current build list gets the commands of the current configuration (docs/features/done/build-list-refresh-commands.md)
		RefreshCommands.refresh_command();
	});

	register_command(context, 'obi.run_single_build', () => {
		// Only available with workspaces
		OBICommands.run_single_build();
	});

	register_command(context, 'obi.add-source-to-build-summary', () => {
		// Only available with workspaces
		BuildSummary.add_sources(context.extensionUri, ws_uri);
	});

	register_command(context, 'obi.build-history.statistics', () => {
		// Builds over time, most failed and slowest sources, build phases (docs/features/done/build-statistics.md)
		BuildStatisticsView.show(context.extensionUri).catch((e: unknown) => show_error(vscode.l10n.t('Build statistics could not be shown'), e));
	});

	register_command(context, 'obi.add-pr-build-preview', () => {
		// GitHub Actions workflow that comments the build preview on pull requests (docs/features/done/pr-build-preview.md)
		PrPreviewWorkflowFile.add().catch((e: unknown) => show_error(vscode.l10n.t('The pull request build preview could not be added'), e));
	});

	register_command(context, 'obi.open_build_summary', (summary_file_path?: string) => {
		// Only available with workspaces
		if (summary_file_path) {
			if (path.isAbsolute(summary_file_path))
				summary_file_path = DirTool.to_workspace_relative(summary_file_path) ?? summary_file_path;
			if (DirTool.file_exists(path.join(Workspace.get_workspace(), summary_file_path))) {
				summary_file_path = path.dirname(summary_file_path);
			}
		}
		BuildSummary.render(context.extensionUri, ws_uri, summary_file_path);
	});

	register_command(context, 'obi.transfer-all', () => {
		// Only available with workspaces
		RemoteProject.transfer_project_folder(false);
	});

	const obi_controller_provider = new OBIController(context.extensionUri);
	context.subscriptions.push(
		// Keep the page (e.g. the busy indicator) while the view is hidden
		vscode.window.registerWebviewViewProvider(OBIController.viewType, obi_controller_provider, {
			webviewOptions: { retainContextWhenHidden: true }
		}),
		obi_controller_provider.register_editor_listener()
	);

	// Register Build History Tree View
	const buildHistoryProvider = new BuildHistoryProvider(rootPath);
	buildHistoryProvider.register(context);
	BuildHistoryProvider.init_retention(context.workspaceState);
	// Builds in the Timeline view (VS Code 1.145 or newer)
	BuildTimeline.register(context);

	register_command(context, 'obi.source-filter.maintain-source-infos', () => {
		// Only available with workspaces
		SourceInfos.render(context, true);
	});

	register_command(context, 'obi.source-filter.view-source-infos', () => {
		// Only available with workspaces
		SourceInfos.render(context, false);
	});


	register_command(context, 'obi.source.edit-compile-config', async (item: SourceListItem | vscode.Uri) => {

		if (item instanceof SourceListItem)
			OBISourceConfiguration.render(context, context.extensionUri, `${item.src_lib}/${item.src_file}/${item.src_member}`);

		if (item instanceof vscode.Uri) {

			const source_path = DirTool.to_obi_source(item.fsPath);
			if (!source_path) {
				vscode.window.showErrorMessage(DirTool.not_in_source_dir_message(item.fsPath));
				return;
			}
			if (!DirTool.file_exists(item.fsPath)) {
				vscode.window.showErrorMessage(vscode.l10n.t('Source {0} not found in the OBI project', source_path));
				return;
			}

			OBISourceConfiguration.render(context, context.extensionUri, source_path);
		}

	});


	register_command(context, 'obi.source.maintain-source-dependency', async (item: SourceListItem | vscode.Uri) => {

		if (item instanceof SourceListItem)
			OBISourceDependency.render(context, context.extensionUri, `${item.src_lib}/${item.src_file}/${item.src_member}`);

		if (item instanceof vscode.Uri) {

			const source_path = DirTool.to_obi_source(item.fsPath);
			if (!source_path) {
				vscode.window.showErrorMessage(DirTool.not_in_source_dir_message(item.fsPath));
				return;
			}
			if (!DirTool.file_exists(item.fsPath)) {
				vscode.window.showErrorMessage(vscode.l10n.t('Source {0} not found in the OBI project', source_path));
				return;
			}

			OBISourceDependency.render(context, context.extensionUri, source_path);
		}

	});

	// Hash of a source in the compiled object list: from the source list, the explorer, an editor tab or the active editor
	const source_of = (item: SourceListItem | vscode.Uri | undefined): string | undefined => {
		if (item instanceof SourceListItem)
			return item.src_lib && item.src_file && item.src_member ? `${item.src_lib}/${item.src_file}/${item.src_member}` : undefined;
		if (item instanceof vscode.Uri) {
			const source_path = DirTool.to_obi_source(item.fsPath);
			if (!source_path)
				vscode.window.showErrorMessage(DirTool.not_in_source_dir_message(item.fsPath));
			return source_path;
		}
		return OBICommands.get_current_active_source();
	};

	register_command(context, 'obi.source.store-hash', async (item?: SourceListItem | vscode.Uri) => {
		const source = source_of(item);
		if (source)
			await CompiledObjectList.store_source_hash(source);
	});

	register_command(context, 'obi.source.remove-hash', async (item?: SourceListItem | vscode.Uri) => {
		const source = source_of(item);
		if (source)
			await CompiledObjectList.remove_source_hash(source);
	});

	register_command(context, 'obi.clearDiagnostics', () => {
		CompileDiagnostics.clear();
		vscode.window.setStatusBarMessage(vscode.l10n.t('Diagnostics cleared'), 3000);
	});

	register_command(context, 'obi.filterDiagnostics', () => choose_diagnostics());


	// Watch for file renames in the workspace
	const renameListener = vscode.workspace.onDidRenameFiles(async event => {
		const app_config = AppConfig.get_app_config();
		const renamed: [string, string][] = [];

		for (const renamedFile of event.files) {
			const old_source = DirTool.to_obi_source(renamedFile.oldUri.fsPath);
			const new_source = DirTool.to_obi_source(renamedFile.newUri.fsPath);

			if (!old_source || !new_source) {
				continue;
			}

			// A renamed library or source file folder renames every source in it
			const new_path = renamedFile.newUri.fsPath;
			const files_in_folder = fs.statSync(new_path, { throwIfNoEntry: false })?.isDirectory()
				? (fs.readdirSync(new_path, { recursive: true }) as string[]).filter(file => fs.statSync(path.join(new_path, file)).isFile())
				: undefined;

			for (const pair of renamed_sources(old_source, new_source, files_in_folder, app_config.general['supported-object-types'] ?? []))
				renamed.push(pair);
		}

		// All at once: each project file is written once, also for a folder with thousands of sources
		try {
			await SourceListProvider.sync_renamed_sources(renamed);
		}
		catch (e) {
			DirTool.show_save_error(e);
		}

		SourceListProvider.get_instance().refresh();
		BuildPackagesProvider.get_instance()?.refresh();
	});

    context.subscriptions.push(renameListener);
}



/** Watchers, compile messages, status bar, source list and history clean-up; once the configuration is valid */
function start_project_services(context: vscode.ExtensionContext): void {
	HealthyWatchdog.set_healthy_watchdog(context, FILE_CALLBACKS);
	CompileDiagnostics.init(context);
	DependencyCheck.init(context);
	DependencyDetection.init(context);
	BuildDecorations.init(context);
	SourceCodeLens.init(context);
	LanguageModelTools.init(context);
	StatusBar.init(context, () => OBICommands.cancel_running());
	BuildHistoryProvider.apply_retention().catch((e: unknown) => logger.warn(`Build history retention failed: ${e}`));
	LocalSourceList.load_source_list();
	// Setting obi.backend.autoUpdateLocal: git pull of the local OBI backend, once per session
	BackendUpdate.update_local_on_start(LocalObi.get_local_obi_dir()).catch((e: unknown) => logger.warn(`Updating the local OBI backend failed: ${e}`));
}



export function deactivate(): void {
	// Local OBI processes run in their own process group and would outlive a window reload
	SystemCmdExecution.abort_all();
	SSH_Tasks.disconnect();
}


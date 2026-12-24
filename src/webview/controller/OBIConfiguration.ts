import * as vscode from 'vscode';
import * as path from 'path';
import { Disposable, Webview, WebviewPanel, window, Uri, ViewColumn } from "vscode";
import { getUri } from "../../extension/utilities/getUri";
import { DirTool } from '../../extension/utilities/DirTool';
import { Constants } from '../../shared/Constants';
import { OBITools } from '../../extension/utilities/OBITools';
import { AppConfig, ConfigCompileSettings, SourceConfigList } from '../../extension/config/AppConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import { OBISourceConfiguration } from './OBISourceConfiguration';
import { LocalSourceList } from '../../extension/utilities/LocalSourceList';
import { ExtendedSourceProcessing, ExtendedSourceProcessingList, Step } from '../../extension/config/EspConfig';
import { CONFIGURATION_REQUESTS, ConfigurationRequest } from '../../shared/messages/ConfigurationMessages';
import { is_plain_object, parse_message } from '../../shared/messages/MessageGuard';
import { logger } from '../../extension/utilities/Logger';
import { ProjectState } from '../../extension/ProjectState';
import { show_error } from '../../extension/utilities/Notify';
import { render_template } from '../Templates';
import { delete_paths, set_paths } from '../../shared/DictTools';
import { ssh_secret_key } from '../../shared/Profile';
import { CheckResult, test_connection } from '../../extension/utilities/ConnectionTest';
import { UserCancelledError } from '../../shared/Errors';
import { with_obi_icon } from '../PanelIcon';


/** Tables of app-config.toml whose values the user config can override */
const APP_CONFIG_TABLES = ['connection', 'general', 'global'];




export class OBIConfiguration {

  public static currentPanel: OBIConfiguration | undefined;
  private readonly _panel: WebviewPanel;
  /** Result of the last save, until the page is rendered again: "Saved" in its header bar (tools/save_state.html) */
  private _save_state: 'saved' | 'failed' | undefined;
  private _disposables: Disposable[] = [];
  private static _context: vscode.ExtensionContext;
  private static _extensionUri: Uri;



  /**
   * The ComponentGalleryPanel class private constructor (called only from the render method).
   *
   * @param panel A reference to the webview panel
   * @param extensionUri The URI of the directory containing the extension
   */
  private constructor(panel: WebviewPanel, extensionUri: Uri) {
    this._panel = panel;

    // Set an event listener to listen for when the panel is disposed (i.e. when the user closes
    // the panel or when the panel is closed programmatically)
    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

  }


  /**
   * Renders the current webview panel if it exists otherwise a new webview panel
   * will be created and displayed.
   *
   * @param extensionUri The URI of the directory containing the extension.
   */
  public static async render(context: vscode.ExtensionContext, extensionUri: Uri) {

    OBIConfiguration._context = context;
    OBIConfiguration._extensionUri = extensionUri;

    if (OBIConfiguration.currentPanel) {
      // If the webview panel already exists reveal it
      OBIConfiguration.currentPanel._panel.reveal();
      return;
    }

    // If a webview panel does not already exist create and show a new one
    const panel = this.createNewPanel(extensionUri);

    panel.webview.html = await OBIConfiguration.generate_html(context, extensionUri, panel.webview);
    
    panel.webview.onDidReceiveMessage(this.onReceiveMessage);

    OBIConfiguration.currentPanel = new OBIConfiguration(panel, extensionUri);
  
  }





  private static async generate_html(context: vscode.ExtensionContext, extensionUri: Uri, webview: Webview, saved: boolean = false): Promise<string> {
    const workspaceUri = Workspace.get_workspace_uri();
    const project_config = AppConfig.get_app_config(AppConfig.get_project_app_config(workspaceUri));
    const user_config = AppConfig.get_user_app_config(workspaceUri);

    const config = AppConfig.get_app_config();
    const host = config.connection['remote-host'];
    const user = config.connection['ssh-user'];
    const current_profile = Workspace.get_current_profile() || 'default';

    const error_text = OBITools.check_local_obi();

    const pwd = await context.secrets.get(`obi|${current_profile}|${host}|${user}`);

    const local_source_list: string[] = await LocalSourceList.get_source_list();
    const esp_config_project = new ExtendedSourceProcessingList();
    const esp_config_user = new ExtendedSourceProcessingList(true);
    
    const { panel, panel_tab } = OBIConfiguration.get_ui_state(context);

    const html = render_template('controller/configuration.html', 
      {
        global_stuff: OBITools.get_global_stuff(webview, extensionUri),
        saved: saved,
        config_css: getUri(webview, extensionUri, ["asserts/css", "config.css"]),
        main_java_script: getUri(webview, extensionUri, ["out", "webview", "config.js"]),
        icons: {debug_start: '$(preview)'},
        user_config: user_config,
        // Values set in the user config: these fields override the project config (config_field.html)
        user_overrides: set_paths(user_config),
        project_config: project_config,
        // [branch-build] of app-config.toml, as the fields of the project tab show it (spec U1)
        branch_build: OBIConfiguration.branch_build_fields(AppConfig.get_project_app_config(workspaceUri) as unknown as Record<string, unknown> | undefined),
        // Never pass the secret itself into the page: only whether one is stored
        ssh_password_stored: pwd !== undefined && pwd.length > 0,
        project_config_file: DirTool.get_encoded_file_URI(Constants.OBI_APP_CONFIG_FILE),
        user_config_file: DirTool.get_encoded_file_URI(AppConfig.get_current_profile_app_config_file()),
        source_config_file: DirTool.get_encoded_file_URI(Constants.OBI_SOURCE_CONFIG_FILE),
        panel: panel,
        panel_tab: panel_tab,
        config_source_list: AppConfig.get_source_configs(),
        error_text: error_text,
        source_list: local_source_list,
        extended_source_processing_list_project: esp_config_project.extended_source_processing || [],
        extended_source_processing_list_user: esp_config_user.extended_source_processing || []
        //filex: encodeURIComponent(JSON.stringify(fileUri)),
        //object_list: this.get_object_list(workspaceUri),
        //compile_list: this.get_compile_list(workspaceUri)
      }
    );

    return html;
  }




  public static async update(): Promise<void> {

    const panel = OBIConfiguration.currentPanel;
    
    if (!panel)
      return;

    const saved = panel._save_state === 'saved';
    panel._save_state = undefined;
    panel._panel.webview.html = await OBIConfiguration.generate_html(OBIConfiguration._context, OBIConfiguration._extensionUri, panel._panel.webview, saved);
    
  }



  private static onReceiveMessage(raw: unknown): void {
    const message = parse_message('Configuration', raw, CONFIGURATION_REQUESTS, text => logger.warn(text));
    if (!message)
      return;
    try {
      OBIConfiguration.handle_message(message);
    }
    catch (e) {
      // The page sends "reload" after a change, except after these: a failure must not affect the next save
      if (OBIConfiguration.currentPanel && message.command !== 'add_source_config' && message.command !== 'delete_source_config')
        OBIConfiguration.currentPanel._save_state = 'failed';
      DirTool.show_save_error(e);
    }
  }



  /** Config of the page section the message comes from */
  private static config_of(target: 'user' | 'project', workspaceUri: Uri): AppConfig {
    return target == 'user' ? AppConfig.get_user_app_config(workspaceUri) : AppConfig.get_project_app_config(workspaceUri);
  }



  private static handle_message(message: ConfigurationRequest): void {

    const workspaceUri =
    Workspace.find_workspace_uri();

    if (!workspaceUri)
      return;

    OBIConfiguration.save_ui_state(OBIConfiguration._context, message.panel, message.panel_tab);

    switch (message.command) {

      case "save_config":
        OBIConfiguration.save_config(message.target == 'user', workspaceUri, message.data, message.unset);
        break;

      case "save_ssh_password":
        // An empty field means "unchanged"; removing is an explicit action (delete_ssh_password)
        if (message.password.length == 0)
          break;
        OBIConfiguration._context.secrets.store(OBIConfiguration.get_password_key(), message.password);
        break;

      case "test_connection":
        OBIConfiguration.run_connection_test();
        break;

      case "delete_ssh_password":
        OBIConfiguration._context.secrets.delete(OBIConfiguration.get_password_key()).then(() => OBIConfiguration.update());
        break;

      case "add_language_attribute": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global.settings && config.global.settings.language)
          config.global.settings.language[message.language][message.attribute] = '';

        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "add_language_settings": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global.settings && config.global.settings.language)
          config.global.settings.language[message.language] = new ConfigCompileSettings();

        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "add_global_variable": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (!config.global.variables)
          config.global.variables = {};
        config.global.variables[message.key] = message.type == 'list' ? message.value.split(/\r?\n/) : message.value;
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "delete_global_variable": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global.variables)
          delete config.global.variables[message.key];
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "add_global_cmd": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        config.global.cmds = { ...config.global.cmds, [message.key]: message.value };
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "add_compile_cmd": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        config.global['compile-cmds'] = { ...config.global['compile-cmds'], [message.key]: message.value };
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "add_global_step": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        config.global.steps = { ...config.global.steps, [message.key]: message.value.split('\n') };
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "delete_global_cmd": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global.cmds)
          delete config.global.cmds[message.key];
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "delete_compile_cmd": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global['compile-cmds'])
          delete config.global['compile-cmds'][message.key];
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "delete_global_step": {
        const config = OBIConfiguration.config_of(message.user_project, workspaceUri);
        if (config.global.steps)
          delete config.global.steps[message.key];
        OBIConfiguration.save_config(message.user_project == 'user', workspaceUri, config);
        break;
      }

      case "edit_source_config":
        OBISourceConfiguration.render(OBIConfiguration._context, OBIConfiguration._extensionUri, message.source);
        break;

      case "delete_source_config":
        OBIConfiguration.delete_source_config(message.source);
        OBIConfiguration.update();
        break;

      case "add_source_config":
        OBIConfiguration.add_source_config(message.source);
        OBIConfiguration.update();
        break;

      case "reload": {
        // After a failed save the page keeps what was entered, so it can be saved again
        const page = OBIConfiguration.currentPanel;
        if (page?._save_state === 'failed')
          page._save_state = undefined;
        else
          OBIConfiguration.update();
        break;
      }

      case "add_esp_block": {
        const esp_block = new ExtendedSourceProcessing();
        esp_block.conditions = {"SOURCE": ["*"]};
        esp_block.steps = [{add_default_steps: true, properties: {"TARGET_LIB": "PROUZALIB", "JOB_CCSID": "1141"}}];
        const esp_config = new ExtendedSourceProcessingList(message.user_project == 'user');
        esp_config.add_new_esp_block(esp_block);
        OBIConfiguration.update();
        break;
      }

      case "delete_esp_block": {
        const esp_config = new ExtendedSourceProcessingList(message.user_project == 'user');
        esp_config.extended_source_processing.splice(message.index, 1);
        esp_config.save_to_file();
        OBIConfiguration.update();
        break;
      }

      case "delete_esp_step": {
        const esp_config = new ExtendedSourceProcessingList(message.user_project == 'user');
        esp_config.extended_source_processing[message.esp_index]?.steps.splice(message.step_index, 1);
        esp_config.save_to_file();
        OBIConfiguration.update();
        break;
      }

      case "add_esp_step": {
        const esp_config = new ExtendedSourceProcessingList(message.user_project == 'user');
        esp_config.extended_source_processing[message.index]?.steps.push(new Step());
        esp_config.save_to_file();
        OBIConfiguration.update();
        break;
      }

      case "save_esp": {
        const esp_config = new ExtendedSourceProcessingList(message.user_project == 'user', message.data);
        esp_config.save_to_file();
        break;
      }
    }
  }



  /** Last selected tab of the config page. Validated, because the values are rendered into the page. */
  private static get_ui_state(context: vscode.ExtensionContext): { panel: string; panel_tab: string } {
    const panel = context.workspaceState.get<string>('obi.config.panel');
    const panel_tab = context.workspaceState.get<string>('obi.config.panel_tab');
    return {
      panel: panel && /^[a-z_]+$/.test(panel) ? panel : 'project_cfg',
      // tab-2.1: Extended compile
      panel_tab: panel_tab && /^tab-\d+(\.\d+)?$/.test(panel_tab) ? panel_tab : 'tab-1'
    };
  }


  private static save_ui_state(context: vscode.ExtensionContext, panel: unknown, panel_tab: unknown): void {
    if (typeof panel === 'string' && panel.length > 0 && panel !== context.workspaceState.get('obi.config.panel'))
      context.workspaceState.update('obi.config.panel', panel);
    if (typeof panel_tab === 'string' && panel_tab.length > 0 && panel_tab !== context.workspaceState.get('obi.config.panel_tab'))
      context.workspaceState.update('obi.config.panel_tab', panel_tab);
  }


  /** SecretStorage key of the SSH password of the current profile, host and user (same key as in SSH_Tasks.connect). */
  /** Test connection button: the results go to the page (an empty list after a cancelled prompt) */
  private static async run_connection_test(): Promise<void> {
    let results: CheckResult[] = [];
    try {
      results = await test_connection();
    }
    catch (e: unknown) {
      if (!(e instanceof UserCancelledError))
        show_error(vscode.l10n.t('Test connection failed'), e);
    }
    await OBIConfiguration.currentPanel?._panel.webview.postMessage({ command: 'connection_test_result', results });
  }


  private static get_password_key(): string {
    const config = AppConfig.get_app_config();
    return ssh_secret_key(Workspace.get_current_profile() ?? '', config.connection['remote-host'], config.connection['ssh-user']);
  }



  private static add_source_config(source: string) {
    const file = path.join(Workspace.get_workspace(), Constants.OBI_SOURCE_CONFIG_FILE);
    const source_configs: SourceConfigList = DirTool.read_toml_strict<SourceConfigList>(file) ?? {};
    source_configs[source] = {"source-cmds": {}, settings: {}, steps: []};
    DirTool.update_toml(file, source_configs);
  }




  private static delete_source_config(source: string) {
    const file = path.join(Workspace.get_workspace(), Constants.OBI_SOURCE_CONFIG_FILE);
    const source_configs: SourceConfigList = DirTool.read_toml_strict<SourceConfigList>(file) ?? {};
    delete source_configs[source];
    DirTool.update_toml(file, source_configs);
  }




  /**
   * `unset` (user config only): paths like 'general|source-dir' of values that are removed from the file,
   * so the project value applies again.
   */
  public static save_config(isUser: boolean, workspaceUri: Uri, data: any, unset: string[] = []) {

    // App config
    let toml_file = path.join(workspaceUri.fsPath, Constants.OBI_APP_CONFIG_FILE);
    if (isUser)
      toml_file = path.join(workspaceUri.fsPath, AppConfig.get_current_profile_app_config_file());

    // The config below is read with the lenient reader: make sure it wasn't a file that couldn't be parsed
    DirTool.read_toml_strict(toml_file);

    let new_config: AppConfig;

    if (isUser) {
      new_config = AppConfig.get_user_app_config(Workspace.get_workspace_uri());
    }
    else {
      new_config = AppConfig.get_project_app_config(Workspace.get_workspace_uri());
    }

    // Webview data is validated in onReceiveMessage; internal callers pass AppConfig instances
    if (typeof data['connection'] === 'object' && data['connection'] !== null && !Array.isArray(data['connection'])) {
      Object.assign(new_config.connection, data['connection']);
    }
    const mergeRecursive = (target: any, source: any) => {
      for (const key in source) {
      // TOML tables from smol-toml have no prototype, so call hasOwnProperty via Object.prototype
      if (Object.prototype.hasOwnProperty.call(source, key) && !['__proto__', 'constructor', 'prototype'].includes(key)) {
        if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        if (!target[key]) {
          Object.assign(target, { [key]: {} });
        }
        mergeRecursive(target[key], source[key]);
        } else {
        Object.assign(target, { [key]: source[key] });
        }
      }
      }
    };

    if ('general' in data && typeof data.general === 'object' && data.general !== null) {
      mergeRecursive(new_config.general, data.general);
      //new_config['general'] = data['general'];
    }
    if ('global' in data && typeof data.global === 'object' && data.global !== null) {
      delete new_config.global.variables;
      mergeRecursive(new_config.global, data.global);
      //new_config['global'] = data['global'];
    }
    if (data['global'] && data['global']['variables'])
      new_config.global.variables = data['global']['variables'];
    if (data['global'] && data['global']['cmds'])
      new_config.global.cmds = data['global']['cmds'];
    if (data['global'] && data['global']['steps'])
      new_config.global.steps = data['global']['steps'];
    if (data['global'] && data['global']['compile-cmds'])
      new_config.global['compile-cmds'] = data['global']['compile-cmds'];

    if (!isUser && is_plain_object(data['branch-build']))
      OBIConfiguration.merge_branch_build(new_config as unknown as Record<string, unknown>, data['branch-build']);

    if (isUser) {
      delete_paths(new_config, unset.filter(key => APP_CONFIG_TABLES.includes(key.split('|')[0])));
      // get_user_app_config keeps only connection, general and global: the file's other sections (e.g. [branch-build]) stay
      OBIConfiguration.keep_other_sections(new_config as unknown as Record<string, unknown>, DirTool.get_toml(toml_file));
    }

    DirTool.update_toml(toml_file, new_config);
    AppConfig.reset();
    // Save writes both files: "Saved" only if none of them failed
    const page = OBIConfiguration.currentPanel;
    if (page && page._save_state !== 'failed')
      page._save_state = 'saved';

    // A configuration that became valid shows the OBI views, without reloading the window
    ProjectState.update().catch((e: unknown) => show_error(vscode.l10n.t('OBI could not be started'), e));

    OBITools.check_local_obi();
}
  

  /** The keys of [branch-build] the page edits; others (settings, ...) stay as they are */
  private static readonly BRANCH_BUILD_FIELDS = ['ticket-pattern', 'lib-name', 'env', 'no-lib-steps'];


  /** Values of the Branch build fields: lists and tables one entry per line, as config.ts reads them back */
  public static branch_build_fields(project_config: Record<string, unknown> | undefined) {
    const section = is_plain_object(project_config?.['branch-build']) ? project_config['branch-build'] as Record<string, unknown> : undefined;
    const env = is_plain_object(section?.['env']) ? section['env'] as Record<string, unknown> : {};
    const steps = Array.isArray(section?.['no-lib-steps']) ? section['no-lib-steps'] as unknown[] : [];
    return {
      configured: section !== undefined,
      // Without the section the feature is off (backend rule): the checkbox must not show it as on
      enabled: section !== undefined && section['enabled'] !== false,
      ticket_pattern: typeof section?.['ticket-pattern'] === 'string' ? section['ticket-pattern'] : '',
      lib_name: typeof section?.['lib-name'] === 'string' ? section['lib-name'] : '',
      env: Object.entries(env).map(([lib, name]) => `${lib} = ${String(name)}`).join('\n'),
      no_lib_steps: steps.map(String).join('\n'),
    };
  }


  /**
   * The Branch build fields into the project config. Without a section and without values nothing is written (the
   * checkbox alone doesn't create one; checked, it gets a warning). The edited keys are replaced (a cleared field removes its key), the others
   * stay. `enabled` is only written as false (true is the default). Spec U1, U2.
   */
  public static merge_branch_build(config: Record<string, unknown>, form: Record<string, unknown>): void {
    const existing = is_plain_object(config['branch-build']) ? config['branch-build'] as Record<string, unknown> : undefined;
    const has_values = OBIConfiguration.BRANCH_BUILD_FIELDS.some(key => form[key] !== undefined);
    if (!existing && !has_values) {
      // The checkbox alone can't turn the feature on: without ticket pattern and library name builds would stop
      if (form['enabled'] === true)
        vscode.window.showWarningMessage(vscode.l10n.t('Branch build: enter a ticket pattern and a library name to turn it on.'));
      return;
    }

    const section: Record<string, unknown> = { ...(existing ?? {}) };
    for (const key of OBIConfiguration.BRANCH_BUILD_FIELDS) {
      if (form[key] !== undefined)
        section[key] = form[key];
      else
        delete section[key];
    }
    if (form['enabled'] === false)
      section['enabled'] = false;
    else
      delete section['enabled'];
    config['branch-build'] = section;

    // Only a first check: the backend validates the section (Python regular expression)
    const pattern = typeof section['ticket-pattern'] === 'string' ? section['ticket-pattern'] : '';
    const lib_name = typeof section['lib-name'] === 'string' ? section['lib-name'] : '';
    if (pattern === '' || !pattern.includes('(') || !lib_name.includes('$(TICKET)'))
      vscode.window.showWarningMessage(vscode.l10n.t('Branch build: the ticket pattern needs a group (…) for the ticket number, and the library name must contain $(TICKET). Builds stop with an error until then.'));
  }


  /** Top-level sections of `file_content` that the page doesn't edit, copied into `config` (not over its own) */
  public static keep_other_sections(config: Record<string, unknown>, file_content: Record<string, unknown> | undefined): void {
    for (const [key, value] of Object.entries(file_content ?? {})) {
      if (!['connection', 'general', 'global'].includes(key) && !(key in config && config[key] !== undefined))
        config[key] = value;
    }
  }


  private static createNewPanel(extensionUri : Uri) {
    return with_obi_icon(window.createWebviewPanel(
      'obi_config', // Identifies the type of the webview. Used internally
      'OBI config', // Title of the panel displayed to the user
      // The editor column the panel should be displayed in
      ViewColumn.One,
      // Extra panel configurations
      {
        // Enable JavaScript in the webview
        enableScripts: true,
        enableCommandUris: true,
        enableFindWidget: true,
        // Restrict the webview to only load resources from the `out` directory
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, "out"),
          vscode.Uri.joinPath(extensionUri, "asserts")
        ],
        retainContextWhenHidden: true
      }
    ));
  }

  /**
   * Cleans up and disposes of webview resources when the webview panel is closed.
   */
  public dispose() {
    OBIConfiguration.currentPanel = undefined;

    // Dispose of the current webview panel
    this._panel.dispose();

    // Dispose of all disposables (i.e. commands) associated with the current webview panel
    while (this._disposables.length) {
      const disposable = this._disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }

}
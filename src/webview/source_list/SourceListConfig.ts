import * as vscode from 'vscode';
import { Disposable, Webview, WebviewPanel, window, Uri, ViewColumn } from "vscode";
import { getUri } from "../../extension/utilities/getUri";
import { DirTool } from '../../extension/utilities/DirTool';
import * as path from 'path';
import { Constants } from '../../shared/Constants';
import { OBITools } from '../../extension/utilities/OBITools';
import { AppConfig } from '../../extension/config/AppConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import * as source from '../../shared/Source';
import { SourceListProvider } from './SourceListProvider';
import { SOURCE_FILTER_REQUESTS } from '../../shared/messages/SourceListMessages';
import { parse_message } from '../../shared/messages/MessageGuard';
import { logger } from '../../extension/utilities/Logger';
import { render_template } from '../Templates';
import { with_obi_icon } from '../PanelIcon';





export class SourceListConfig {

  public static currentPanel: SourceListConfig | undefined;
  private readonly _panel: WebviewPanel;
  /** Result of the last save, until the page is rendered again: "Saved" in its header bar (tools/save_state.html) */
  private _save_state: 'saved' | undefined;
  private _disposables: Disposable[] = [];
  private static _context: vscode.ExtensionContext;
  private static _extensionUri: Uri;
  public static source_list_file: string;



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
  public static async render(context: vscode.ExtensionContext, source_list_file: string) {

    const extensionUri = context.extensionUri;
    SourceListConfig._context = context;
    SourceListConfig._extensionUri = extensionUri;
    SourceListConfig.source_list_file = source_list_file;

    if (SourceListConfig.currentPanel) {
      // If the webview panel already exists reveal it
      SourceListConfig.currentPanel._panel.dispose();
    }

    // If a webview panel does not already exist create and show a new one
    const panel = this.createNewPanel(extensionUri);
    panel.webview.html = await SourceListConfig.generate_html(extensionUri, panel.webview);
    
    panel.webview.onDidReceiveMessage(this.onReceiveMessage);

    SourceListConfig.currentPanel = new SourceListConfig(panel, extensionUri);
  
  }



  private static async generate_html(extensionUri: Uri, webview: Webview, saved: boolean = false): Promise<string> {

    const config = AppConfig.get_app_config();

    const source_list: source.IQualifiedSource[] = DirTool.get_json(path.join(Workspace.get_workspace(), Constants.SOURCE_FILTER_FOLDER_NAME, SourceListConfig.source_list_file)) || [];

    const html = render_template('source_list/source-filter-config.html', 
      {
        global_stuff: OBITools.get_global_stuff(webview, extensionUri),
        saved: saved,
        config_css: getUri(webview, extensionUri, ["asserts/css", "config.css"]),
        main_java_script: getUri(webview, extensionUri, ["out", "webview", "source_list_config.js"]),
        source_list: source_list,
        source_list_file: SourceListConfig.source_list_file.replace('.json', ''),
        icons: {trash: "${trash}"}
      }
    );

    return html;
  }




  public static async update(): Promise<void> {

    const panel = SourceListConfig.currentPanel;
    
    if (!panel)
      return;

    const saved = panel._save_state === 'saved';
    panel._save_state = undefined;
    panel._panel.webview.html = await SourceListConfig.generate_html(SourceListConfig._extensionUri, panel._panel.webview, saved);
    SourceListProvider.source_list_provider.refresh();
  }



  private static onReceiveMessage(raw: unknown): void {

    const message = parse_message('Source filter config', raw, SOURCE_FILTER_REQUESTS, text => logger.warn(text));
    if (!message)
      return;

    const workspaceUri =
    Workspace.find_workspace_uri();

    if (!workspaceUri)
      return;

    const command = message.command;

    try {
      switch (command) {

        case "save_config":
          SourceListConfig.save_filter(message.data);
          if (SourceListConfig.currentPanel)
            SourceListConfig.currentPanel._save_state = 'saved';
          break;

        case "delete_filter":
          SourceListConfig.delete_filter(message.lib, message.file, message.member);
          break;

        case "add_filter":
          SourceListConfig.add_filter(message.lib, message.file, message.member, message.regex, message.show_empty_folders);
          break;
      }
    }
    catch (e) {
      // Not reloaded: the page keeps what was entered, so it can be saved again after the file is fixed
      DirTool.show_save_error(e);
      return;
    }
    SourceListConfig.update();
  }



  private static delete_filter(lib: string, file: string, member: string) {

    const json_file: string = path.join(Workspace.get_workspace(), Constants.SOURCE_FILTER_FOLDER_NAME, SourceListConfig.source_list_file);
    const sl: source.IQualifiedSource[] = DirTool.read_json_strict<source.IQualifiedSource[]>(json_file) || [];

    for (let i=0; i<sl.length; i++) {
      if (sl[i]['source-lib'] == lib && sl[i]['source-file'] == file && sl[i]['source-member'] == member) {
        sl.splice(i, 1);
        i--;
      }
    }

    DirTool.update_json(json_file, sl);
  }


  private static add_filter(lib: string, file: string, member: string, regex: boolean, show_empty_folders: boolean) {

    const json_file: string = path.join(Workspace.get_workspace(), Constants.SOURCE_FILTER_FOLDER_NAME, SourceListConfig.source_list_file);
    const sl: source.IQualifiedSource[] = DirTool.read_json_strict<source.IQualifiedSource[]>(json_file) || [];

    // check if it already exist
    for (let i=0; i<sl.length; i++) {
      if (sl[i]['source-lib'] == lib && sl[i]['source-file'] == file && sl[i]['source-member'] == member) {
        return;
      }
    }

    sl.push({"source-lib": lib, "source-file": file, "source-member": member, 'use-regex': regex, "show-empty-folders": show_empty_folders});

    DirTool.update_json(json_file, sl);
  }


  private static save_filter(filter: source.IQualifiedSource[]) {

    const json_file: string = path.join(Workspace.get_workspace(), Constants.SOURCE_FILTER_FOLDER_NAME, SourceListConfig.source_list_file);

    DirTool.update_json(json_file, filter);
  }



  private static createNewPanel(extensionUri : Uri) {
    return with_obi_icon(window.createWebviewPanel(
      'obi_filter_config', // Identifies the type of the webview. Used internally
      'OBI filter config', // Title of the panel displayed to the user
      // The editor column the panel should be displayed in
      ViewColumn.One,
      // Extra panel configurations
      {
        // Enable JavaScript in the webview
        enableScripts: true,
        enableCommandUris: false,   // no command: links on this page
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
    SourceListConfig.currentPanel = undefined;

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
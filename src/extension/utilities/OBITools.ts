import * as vscode from 'vscode';
import { AppConfig } from '../config/AppConfig';
import { template_text } from './TemplateTexts';
import { Workspace } from './Workspace';
import { getNonce } from './getNonce';
import { getUri } from './getUri';


/** State of the extension and what every page gets */
export class OBITools {

  public static ext_context?: vscode.ExtensionContext;


  public static get_global_stuff(webview: vscode.Webview, extensionUri: vscode.Uri) {

    const styleUri = getUri(webview, extensionUri, ["asserts/css", "style.css"]);
    const ui_style_uri = getUri(webview, extensionUri, ["asserts/css", "ui.css"]);

    const asserts_uri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'asserts'));
    // Front-end libraries, copied from node_modules by scripts/copy-vendor.js
    const vendor_uri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'vendor'));
    const nonce = getNonce();

    let theme_mode = 'light';
    if (vscode.window.activeColorTheme.kind == vscode.ColorThemeKind.Dark)
      theme_mode = 'dark';

    const result = {
      asserts_uri: asserts_uri,
      vendor_uri: vendor_uri,
      styleUri: styleUri,
      ui_style_uri: ui_style_uri,
      nonce: nonce,
      csp_source: webview.cspSource,
      current_date: new Date().toLocaleString(),
      theme_mode: theme_mode,
      get_text: (v: string) => {
        return template_text(v);
      },
      locale: vscode.env.language,
    }

    if (!Workspace.contains_obi_project()) {
      return result;
    }

    const current_profile = AppConfig.get_current_profile_app_config_name();
    const ws_settings = Workspace.get_workspace_settings();

    return {
      ...result,
      current_profile: current_profile,
      workspace_settings: ws_settings
    }
  }
}

// The OBI logo in the editor tab of the OBI pages
import * as vscode from 'vscode';
import * as path from 'path';
import { Constants } from '../shared/Constants';


export function with_obi_icon(panel: vscode.WebviewPanel): vscode.WebviewPanel {
  panel.iconPath = vscode.Uri.file(path.join(Constants.EXTENSION_ROOT, 'asserts', 'img', 'ext', 'logo.png'));
  return panel;
}

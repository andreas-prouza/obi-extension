import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Constants } from '../../shared/Constants';
import { BuildStatisticsView } from '../../webview/build_history/BuildStatisticsView';
import { reset_workspace } from './workspace_fixture';


suite('OBI logo as icon', () => {

  setup(async () => {
    await reset_workspace();
  });

  teardown(() => {
    BuildStatisticsView['current']?.['panel'].dispose();
  });


  test('the activity bar uses the OBI logo as a single-colour SVG', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(Constants.EXTENSION_ROOT, 'package.json'), 'utf8'));
    const container = manifest.contributes.viewsContainers.activitybar.find((entry: { id: string }) => entry.id === 'obi-bar');
    assert.strictEqual(container.icon, 'asserts/icons/obi.svg');
    const svg = fs.readFileSync(path.join(Constants.EXTENSION_ROOT, container.icon), 'utf8');
    // VS Code tints the icon: one colour, no images or scripts
    assert.match(svg, /^<svg [^>]*viewBox="0 0 24 24"/);
    assert.ok(!/<(image|script)|href=/i.test(svg), svg);
    // the Marketplace icon is the logo
    assert.ok(fs.existsSync(path.join(Constants.EXTENSION_ROOT, manifest.icon)));
  });

  test('OBI pages show the logo in their editor tab', async () => {
    await BuildStatisticsView.show(vscode.Uri.file(Constants.EXTENSION_ROOT));
    const icon = BuildStatisticsView['current']?.['panel'].iconPath;
    assert.ok(icon instanceof vscode.Uri, String(icon));
    assert.strictEqual(icon.fsPath, path.join(Constants.EXTENSION_ROOT, 'asserts', 'img', 'ext', 'logo.png'));
    assert.ok(fs.existsSync(icon.fsPath));
  });
});

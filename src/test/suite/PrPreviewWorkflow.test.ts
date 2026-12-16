import assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { PrPreviewWorkflowFile } from '../../extension/obi/PrPreviewWorkflowFile';
import { git_toplevel } from '../../extension/utilities/GitChanges';
import { Workspace } from '../../extension/utilities/Workspace';
import { PR_PREVIEW_WORKFLOW_FILE } from '../../shared/PrPreviewWorkflow';
import { has_git } from '../git_fixture';


suite('Add pull request build preview', () => {

  const ws = Workspace.get_workspace();
  const workflow = path.join(ws, ...PR_PREVIEW_WORKFLOW_FILE.split('/'));

  teardown(async () => {
    sinon.restore();
    // Only the tab of the workflow: closing all editors changes the editor groups for the following suites
    const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .filter(tab => tab.input instanceof vscode.TabInputText && path.basename(tab.input.uri.fsPath) === path.basename(workflow));
    await vscode.window.tabGroups.close(tabs);
    fs.rmSync(path.join(ws, '.git'), { recursive: true, force: true });
    fs.rmSync(path.join(ws, '.github'), { recursive: true, force: true });
  });


  test('command is registered', async () => {
    assert.ok((await vscode.commands.getCommands(true)).includes('obi.add-pr-build-preview'));
  });


  test('not in a git repository: warning, nothing written', async function () {
    if (git_toplevel(ws) !== undefined)
      this.skip();
    const warning = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    assert.strictEqual(await PrPreviewWorkflowFile.add(), undefined);
    assert.ok(warning.calledWithMatch(sinon.match(/not in a git repository/)));
    assert.ok(!fs.existsSync(workflow));
  });


  test('project at the root of the repository: workflow written and opened; an existing one is only replaced when confirmed', async function () {
    if (!has_git())
      this.skip();
    execFileSync('git', ['init', '-q'], { cwd: ws });
    sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);

    const file = await PrPreviewWorkflowFile.add();
    assert.strictEqual(file && fs.realpathSync(file), fs.realpathSync(workflow));
    const yaml = fs.readFileSync(workflow, 'utf8');
    assert.match(yaml, /uses: andreas-prouza\/obi\/\.github\/workflows\/pr-build-preview\.yml@main/);
    assert.ok(!yaml.includes('project-dir'));
    assert.strictEqual(path.basename(vscode.window.activeTextEditor?.document.uri.fsPath ?? ''), 'obi-build-preview.yml');

    fs.writeFileSync(workflow, 'own: workflow\n');
    const ask = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    assert.strictEqual(await PrPreviewWorkflowFile.add(), undefined);
    assert.ok(ask.calledWithMatch(sinon.match(/already exists/)));
    assert.strictEqual(fs.readFileSync(workflow, 'utf8'), 'own: workflow\n');

    ask.resolves('Replace' as unknown as vscode.MessageItem);
    assert.ok(await PrPreviewWorkflowFile.add());
    assert.match(fs.readFileSync(workflow, 'utf8'), /pull-requests: write/);
  });
});

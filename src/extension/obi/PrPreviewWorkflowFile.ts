// Command "Add pull request build preview": writes the GitHub Actions workflow that comments the build preview
// on every pull request (docs/features/done/pr-build-preview.md). The workflow itself lives in the OBI backend.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { PR_PREVIEW_WORKFLOW_FILE, pr_preview_workflow, project_dir_in_repo } from '../../shared/PrPreviewWorkflow';
import { git_toplevel } from '../utilities/GitChanges';
import { Workspace } from '../utilities/Workspace';
import { ask } from '../utilities/Notify';
import { logger } from '../utilities/Logger';


export class PrPreviewWorkflowFile {

  /** Writes the workflow file into the git repository of the project. Returns its path, or undefined if nothing was written. */
  public static async add(): Promise<string | undefined> {

    const project = Workspace.get_workspace();
    const top = git_toplevel(project);
    if (!top) {
      vscode.window.showWarningMessage(vscode.l10n.t('The OBI project is not in a git repository.'));
      return undefined;
    }

    const real = (p: string) => fs.realpathSync.native(path.resolve(p));
    const git_root = real(top);
    const project_dir = project_dir_in_repo(git_root, real(project), path.sep);
    if (project_dir === undefined) {
      vscode.window.showWarningMessage(vscode.l10n.t('The path of the OBI project in the git repository has unsupported characters.'));
      return undefined;
    }

    const file = path.join(git_root, ...PR_PREVIEW_WORKFLOW_FILE.split('/'));
    if (fs.existsSync(file)) {
      const replace = vscode.l10n.t('Replace');
      const answer = await ask(vscode.l10n.t('{0} already exists. Replace it?', PR_PREVIEW_WORKFLOW_FILE), [replace]);
      if (answer !== replace)
        return undefined;
    }

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, pr_preview_workflow(project_dir), 'utf8');
    logger.info(`Pull request build preview workflow written: ${file}`);

    await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
    vscode.window.showInformationMessage(vscode.l10n.t('Workflow added. Commit and push it: every pull request then gets a comment with the objects it builds again.'));
    return file;
  }
}

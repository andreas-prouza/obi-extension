import * as path from 'path';
import * as fse from 'fs-extra';
import * as vscode from 'vscode';
import { Workspace } from '../../extension/utilities/Workspace';


const FIXTURE = path.resolve(__dirname, '../../../test-resources/appconfig');


/**
 * Replaces the test workspace with a fresh copy of test-resources/appconfig. The running extension may
 * recreate .obi folders while they are deleted or copied (folder watchdog), so both steps are retried.
 *
 * Folders of the fixture are emptied, not deleted: when a folder with subfolders is deleted and created again at once,
 * the file watcher of VS Code can miss a subfolder (.obi/etc) and never reports its files again.
 */
export async function reset_workspace(): Promise<void> {
  const ws = Workspace.get_workspace();
  await retry(() => empty_dir(ws, FIXTURE), ['ENOTEMPTY', 'EBUSY', 'EPERM', 'ENOENT']);
  await retry(() => fse.copy(FIXTURE, ws), ['EEXIST', 'EBUSY', 'EPERM']);
}


/**
 * Resolves when VS Code reports file changes in the workspace. It starts to watch some time after the window is open;
 * when tests delete folders just then, it can fail and never report anything. Called once before the first test.
 */
export async function file_watcher_started(): Promise<void> {
  let started = false;
  const watcher = vscode.workspace.createFileSystemWatcher('**/file-watcher-started-*.txt');
  watcher.onDidCreate(() => { started = true; });
  const files: string[] = [];
  try {
    for (let i = 0; i < 150 && !started; i++) {
      files.push(path.join(Workspace.get_workspace(), `file-watcher-started-${i}.txt`));
      await fse.writeFile(files[i], '');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!started)
      console.warn('VS Code reports no file changes in the test workspace: tests that need them will fail');
  }
  finally {
    watcher.dispose();
    await Promise.all(files.map(file => fse.remove(file)));
  }
}


/** Deletes everything in `dir` except the folders that `fixture` has too */
async function empty_dir(dir: string, fixture: string): Promise<void> {
  for (const entry of await fse.readdir(dir, { withFileTypes: true })) {
    const [item, fixture_item] = [path.join(dir, entry.name), path.join(fixture, entry.name)];
    if (entry.isDirectory() && fse.statSync(fixture_item, { throwIfNoEntry: false })?.isDirectory())
      await empty_dir(item, fixture_item);
    else
      await fse.remove(item);
  }
}


async function retry(step: () => Promise<void>, codes: string[]): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await step();
      return;
    }
    catch (e: unknown) {
      if (attempt >= 5 || !codes.includes((e as NodeJS.ErrnoException).code ?? ''))
        throw e;
      await new Promise(resolve => setTimeout(resolve, 50 * attempt));
    }
  }
}

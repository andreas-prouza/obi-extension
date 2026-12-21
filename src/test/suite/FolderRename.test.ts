import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const ws = () => Workspace.get_workspace();
const write = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(ws(), file)), { recursive: true });
  fs.writeFileSync(path.join(ws(), file), content);
};
const read_json = (file: string) => JSON.parse(fs.readFileSync(path.join(ws(), file), 'utf8')) as Record<string, unknown>;


suite('Renaming a folder of sources', () => {

  setup(async () => {
    await reset_workspace();
  });

  teardown(() => {
    for (const folder of ['src/prouzalib/qold', 'src/prouzalib/qnew'])
      fs.rmSync(path.join(ws(), folder), { recursive: true, force: true });
  });


  test('renaming a source file folder renames its sources in dependency.json and source-infos.json', async function () {
    this.timeout(20000);
    write('src/prouzalib/qold/a.rpgle.pgm', '**free\n');
    write('src/prouzalib/qold/sub/b.rpgle.cpy', '**free\n');
    // The extension (its own bundle, not the modules of this test) caches the source inventory (reloaded 500 ms after
    // new sources), dependency.json and source-infos.json (reloaded 200 ms after a change; entries of sources missing
    // in the inventory are left out): write the lists only after the inventory, rename only after the lists are read
    await new Promise(resolve => setTimeout(resolve, 1500));
    const reported = (file: string) => {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(Workspace.get_workspace_uri(), file));
      return Promise.race([
        new Promise<void>(resolve => { watcher.onDidChange(() => resolve()); watcher.onDidCreate(() => resolve()); }),
        new Promise<void>(resolve => setTimeout(resolve, 5000)),
      ]).finally(() => watcher.dispose());
    };
    const reloaded = Promise.all([reported(Constants.DEPENDENCY_LIST), reported(Constants.SOURCE_INFOS)]);
    write(Constants.DEPENDENCY_LIST, JSON.stringify({ 'prouzalib/qold/a.rpgle.pgm': ['prouzalib/qold/sub/b.rpgle.cpy'] }));
    write(Constants.SOURCE_INFOS, JSON.stringify({ 'prouzalib/qold/a.rpgle.pgm': { description: 'Program A' } }));
    await reloaded;
    await new Promise(resolve => setTimeout(resolve, 1000));

    const edit = new vscode.WorkspaceEdit();
    edit.renameFile(vscode.Uri.file(path.join(ws(), 'src/prouzalib/qold')), vscode.Uri.file(path.join(ws(), 'src/prouzalib/qnew')));
    assert.ok(await vscode.workspace.applyEdit(edit));

    const expected = { 'prouzalib/qnew/a.rpgle.pgm': ['prouzalib/qnew/sub/b.rpgle.cpy'] };
    for (let waited = 0; waited < 10000 && JSON.stringify(read_json(Constants.DEPENDENCY_LIST)) !== JSON.stringify(expected); waited += 100)
      await new Promise(resolve => setTimeout(resolve, 100));

    assert.deepStrictEqual(read_json(Constants.DEPENDENCY_LIST), expected);
    const infos = read_json(Constants.SOURCE_INFOS);
    assert.ok('prouzalib/qnew/a.rpgle.pgm' in infos, JSON.stringify(infos));
    assert.ok(!('prouzalib/qold/a.rpgle.pgm' in infos));
  });
});

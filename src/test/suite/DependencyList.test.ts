import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import { AppConfig } from '../../extension/config/AppConfig';
import { DependencyList } from '../../extension/obi/Dependency';
import { DirTool } from '../../extension/utilities/DirTool';
import { Workspace } from '../../extension/utilities/Workspace';
import { SourceListProvider } from '../../webview/source_list/SourceListProvider';
import { ConfigFileError } from '../../shared/Errors';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const A = 'prouzalib/qrpglesrc/a.rpgle.pgm';
const B = 'prouzalib/qrpglesrc/b.rpgle.srvpgm';
const C = 'prouzalib/qrpglesrc/c.rpgle.srvpgm';

const file = () => path.join(Workspace.get_workspace(), Constants.DEPENDENCY_LIST);
const read = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as unknown;
const write = (content: unknown) => fs.writeFileSync(file(), JSON.stringify(content));


suite('Changing dependency.json (dependency editor, deleted and renamed sources)', () => {

  setup(async () => {
    await reset_workspace();
    write({ [A]: [B] });
    await DependencyList.load_dependencies();
  });

  teardown(async () => {
    await reset_workspace();
    await DependencyList.load_dependencies();
  });


  test('a change made outside of the editor just before is kept', async () => {
    // Every time without waiting for the file watcher, which reloads the list
    write({ [A]: [B], [B]: [C] });
    await DependencyList.add_dependency(A, 1, C);
    assert.deepStrictEqual(read(), { [A]: [B, C], [B]: [C] });

    write({ [A]: [B, C], [C]: [] });
    await DependencyList.delete_dependency(B, 2, A);
    assert.deepStrictEqual(read(), { [A]: [C], [C]: [] });

    write({ [A]: [B, C], [B]: [C] });
    await DependencyList.remove_source(B);
    assert.deepStrictEqual(read(), { [A]: [C] });
    assert.deepStrictEqual(await DependencyList.get_dependencies(), { [A]: [C] });
  });


  test('a source is added only once; a list without changes is not written', async () => {
    const before = fs.readFileSync(file(), 'utf8');
    await DependencyList.add_dependency(A, 1, B);
    await DependencyList.add_dependency(B, 2, A);
    await DependencyList.delete_dependency(A, 1, C);
    await DependencyList.remove_source(C);
    await DependencyList.rename_sources(new Map([[C, 'prouzalib/qrpglesrc/new.rpgle.srvpgm']]));
    assert.strictEqual(fs.readFileSync(file(), 'utf8'), before);
  });


  test('a failed save changes neither the file nor the list the editor shows', async () => {
    fs.writeFileSync(file(), '{ broken');
    await assert.rejects(DependencyList.add_dependency(A, 1, C), ConfigFileError);
    await assert.rejects(DependencyList.delete_dependency(A, 1, B), ConfigFileError);
    assert.strictEqual(fs.readFileSync(file(), 'utf8'), '{ broken');
    assert.deepStrictEqual(await DependencyList.get_dependencies(), { [A]: [B] });
  });


  test('a rename keeps the order and merges with an existing entry of the new name', async () => {
    write({ [C]: [B], [A]: [B, C], [B]: [] });
    await DependencyList.rename_sources(new Map([[B, C]]));
    assert.deepStrictEqual(Object.entries(read() as object), [[C, [C]], [A, [C]]]);
  });


  test('renamed sources of a folder: every project file is written once', async () => {
    const old_names = Array.from({ length: 50 }, (_, i) => `prouzalib/qold/p${i}.rpgle.pgm`);
    const renamed = old_names.map((name): [string, string] => [name, name.replace('qold', 'qnew')]);
    const files = [Constants.DEPENDENCY_LIST, Constants.COMPILED_OBJECT_LIST, Constants.SOURCE_INFOS, Constants.OBI_SOURCE_CONFIG_FILE]
      .map(name => path.join(Workspace.get_workspace(), name));
    const entries = <T>(names: string[], value: (name: string) => T) => Object.fromEntries(names.map(name => [name, value(name)]));
    const content = (names: string[]) => [
      { [A]: names, ...entries(names, () => [B]) }, entries(names, name => `hash of ${path.basename(name)}`), entries(names, name => ({ description: path.basename(name) }))
    ];
    content(old_names).forEach((value, i) => fs.writeFileSync(files[i], JSON.stringify(value)));
    fs.writeFileSync(files[3], `['${old_names[0]}']\nsteps = ["a"]\n\n['${old_names[1]}']\nsteps = ["b"]\n`);

    const written = sinon.spy(DirTool, 'write_atomic' as keyof typeof DirTool);
    try {
      await SourceListProvider.sync_renamed_sources(renamed);
    }
    finally {
      written.restore();
    }

    const new_names = renamed.map(([, name]) => name);
    assert.deepStrictEqual(files.slice(0, 3).map(name => JSON.parse(fs.readFileSync(name, 'utf8')) as unknown), content(new_names));
    assert.deepStrictEqual(Object.keys(AppConfig.get_source_configs() ?? {}), new_names.slice(0, 2));
    assert.deepStrictEqual(written.args.map(([name]) => name as unknown).sort(), [...files].sort());
  });


  test('renaming a→b and b→c in one step keeps the entries of both in every project file', async () => {
    const D = 'prouzalib/qrpglesrc/renamed.rpgle.pgm';
    const names = [Constants.DEPENDENCY_LIST, Constants.COMPILED_OBJECT_LIST, Constants.SOURCE_INFOS, Constants.OBI_SOURCE_CONFIG_FILE].map(name => path.join(Workspace.get_workspace(), name));
    const content = (a: string, b: string) => [{ [a]: [C], [b]: [] }, { [a]: 'hash a', [b]: 'hash b' }, { [a]: { description: 'A' }, [b]: { description: 'B' } }];
    content(A, B).forEach((value, i) => fs.writeFileSync(names[i], JSON.stringify(value)));
    fs.writeFileSync(names[3], `['${A}']\nsteps = ["a"]\n\n['${B}']\nsteps = ["b"]\n`);

    await SourceListProvider.sync_renamed_sources([[A, B], [B, D]]);

    assert.deepStrictEqual(names.slice(0, 3).map(name => JSON.parse(fs.readFileSync(name, 'utf8')) as unknown), content(B, D));
    const configs = AppConfig.get_source_configs();
    assert.deepStrictEqual([configs?.[A], configs?.[B]?.steps, configs?.[D]?.steps], [undefined, ['a'], ['b']]);
  });


  test('no file, an empty file and [] are an empty list', async () => {
    for (const content of [undefined, '', '[]']) {
      if (content === undefined)
        fs.rmSync(file());
      else
        fs.writeFileSync(file(), content);
      await DependencyList.add_dependency(A, 1, B);
      assert.deepStrictEqual(read(), { [A]: [B] }, JSON.stringify(content));
    }
  });
});

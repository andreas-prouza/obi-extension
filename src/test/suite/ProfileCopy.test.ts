import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { Workspace } from '../../extension/utilities/Workspace';
import { copy_profile_files } from '../../extension/config/ProfileCopy';
import { reset_workspace } from './workspace_fixture';


const DEFAULT_CONFIG = '.obi/etc/.user-app-config.toml';
const DEFAULT_ESP = '.obi/etc/.user-extended-source-processing-config.toml';
const DEV_CONFIG = '.obi/etc/.user-app-config-dev.toml';
const DEV_ESP = '.obi/etc/.user-extended-source-processing-config-dev.toml';
const TEST_CONFIG = '.obi/etc/.user-app-config-test.toml';
const TEST_ESP = '.obi/etc/.user-extended-source-processing-config-test.toml';

const file = (name: string) => path.join(Workspace.get_workspace(), name);
const read = (name: string) => fs.readFileSync(file(name), 'utf8');
const remove = (...names: string[]) => names.forEach(name => fs.rmSync(file(name), { force: true }));


suite('Copy profile', () => {

  setup(async () => {
    await reset_workspace();
    remove(DEFAULT_ESP, DEV_CONFIG, DEV_ESP, TEST_CONFIG, TEST_ESP);
  });

  teardown(() => remove(DEFAULT_ESP, DEV_CONFIG, DEV_ESP, TEST_CONFIG, TEST_ESP));


  test('copies the user config and the user ESP config of the profile', () => {
    fs.writeFileSync(file(DEV_CONFIG), '[connection]\nremote-host = "dev.host"\n');
    fs.writeFileSync(file(DEV_ESP), '[[extended_source_processing]]\nallow_multiple_matches = false\n');

    const written = copy_profile_files(Workspace.get_workspace(), 'dev', 'test');

    assert.deepStrictEqual(written.map(name => path.normalize(name)), [TEST_CONFIG, TEST_ESP].map(name => path.normalize(name)));
    assert.strictEqual(read(TEST_CONFIG), read(DEV_CONFIG));
    assert.strictEqual(read(TEST_ESP), read(DEV_ESP));
  });


  test('the default profile is copied from its own files', () => {
    fs.writeFileSync(file(DEFAULT_ESP), '# default ESP\n');

    copy_profile_files(Workspace.get_workspace(), '', 'test');

    assert.strictEqual(read(TEST_CONFIG), read(DEFAULT_CONFIG));
    assert.strictEqual(read(TEST_ESP), '# default ESP\n');
  });


  test('without a user ESP config no ESP file is created', () => {
    fs.writeFileSync(file(DEV_CONFIG), '');

    const written = copy_profile_files(Workspace.get_workspace(), 'dev', 'test');

    assert.deepStrictEqual(written.map(name => path.normalize(name)), [path.normalize(TEST_CONFIG)]);
    assert.ok(!fs.existsSync(file(TEST_ESP)));
  });


  test('a profile without a user config gives an empty config', () => {
    copy_profile_files(Workspace.get_workspace(), 'dev', 'test');

    assert.strictEqual(read(TEST_CONFIG), '');
  });
});

import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { LanguageModelTools, TOOL_NAMES } from '../../webview/ai/LanguageModelTools';
import { LM_TOOLS_MIN_VERSION, LanguageModelToolsApi, language_model_tools_api } from '../../webview/ai/LanguageModelApi';
import { BuildIndex } from '../../webview/build_history/BuildIndex';
import { CompileDiagnostics } from '../../extension/source/CompileDiagnostics';
import { DependencyList } from '../../extension/obi/Dependency';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { version_at_least } from '../../shared/Version';
import { Constants } from '../../shared/Constants';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const CPY = 'prouzalib/qrpglesrc/hello_h.rpgle.cpy';
const OTHER = 'prouzalib/qrpglesrc/other.rpgle.pgm';
const BUILD = '2026-12-15T10.00.00.000Z';

const ws = (relative: string) => path.join(Workspace.get_workspace(), relative);
const source_file = (source: string) => path.join(DirTool.get_local_source_dir(), source);


/** Registers into a list instead of VS Code (the bundled extension has registered the real tools already) */
function fake_api(): { api: LanguageModelToolsApi; names: string[] } {
  const names: string[] = [];
  return {
    names,
    api: {
      registerTool: name => { names.push(name); return { dispose: () => names.splice(names.indexOf(name), 1) }; },
      text_result: text => text,
    },
  };
}


suite('OBI tools for AI assistants', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await fse.outputFile(source_file(CPY), 'dcl-c X 1;\n');
    await fse.outputFile(source_file(OTHER), '**free\n');
    await fse.writeJson(ws(Constants.DEPENDENCY_LIST), { [HELLO]: [CPY], [OTHER]: [HELLO] });
    await DependencyList.load_dependencies();
    await fse.outputJson(ws(path.join(Constants.BUILD_HISTORY_DIR, BUILD, 'compile-list.json')), {
      timestamp: '2026-12-15T10:00:00.000Z', git: { branch: 'main' },
      compiles: [{ level: 1, sources: [{ source: HELLO, cmds: [
        { cmd: 'CRTBNDRPG PGM(PROUZALIB/HELLO) SECRETPARM', status: 'failed', stderr: 'CPF0001', joblog: 'RNF7030 X is not defined' },
      ] }] }],
    });
    BuildIndex.reset();
  });

  teardown(async () => {
    sinon.restore();
    CompileDiagnostics['get_collection']().clear();
    await vscode.workspace.getConfiguration('obi').update('ai.tools.enabled', undefined, vscode.ConfigurationTarget.Global);
    LanguageModelTools.update(null);
  });


  test('API from VS Code 1.95; the extension registered its tools there', () => {
    assert.strictEqual(language_model_tools_api('1.90.0'), undefined);
    assert.strictEqual(language_model_tools_api('1.94.2'), undefined);
    if (!version_at_least(vscode.version, LM_TOOLS_MIN_VERSION))
      return;
    assert.ok(language_model_tools_api());
    const lm = (vscode as unknown as { lm: { tools: readonly { name: string }[] } }).lm;
    for (const name of TOOL_NAMES)
      assert.ok(lm.tools.some(tool => tool.name === name), name);
  });

  test('registered only while the setting is on', async () => {
    const { api, names } = fake_api();
    LanguageModelTools.update(api);
    assert.deepStrictEqual(names, [...TOOL_NAMES]);
    assert.deepStrictEqual(LanguageModelTools.registered, [...TOOL_NAMES]);

    await vscode.workspace.getConfiguration('obi').update('ai.tools.enabled', false, vscode.ConfigurationTarget.Global);
    LanguageModelTools.update(api);
    assert.deepStrictEqual(names, []);
    assert.deepStrictEqual(LanguageModelTools.registered, []);

    // without the API (VS Code before 1.95): nothing, no error
    await vscode.workspace.getConfiguration('obi').update('ai.tools.enabled', true, vscode.ConfigurationTarget.Global);
    LanguageModelTools.update(null);
    assert.deepStrictEqual(LanguageModelTools.registered, []);
  });

  test('dependencies, also by member name; unknown sources get a hint', async () => {
    assert.match(await LanguageModelTools.run('obi_dependencies', { source: 'hello', direction: 'used_by', transitive: true }), new RegExp(`is needed by 1 source.*\\n- ${OTHER} \\(depth 1\\)`));
    assert.match(await LanguageModelTools.run('obi_dependencies', { source: HELLO }), new RegExp(`needs 1 source.*\\n- ${CPY}`));
    assert.match(await LanguageModelTools.run('obi_dependencies', { source: 'nope' }), /No source "nope" in the OBI project/);
    assert.match(await LanguageModelTools.run('obi_dependencies', {}), /The input needs "source"/);
    assert.match(await LanguageModelTools.run('obi_dependencies', 'garbage'), /The input needs "source"/);
  });

  test('preview build: levels and reasons; the build list and .obi/tmp stay as they are', async () => {
    const compile_list = ws(AppConfig.get_app_config().general['compile-list']);
    await fse.outputJson(compile_list, { timestamp: 'mine', compiles: [] });
    const tmp_before = await fse.pathExists(ws(Constants.OBI_TMP_DIR)) ? (await fse.readdir(ws(Constants.OBI_TMP_DIR))).sort() : [];

    const text = await LanguageModelTools.run('obi_preview_build', { source: CPY });
    assert.match(text, new RegExp(`^Build list for ${CPY}: 3 source\\(s\\) in 3 level\\(s\\)`));
    assert.ok(text.includes(`Level 3:\n  - ${OTHER}: depends on ${HELLO} (via ${HELLO} → ${CPY}), which is`), text);
    assert.ok(!/CRT|PGM\(/.test(text), 'no commands');

    assert.deepStrictEqual(await fse.readJson(compile_list), { timestamp: 'mine', compiles: [] });
    const tmp_after = await fse.pathExists(ws(Constants.OBI_TMP_DIR)) ? (await fse.readdir(ws(Constants.OBI_TMP_DIR))).sort() : [];
    assert.deepStrictEqual(tmp_after, tmp_before);

    assert.match(await LanguageModelTools.run('obi_preview_build', {}), /^Build list for all new and changed sources: /);
    assert.match(await LanguageModelTools.run('obi_preview_build', { package: 'none' }), /No build package "none"/);
  });

  test('compile errors of the Problems view', async () => {
    const uri = vscode.Uri.file(source_file(HELLO));
    const diagnostic = new vscode.Diagnostic(new vscode.Range(4, 0, 4, 5), 'X is not defined.', vscode.DiagnosticSeverity.Error);
    diagnostic.code = 'RNF7030';
    CompileDiagnostics['get_collection']().set(uri, [diagnostic]);
    assert.strictEqual(await LanguageModelTools.run('obi_compile_errors', {}), `Compile messages of the last build (IBM i compiler, 1):\n- ${HELLO}:5 error RNF7030: X is not defined.`);
    assert.match(await LanguageModelTools.run('obi_compile_errors', { source: OTHER }), /No compile messages for/);

    // Messages hidden with Filter diagnostics: their number, per source
    sinon.stub(CompileDiagnostics, 'hidden_counts').returns(new Map([[source_file(OTHER), 2]]));
    assert.match(await LanguageModelTools.run('obi_compile_errors', { source: OTHER }), /^No compile messages shown for .*\n2 more compile message\(s\) are hidden/);
    assert.doesNotMatch(await LanguageModelTools.run('obi_compile_errors', { source: HELLO }), /hidden/);
  });

  test('build history and build log; the command is never in the output', async () => {
    const history = await LanguageModelTools.run('obi_build_history', { source: HELLO });
    assert.match(history, new RegExp(`\\(build ${BUILD}\\);.*${HELLO}: failed; branch main`));

    const log = await LanguageModelTools.run('obi_build_log', { source: HELLO });
    assert.match(log, /Output of command 1 of 1 of .* \(status failed\) in build 2026-12-15T10\.00\.00\.000Z/);
    assert.match(log, /```text\nCPF0001\n```/);
    assert.match(log, /```text\nRNF7030 X is not defined\n```/);
    assert.ok(!log.includes('CRTBNDRPG') && !log.includes('SECRETPARM'), log);

    // only builds of the history
    assert.match(await LanguageModelTools.run('obi_build_log', { source: HELLO, build: '../../etc' }), /No build "\.\.\/\.\.\/etc" in the build history/);
    assert.match(await LanguageModelTools.run('obi_build_log', { source: OTHER }), /No build in the build history ran/);
  });
});

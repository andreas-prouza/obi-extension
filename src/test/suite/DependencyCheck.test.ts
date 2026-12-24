import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { DependencyCheck, DependencyFixes } from '../../extension/obi/DependencyCheck';
import { LocalSourceList } from '../../extension/utilities/LocalSourceList';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { reset_workspace } from './workspace_fixture';


const HELLO = 'prouzalib/qrpglesrc/hello.rpgle.pgm';
const DEPENDENCIES = '.obi/etc/dependency.json';

const file = (relative: string) => path.join(Workspace.get_workspace(), relative);
const show = (value: unknown) => vscode.workspace.getConfiguration('obi').update('diagnostics.show', value, vscode.ConfigurationTarget.Global);

async function write_dependencies(content: unknown): Promise<void> {
  await fse.writeFile(file(DEPENDENCIES), JSON.stringify(content, null, 2));
}

/** Our diagnostics only: the extension under test has its own collection for the same file */
function diagnostics(): readonly vscode.Diagnostic[] {
  return DependencyCheck['collection']?.get(vscode.Uri.file(file(DEPENDENCIES))) ?? [];
}

/** dependency.json as a document with the content of the file (an open document reloads a changed file with a delay) */
async function open_dependencies(): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(file(DEPENDENCIES));
  const content = await fse.readFile(file(DEPENDENCIES), 'utf8');
  for (let i = 0; i < 100 && document.getText() !== content; i++)
    await new Promise(resolve => setTimeout(resolve, 20));
  assert.strictEqual(document.getText(), content);
  return document;
}

/** The quick fixes for one of our diagnostics, from the open document */
async function fixes(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): Promise<vscode.CodeAction[]> {
  return new DependencyFixes().provideCodeActions(document, diagnostic.range,
    { diagnostics: [diagnostic], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined });
}


suite('Check dependencies', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await LocalSourceList.load_source_list();
  });

  teardown(async () => {
    sinon.restore();
    await show(undefined);
    // Quick fixes leave the document unsaved: the next test writes the file
    for (const document of vscode.workspace.textDocuments.filter(doc => doc.isDirty))
      assert.ok(await document.save(), `${document.uri.fsPath} not saved`);
    DependencyCheck['collection']?.clear();
  });


  test('a correct list has no problems', async () => {
    await write_dependencies({ [HELLO]: [] });
    assert.deepStrictEqual(await DependencyCheck.run(), []);
    assert.strictEqual(diagnostics().length, 0);
  });


  test('hidden with Filter diagnostics: checked and counted, but not shown', async () => {
    await write_dependencies({ [HELLO]: ['prouzalib/qrpglesrc/gone.rpgle.cpy'] });
    await show({ dependencyCheck: false });
    assert.deepStrictEqual((await DependencyCheck.run()).map(f => f.code), ['missing-dependency']);
    assert.strictEqual(DependencyCheck.found_count(), 1);
    assert.strictEqual(diagnostics().length, 0);

    await show(undefined);
    await DependencyCheck.run();
    assert.strictEqual(diagnostics().length, 1);
  });


  test('a deleted source: error on its entry, the quick fix removes it', async () => {
    await fse.outputFile(file('src/prouzalib/qrpglesrc/gone.rpgle.cpy'), '');
    await write_dependencies({ [HELLO]: ['prouzalib/qrpglesrc/gone.rpgle.cpy'] });
    await LocalSourceList.load_source_list();
    assert.deepStrictEqual(await DependencyCheck.run(), []);

    await fse.remove(file('src/prouzalib/qrpglesrc/gone.rpgle.cpy'));
    await LocalSourceList.load_source_list();
    const findings = await DependencyCheck.run();
    assert.deepStrictEqual(findings.map(f => f.code), ['missing-dependency']);

    const [diagnostic] = diagnostics();
    assert.strictEqual(diagnostic.severity, vscode.DiagnosticSeverity.Error);
    assert.strictEqual(diagnostic.code, 'missing-dependency');
    const document = await open_dependencies();
    assert.strictEqual(document.getText(diagnostic.range), '"prouzalib/qrpglesrc/gone.rpgle.cpy"');

    const actions = await fixes(document, diagnostic);
    const remove = actions.find(action => action.title.includes('prouzalib/qrpglesrc/gone.rpgle.cpy'));
    assert.ok(remove?.edit, actions.map(action => action.title).join(', '));
    assert.ok(await vscode.workspace.applyEdit(remove.edit));
    assert.deepStrictEqual(JSON.parse(document.getText()), { [HELLO]: [] });

    // The check reads the open document, also before it is saved
    assert.deepStrictEqual(await DependencyCheck.run(), []);
  });


  test('a source moved to another library: Replace with is offered', async () => {
    await write_dependencies({ 'oldlib/qrpglesrc/hello.rpgle.pgm': [] });
    const findings = await DependencyCheck.run();
    assert.deepStrictEqual(findings.map(f => [f.code, f.replacements]), [['missing-object', [HELLO]]]);

    const document = await open_dependencies();
    const actions = await fixes(document, diagnostics()[0]);
    const replace = actions.find(action => action.isPreferred);
    assert.ok(replace?.edit, actions.map(action => action.title).join(', '));
    assert.ok(replace.title.includes(HELLO));
    assert.ok(await vscode.workspace.applyEdit(replace.edit));
    assert.deepStrictEqual(JSON.parse(document.getText()), { [HELLO]: [] });
  });


  test('a cycle: one error, with the other members as related information', async () => {
    const other = 'prouzalib/qrpglesrc/other.rpgle.srvpgm';
    await fse.outputFile(file(`src/${other}`), '');
    await LocalSourceList.load_source_list();
    await write_dependencies({ [HELLO]: [other], [other]: [HELLO] });

    await DependencyCheck.run();
    const [diagnostic] = diagnostics();
    assert.strictEqual(diagnostic.code, 'cycle');
    assert.ok(diagnostic.message.includes(`${HELLO} → ${other} → ${HELLO}`), diagnostic.message);
    assert.strictEqual(diagnostic.relatedInformation?.length, 1);
  });


  test('the command says when there is nothing to fix', async () => {
    await write_dependencies({});
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    await DependencyCheck.check_command();
    assert.ok(info.calledOnce);
    assert.ok(String(info.firstCall.args[0]).includes('dependency.json'));
  });


  test('after Preview build: a warning when there are errors, nothing otherwise', async () => {
    const warning = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
    await write_dependencies({ [HELLO]: [] });
    await DependencyCheck.after_preview();
    assert.ok(warning.notCalled);

    await write_dependencies({ [HELLO]: ['prouzalib/qrpglesrc/gone.rpgle.cpy'] });
    await DependencyCheck.after_preview();
    assert.ok(warning.calledOnce);
  });


  test('a broken file has no findings (VS Code shows the JSON error)', async () => {
    await fse.writeFile(file(DEPENDENCIES), '{ "a": [');
    assert.deepStrictEqual(await DependencyCheck.run(), []);
    assert.strictEqual(diagnostics().length, 0);
  });
});

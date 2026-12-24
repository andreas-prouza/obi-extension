import assert from 'assert';
import * as path from 'path';
import * as fse from 'fs-extra';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { DependencyDetection, DetectedChanges } from '../../extension/obi/DependencyDetection';
import { DependencyList } from '../../extension/obi/Dependency';
import { LocalSourceList } from '../../extension/utilities/LocalSourceList';
import { Workspace } from '../../extension/utilities/Workspace';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { Constants } from '../../shared/Constants';
import { SourceProposals } from '../../extension/obi/dependency_scan/copybooks';
import { reset_workspace } from './workspace_fixture';


const ORDER = 'prouzalib/qrpglesrc/order.rpgle.pgm';
const UTILS = 'prouzalib/qrpglesrc/utils_h.rpgle.cpy';

const file = (relative: string) => path.join(Workspace.get_workspace(), relative);
const show = (value: unknown) => vscode.workspace.getConfiguration('obi').update('diagnostics.show', value, vscode.ConfigurationTarget.Global);
const source_file = (source: string) => path.join(DirTool.get_local_source_dir(), source);

function diagnostics(uri: vscode.Uri): readonly vscode.Diagnostic[] {
  return DependencyDetection['collection']?.get(uri) ?? [];
}

async function open_order(): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(source_file(ORDER));
  await DependencyDetection.check_document(document);
  return document;
}


suite('Detect dependencies', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    await fse.outputFile(source_file(UTILS), 'dcl-c X 1;\n');
    await fse.outputFile(source_file(ORDER), '**free\n/copy qrpglesrc,utils_h\n/copy qrpglesrc,not_there\n/copy QSYSINC/QRPGLESRC,QUSEC\n');
    await LocalSourceList.load_source_list();
    await DependencyList.load_dependencies();
  });

  teardown(async () => {
    sinon.restore();
    DependencyDetection['collection']?.clear();
    await show(undefined);
  });


  test('hidden with Filter diagnostics: found and counted, but not shown', async () => {
    await show({ dependencyDetection: false });
    const document = await open_order();
    assert.deepStrictEqual(diagnostics(document.uri), []);
    assert.ok(DependencyDetection.found_count() >= 2, 'the missing copybook and the unknown one');

    await show(undefined);
    await DependencyDetection.check_document(document);
    assert.deepStrictEqual(diagnostics(document.uri).map(d => d.code).sort(), ['copybook-not-found', 'not-in-dependencies']);
  });


  test('the editor shows a missing copybook; Add to dependency.json writes it', async () => {
    const document = await open_order();
    const shown = diagnostics(document.uri);
    const missing = shown.filter(d => d.code === 'not-in-dependencies');
    assert.strictEqual(missing.length, 1);
    assert.strictEqual(missing[0].severity, vscode.DiagnosticSeverity.Information);
    assert.strictEqual(document.getText(missing[0].range), 'qrpglesrc,utils_h');
    // Not in the source folder: a hint; QSYSINC: nothing
    assert.deepStrictEqual(shown.filter(d => d.code === 'copybook-not-found').map(d => [document.getText(d.range), d.severity]), [['qrpglesrc,not_there', vscode.DiagnosticSeverity.Hint]]);

    const fixes = DependencyDetection.fixes(document, missing);
    const add = fixes.find(fix => fix.isPreferred);
    assert.ok(add?.command, fixes.map(fix => fix.title).join(', '));
    assert.deepStrictEqual(add.command.arguments, [{ add: [[ORDER, UTILS]] }]);
    assert.ok(await DependencyDetection.apply(add.command.arguments[0] as DetectedChanges));

    assert.deepStrictEqual(fse.readJsonSync(file(Constants.DEPENDENCY_LIST)), { [ORDER]: [UTILS] });
    await DependencyDetection.check_document(document);
    assert.strictEqual(diagnostics(document.uri).filter(d => d.code === 'not-in-dependencies').length, 0);
  });


  test('a rejected proposal goes to dependency-detect.toml and doesn\'t come back', async () => {
    const document = await open_order();
    const fixes = DependencyDetection.fixes(document, diagnostics(document.uri));
    const ignore = fixes.find(fix => !fix.isPreferred && fix.command?.arguments?.[0]?.ignore);
    assert.ok(ignore?.command, fixes.map(fix => fix.title).join(', '));
    assert.ok(await DependencyDetection.apply(ignore.command.arguments?.[0] as DetectedChanges));

    assert.deepStrictEqual(DirTool.get_toml(file(Constants.DEPENDENCY_DETECT_FILE))?.['ignore'], [`${ORDER} -> ${UTILS}`]);
    assert.deepStrictEqual(fse.readJsonSync(file(Constants.DEPENDENCY_LIST)), {});
    await DependencyDetection.check_document(document);
    assert.strictEqual(diagnostics(document.uri).filter(d => d.code === 'not-in-dependencies').length, 0);
  });


  test('excluded sources are not checked', async () => {
    await fse.writeFile(file(Constants.DEPENDENCY_DETECT_FILE), 'exclude-sources = [ "prouzalib/qrpglesrc/order.*" ]\n');
    const document = await open_order();
    assert.strictEqual(diagnostics(document.uri).length, 0);
  });


  test('the command on a folder proposes the additions and the copybooks not found; apply writes the picked ones', async () => {
    const unused = 'prouzalib/qrpglesrc/old_h.rpgle.cpy';
    await fse.writeJson(file(Constants.DEPENDENCY_LIST), { [ORDER]: [unused] });
    await DependencyList.load_dependencies();

    const pick = sinon.stub(DependencyDetection as unknown as { pick: (proposals: SourceProposals[], checked: number) => Promise<void> }, 'pick').resolves();
    await DependencyDetection.detect_command(['prouzalib/qrpglesrc']);
    assert.ok(pick.calledOnce);
    const [proposals, checked] = pick.firstCall.args;
    // hello.rpgle.pgm, order.rpgle.pgm and the copybook
    assert.strictEqual(checked, 3);
    assert.deepStrictEqual(proposals.map(p => [p.source, p.additions.map(a => a.candidates), p.not_found]), [[ORDER, [[UTILS]], [unused]]]);

    assert.ok(await DependencyDetection.apply({ add: [[ORDER, UTILS]], remove: [[ORDER, unused]] }));
    assert.deepStrictEqual(fse.readJsonSync(file(Constants.DEPENDENCY_LIST)), { [ORDER]: [UTILS] });
  });


  test('nothing to propose: a message, no list', async () => {
    await fse.writeJson(file(Constants.DEPENDENCY_LIST), { [ORDER]: [UTILS] });
    await DependencyList.load_dependencies();
    const pick = sinon.stub(DependencyDetection as unknown as { pick: () => Promise<void> }, 'pick').resolves();
    const info = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    await DependencyDetection.detect_command([ORDER]);
    assert.ok(pick.notCalled);
    assert.ok(String(info.firstCall?.args[0]).includes('1'), String(info.firstCall?.args[0]));
  });


  test('wrong arguments of the quick fix command change nothing', async () => {
    assert.ok(await DependencyDetection.apply({ add: [['only one'] as unknown as [string, string]] }));
    assert.deepStrictEqual(fse.readJsonSync(file(Constants.DEPENDENCY_LIST)), {});
  });
});

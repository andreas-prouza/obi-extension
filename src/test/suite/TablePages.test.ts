import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { AppConfig } from '../../extension/config/AppConfig';
import { DirTool } from '../../extension/utilities/DirTool';
import { LocalSourceList } from '../../extension/utilities/LocalSourceList';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { OBISourceDependency } from '../../webview/controller/OBISourceDependency';
import { SourceInfos } from '../../webview/source_list/SourceInfos';
import { SourceList } from '../../webview/source_list/SourceList';
import { ask_page, wait_for } from './page_fixture';
import { reset_workspace } from './workspace_fixture';


const EXTENSION = vscode.Uri.file(Constants.EXTENSION_ROOT);
const context = { extensionUri: EXTENSION, subscriptions: [] } as unknown as vscode.ExtensionContext;
const infos_file = () => path.join(Workspace.get_workspace(), Constants.SOURCE_INFOS);

/** Helpers for the pages with bootstrap-table: what the table shows, and its controls */
const TABLE = `
  const column = name => [...document.querySelectorAll('#source_list thead th')].findIndex(th => th.dataset.field === name);
  const shown = name => [...document.querySelectorAll('#source_list tbody tr:not(.no-records-found)')]
    .map(row => row.cells[column(name)]).map(cell => cell.querySelector('input')?.value ?? cell.textContent.trim());
  const sort = name => click('#source_list th[data-field="' + name + '"] .sortable');
  const rows = () => document.querySelectorAll('#source_list tbody tr:not(.no-records-found)').length;
  // Filters react with a delay, and the table may replace the field meanwhile: enter the value until it is there
  const filter = (name, value, expected_rows) => until(() => {
    const field = document.querySelector('.bootstrap-table-filter-control-' + name);
    if (field.value !== value) {
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'keyup', { bubbles: true }));
    }
    return rows() === expected_rows;
  });
  const clear = () => {
    click('button[name="clearSearch"]');
    return until(() => rows() === 10);
  };
  // jQuery sets the table up a moment after the page is loaded
  await until(() => document.querySelector('.bootstrap-table') !== null);
`;


/** The pages with a library (bootstrap, bootstrap-table, tom-select), used in a real webview: also a check for their updates */
suite('Pages with tables and the source selection', () => {

  setup(async () => {
    await reset_workspace();
    AppConfig.reset();
    // m01 … m12 in one file, one more in another (its path is the last one, its name the first); hello is part of the test project
    const add = (file: string, member: string) => {
      const target = path.join(DirTool.get_local_source_dir(), 'prouzalib', file, member);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, '**free');
    };
    for (let i = 1; i <= 12; i++)
      add('qrpglesrc', `m${String(i).padStart(2, '0')}.rpgle.pgm`);
    add('qsqlsrc', 'customers.sqltable.file');
    fs.writeFileSync(infos_file(), JSON.stringify({ 'prouzalib/qrpglesrc/m02.rpgle.pgm': { description: 'Print <orders> & "more"' } }));
    await LocalSourceList.load_source_list();
    await LocalSourceList.load_source_infos();
  });

  teardown(async () => {
    SourceList.currentPanel?.dispose();
    SourceInfos.currentPanel?.dispose();
    OBISourceDependency.currentPanel?.dispose();
    sinon.restore();
    await reset_workspace();
    AppConfig.reset();
    await LocalSourceList.load_source_list();
    await LocalSourceList.load_source_infos();
  });


  test('source filter view: sort, filter, clear, next page, page size and hidden columns', async function () {
    this.timeout(30000);
    await SourceList.render(EXTENSION, Workspace.get_workspace_uri(), 'All sources.json');
    const result = await ask_page<Record<string, string[] | boolean>>(SourceList.currentPanel!['_panel'].webview, `${TABLE}
      const result = {};
      sort('source-member');
      result.ascending = shown('source-member');
      sort('source-member');
      result.descending = shown('source-member');
      sort('source-member');

      await filter('source-member', 'M1', 3);
      result.member_filter = shown('source-member');
      await filter('source-member', 'vscode', 0);
      result.link_target = shown('source-member');
      await clear();
      result.cleared = shown('source-member');
      await filter('source-file', 'qsqlsrc', 1);
      result.file_filter = shown('source-member');
      await clear();

      sort('source-member');
      [...document.querySelectorAll('.page-item .page-link')].find(link => link.textContent.trim() === '2').click();
      result.page_2 = shown('source-member');

      const menu = document.querySelector('.fixed-table-toolbar .columns .dropdown-menu');
      click('.fixed-table-toolbar .columns .dropdown-toggle');
      result.menu_open = menu.classList.contains('show') && getComputedStyle(menu).display !== 'none';
      menu.querySelector('input[data-field="description"]').click();
      result.fields = [...document.querySelectorAll('#source_list thead th')].map(th => th.dataset.field);

      click('.page-list .dropdown-toggle');
      [...document.querySelectorAll('.page-list .dropdown-item')].at(-1).click();
      result.largest_page = shown('source-member');
      result.icons = document.querySelector('.fixed-table-toolbar .codicon-list-selection') !== null
        && document.querySelector('.fixed-table-toolbar .codicon-clear-all') !== null;
      return result;
    `);

    const members = ['customers.sqltable.file', 'hello.rpgle.pgm', ...Array.from({ length: 12 }, (_, i) => `m${String(i + 1).padStart(2, '0')}.rpgle.pgm`)];
    assert.deepStrictEqual(result.ascending, members.slice(0, 10));
    assert.deepStrictEqual(result.descending, [...members].reverse().slice(0, 10));
    assert.deepStrictEqual([...result.member_filter as string[]].sort(), ['m10.rpgle.pgm', 'm11.rpgle.pgm', 'm12.rpgle.pgm'], 'upper and lower case');
    assert.deepStrictEqual(result.link_target, [], 'the target of the link is not searched');
    assert.strictEqual((result.cleared as string[]).length, 10);
    assert.deepStrictEqual(result.file_filter, ['customers.sqltable.file']);
    assert.strictEqual((result.page_2 as string[]).length, 4);
    assert.strictEqual(result.menu_open, true);
    assert.deepStrictEqual(result.fields, ['source-lib', 'source-file', 'source-member']);
    assert.strictEqual((result.largest_page as string[]).length, 14);
    assert.strictEqual(result.icons, true, 'codicons in the buttons');
  });


  test('source infos: an entered description is saved and still there after sorting', async function () {
    this.timeout(30000);
    await SourceInfos.render(context, true);
    const result = await ask_page<Record<string, string[]>>(SourceInfos.currentPanel!['_panel'].webview, `${TABLE}
      const result = {};
      await filter('description', 'orders', 1);
      result.filtered = shown('description');
      await clear();

      const field = document.querySelector('.source_description[data-member="m03.rpgle.pgm"]');
      field.focus();
      field.value = 'New "text" <b>';
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      sort('member');
      result.by_member = shown('description').slice(0, 5);
      sort('description');
      sort('description');
      result.by_description = shown('description').slice(0, 3);
      return result;
    `);

    assert.deepStrictEqual(result.filtered, ['Print <orders> & "more"']);
    assert.deepStrictEqual(result.by_member, ['', '', '', 'Print <orders> & "more"', 'New "text" <b>']);
    assert.deepStrictEqual(result.by_description, ['Print <orders> & "more"', 'New "text" <b>', '']);
    const description = () => DirTool.read_json_strict<Record<string, { description: string }>>(infos_file())?.['prouzalib/qrpglesrc/m03.rpgle.pgm']?.description;
    assert.ok(await wait_for(() => description() === 'New "text" <b>'), 'saved');
  });


  test('source selection: search and choose a source, also one that is not in the list', async function () {
    this.timeout(30000);
    await OBISourceDependency.render(context, EXTENSION, 'prouzalib/qrpglesrc/hello.rpgle.pgm');
    const result = await ask_page<Record<string, string | string[] | boolean>>(OBISourceDependency.currentPanel!['_panel'].webview, `
      const result = {};
      const select = document.getElementById('source_list_1');
      const search = async text => {
        const field = document.querySelector('.ts-wrapper .ts-control input');
        field.focus();
        field.value = text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        await until(() => document.querySelector('.ts-dropdown .create')?.textContent.includes(text));
        return [...document.querySelectorAll('.ts-dropdown .option')].map(option => option.textContent);
      };
      result.found = await search('customers');
      const place = document.querySelector('.ts-dropdown .option').getBoundingClientRect();
      result.visible = document.elementFromPoint(place.x + 5, place.y + place.height / 2)?.closest('.option') !== null;
      click('.ts-dropdown .option');
      result.chosen = select.value;
      await search('otherlib/file/new.rpgle.pgm');
      click('.ts-dropdown .create');
      result.created = select.value;
      return result;
    `);

    assert.deepStrictEqual(result.found, ['prouzalib/qsqlsrc/customers.sqltable.file']);
    assert.strictEqual(result.visible, true, 'the suggestions are not cut off');
    assert.strictEqual(result.chosen, 'prouzalib/qsqlsrc/customers.sqltable.file');
    assert.strictEqual(result.created, 'otherlib/file/new.rpgle.pgm');
  });
});

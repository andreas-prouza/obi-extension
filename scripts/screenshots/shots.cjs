// Runs inside VS Code (as the extension tests of run.mjs): brings the sample project into each state and saves the
// whole window as raw/<name>.png. run.mjs cuts the images of the documentation out of them (crops.mjs).
// OBI_SHOTS_DEBUG: any value also saves the side bar layout steps (layout-<n>.png); 'layout' stops after the layout,
// 'wait' waits 15 minutes before it, so you can try mouse.py on the display that run.mjs prints.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

const raw = process.env.OBI_SHOTS_RAW;
const workspace = process.env.OBI_SHOTS_WORKSPACE;
const debug = process.env.OBI_SHOTS_DEBUG;
const only = (process.env.OBI_SHOTS_ONLY || '').split(',').filter(Boolean);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const exec = (command, ...args) => vscode.commands.executeCommand(command, ...args);

/** Window size in screen pixels (the screen of Xvfb is 3200x2400; VS Code runs with scale factor 2) */
const WIDTH = 3000;
const HEIGHT = 2280;

/** Wanted borders between the views of the OBI side bar, top down (screen pixels): OBI Build | Source Filters |
 * Build Packages | Build History. The OBI Build view gets room for its last line (last build). */
const VIEW_BORDERS = [730, 1400, 1800];
/** Right edge of the side bar */
const SIDE_BAR_WIDTH = 800;
/** Colours of Dark Modern: line above a view header, border of the side bar, editor background */
const VIEW_BORDER = [43, 43, 43];
const SIDE_BAR_BORDER = [37, 37, 38];
const EDITOR = [31, 31, 31];

/** First button in the title of the OBI Build view (Reset compiled object list) */
const TOOLBAR_BUTTON = { x: 508, y: 152 };
/** "Compile settings" in the navigation of the configuration page */
const CONFIG_COMPILE_SETTINGS = { x: 970, y: 418 };

const mouse = (...args) => execFileSync('python3', [path.join(__dirname, 'mouse.py'), ...args.map(value => String(typeof value === 'number' ? Math.round(value) : value))]);

const source_uri = name => vscode.Uri.file(path.join(workspace, 'src/prouzalib', name));
const LOGGER = 'qrpglesrc/logger.sqlrpgle.srvpgm';


async function capture(name) {
  if (only.length > 0 && !only.includes(name))
    return;
  await exec('notifications.clearAll');
  await sleep(700);
  execFileSync('import', ['-window', 'root', '-crop', `${WIDTH}x${HEIGHT}+0+0`, '+repage', path.join(raw, `${name}.png`)]);
}

/** The window as raw RGB pixels */
function screen_pixels() {
  return execFileSync('import', ['-window', 'root', '-crop', `${WIDTH}x${HEIGHT}+0+0`, '+repage', '-depth', '8', 'rgb:-'],
    { maxBuffer: 64 * 1024 * 1024 });
}

/** Whether the pixels of a line (start, then every step bytes, count pixels) all have the colour */
function is_line(pixels, colour, start, step, count = 1) {
  for (let i = 0; i < count; i++) {
    const at = start + i * step;
    if (pixels[at] !== colour[0] || pixels[at + 1] !== colour[1] || pixels[at + 2] !== colour[2])
      return false;
  }
  return true;
}

/** Middle of each run of neighbouring lines that are borders */
function runs(hits) {
  const found = [];
  for (const [n, hit] of hits.entries()) {
    if (hit && (n === 0 || !hits[n - 1]))
      found.push([n, n]);
    else if (hit)
      found[found.length - 1][1] = n;
  }
  return found.map(([first, last]) => Math.round((first + last) / 2));
}

/** x of the border between side bar and editor: a column in border colour from the title bar to the status bar, with
 * the editor right of it */
function side_bar_border(pixels) {
  const hits = Array.from({ length: WIDTH / 2 }, (_, x) => x > 150 && is_line(pixels, SIDE_BAR_BORDER, (100 * WIDTH + x) * 3, WIDTH * 3, HEIGHT - 200));
  return runs(hits).find(x => is_line(pixels, EDITOR, (1000 * WIDTH + x + 3) * 3, 3));
}

/** y of the borders between the views of the side bar: rows that are border colour across the side bar */
function view_borders(pixels, right) {
  return runs(Array.from({ length: HEIGHT }, (_, y) => is_line(pixels, VIEW_BORDER, (y * WIDTH + 150) * 3, 3, right - 200)));
}

/** Sets the width of the side bar and the heights of its views (no command does): drags the sashes on the borders */
async function layout_side_bar() {
  const right = side_bar_border(screen_pixels());
  if (right === undefined)
    throw new Error('side bar: no border to the editor');
  // Its sash lies left of the border line
  mouse('drag', right - 3, 1000, SIDE_BAR_WIDTH - 3, 1000);
  mouse('move', WIDTH - 10, HEIGHT - 300);
  await sleep(800);
  const width = side_bar_border(screen_pixels()) ?? right;
  const borders = () => view_borders(screen_pixels(), width);
  for (let pass = 0; pass < 3; pass++) {
    const now = borders();
    if (now.length !== VIEW_BORDERS.length)
      throw new Error(`side bar: ${now.length} view borders instead of ${VIEW_BORDERS.length} (${now})`);
    if (now.every((y, n) => Math.abs(y - VIEW_BORDERS[n]) < 8))
      return;
    for (let n = VIEW_BORDERS.length - 1; n >= 0; n--) {
      mouse('drag', width / 2, borders()[n], width / 2, VIEW_BORDERS[n]);
      mouse('move', WIDTH - 10, HEIGHT - 300);
      await sleep(800);
    }
    if (debug)
      await capture(`layout-${pass + 1}`);
  }
}

async function open(name) {
  await vscode.window.showTextDocument(source_uri(name), { preview: false });
}

async function show_obi() {
  await exec('workbench.view.extension.obi-bar');
  await sleep(1500);
}

async function close_editors() {
  await exec('workbench.action.closeAllEditors');
  await sleep(500);
}

async function until(condition, what, ms = 30_000) {
  for (let waited = 0; !condition(); waited += 250) {
    if (waited > ms)
      throw new Error(`timeout: ${what}`);
    await sleep(250);
  }
}


/** Expands the filter "logger" (the second one) with its library and source files, with the keyboard commands of lists */
async function expand_logger_filter() {
  await exec('obi.source-filter.focus');
  await exec('list.focusFirst');
  // logger → prouzalib → qcpysrc → (member) → qrpglesrc → (member) → qsqlsrc
  for (const step of ['down', 'expand', 'down', 'expand', 'down', 'expand', 'down', 'down', 'expand', 'down', 'down', 'expand']) {
    await exec(step === 'down' ? 'list.focusDown' : 'list.expand');
    await sleep(step === 'expand' ? 700 : 150);
  }
}


/** The result of a run: everything built, except testsqlerr, whose compile failed; the level after it isn't reached */
function simulate_run(file) {
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  let clock = Date.now() - 3 * 60 * 1000;
  // Local time without zone, as the backend writes it
  const stamp = () => new Date(clock - new Date(clock).getTimezoneOffset() * 60_000).toISOString().replace('Z', '');
  let stopped = false;
  for (const level of list.compiles) {
    for (const source of level.sources) {
      let status = stopped ? 'new' : 'success';
      for (const [n, cmd] of source.cmds.entries()) {
        if (status !== 'success') {
          cmd.status = 'new';
          continue;
        }
        cmd.started = stamp();
        clock += 4000 + n * 3000;
        cmd.updated = stamp();
        if (source.source.endsWith('testsqlerr.sqlrpgle.pgm') && n === 1) {
          status = cmd.status = 'failed';
          cmd['exit-code'] = '1';
          cmd.stderr = 'CPF0001: Error found on CRTSQLRPGI command.';
          cmd.joblog = 'SQL0206 Column or global variable TEXT not found.\nSQL7032 SQL package TESTSQLERR in PROUZALIB not created.';
          continue;
        }
        cmd.status = 'success';
        cmd['exit-code'] = '0';
        cmd.joblog = 'CPC2206 Ownership of object changed.';
      }
      source.status = status;
    }
    if (level.sources.some(source => source.status === 'failed'))
      stopped = true;
  }
  fs.writeFileSync(file, JSON.stringify(list, null, 2));
}


exports.run = async function () {
  execFileSync('python3', [path.join(__dirname, 'resize-window.py'), String(WIDTH), String(HEIGHT)]);
  await vscode.extensions.getExtension('andreas-prouza.obi').activate();
  await sleep(5000);

  await show_obi();
  await sleep(1000);
  if (debug === 'wait')
    await sleep(15 * 60 * 1000);
  if (debug)
    await capture('layout-0');
  await layout_side_bar();
  if (debug === 'layout')
    return;

  // After Initialize: the Build view, the source filters and a source
  await open('qrpglesrc/hello.rpgle.pgm');
  await sleep(2500);
  await capture('after-init');
  await close_editors();

  // Explorer with the build state, and the CodeLens of a changed source
  await open(LOGGER);
  await exec('workbench.view.explorer');
  await exec('revealInExplorer', source_uri(LOGGER));
  await exec('revealInExplorer', source_uri('qrpglesrc/testsqlerr.sqlrpgle.pgm'));
  await exec('workbench.action.focusActiveEditorGroup');
  await sleep(4000);
  await capture('explorer-codelens');

  // Preview build of all changes
  await show_obi();
  const compile_list = path.join(workspace, '.obi/build-output/compile-list.json');
  await exec('obi.show_changes');
  await until(() => fs.existsSync(compile_list), 'build list');
  await sleep(5000);
  await capture('preview');

  // The same list after a build with a failed source
  simulate_run(compile_list);
  await sleep(1500);
  await exec('obi.open_build_summary');
  await sleep(4000);
  await capture('summary');
  await close_editors();

  await exec('obi.dependency.show-graph', source_uri(LOGGER));
  await sleep(4000);
  await capture('graph');
  await close_editors();

  await exec('obi.source.maintain-source-dependency', source_uri(LOGGER));
  await sleep(3500);
  await capture('dependency-editor');
  await close_editors();

  await exec('obi.build-history.statistics');
  await sleep(4000);
  await capture('statistics');
  await close_editors();

  // The source filter "logger" expanded down to its members
  await show_obi();
  await expand_logger_filter();
  await open(LOGGER);
  await sleep(2000);
  await exec('obi.source-filter.edit-config', { source_list: 'logger.json' });
  await sleep(3500);
  await capture('filter-config');
  await close_editors();

  await exec('obi.source-filter.show-view', { source_list: 'logger.json' });
  await sleep(3500);
  await capture('filter-table');
  await close_editors();

  await exec('obi.source-filter.maintain-source-infos');
  await sleep(3500);
  await capture('source-infos');
  await close_editors();

  // Quick search: searches names and descriptions
  exec('obi.source-quick-search');
  await sleep(2000);
  mouse('type', 'log');
  await sleep(1500);
  await capture('quick-search');
  await exec('workbench.action.closeQuickOpen');

  // Tooltip of the first button in the title of the OBI Build view
  mouse('move', TOOLBAR_BUTTON.x, TOOLBAR_BUTTON.y);
  await sleep(2500);
  await capture('toolbar-tooltip');
  mouse('move', WIDTH - 10, HEIGHT - 300);

  await exec('obi.controller.config');
  await sleep(4000);
  await capture('config');
  mouse('click', CONFIG_COMPILE_SETTINGS.x, CONFIG_COMPILE_SETTINGS.y);
  mouse('move', WIDTH - 10, HEIGHT - 300);
  await sleep(2000);
  await capture('config-compile');
  mouse('scroll', 2000, 1500, 7);
  mouse('move', WIDTH - 10, HEIGHT - 300);
  await sleep(1500);
  await capture('config-languages');
  await close_editors();
};

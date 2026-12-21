// Screenshots of the documentation (asserts/img/ext), taken in a real VS Code with a sample project.
// See README.md in this folder.

import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { runTests } from '@vscode/test-electron';
import { create_build_history, create_sample_project } from './sample-project.mjs';
import { CROPS } from './crops.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const out = path.resolve(option('--out', path.join(repo, 'asserts/img/ext')));
const only = option('--only', '');
const crop_only = option('--crop', '');

/** Screen of Xvfb in pixels. VS Code runs with scale factor 2, so it sees 1600x1200. */
const SCREEN = '3200x2400';


/** Cuts the images of the documentation out of the raw captures (whole window) */
function crop(raw) {
  for (const [name, { from, geometry, width }] of Object.entries(CROPS)) {
    const source = path.join(raw, `${from}.png`);
    if (!fs.existsSync(source))
      continue;
    const target = path.join(out, `${name}.png`);
    execFileSync('magick', [source, '-crop', geometry, '+repage', ...(width ? ['-resize', `${width}x`] : []), '-strip', target]);
    console.log(`${path.relative(repo, target)}  (${geometry} of ${from})`);
  }
}


/** Starts Xvfb on a free display. Its RandR monitor gets the whole screen (-crtcs): by default it is 1280x1024, and
 * VS Code would take mouse input only there. */
async function start_xvfb() {
  const xvfb = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', `${SCREEN}x24`, '-crtcs', `1@${SCREEN}`, '-nolisten', 'tcp'],
    { stdio: ['ignore', 'pipe', 'ignore'] });
  const display = await new Promise((resolve, reject) => {
    xvfb.on('error', reject);
    xvfb.stdout.once('data', data => resolve(`:${String(data).trim()}`));
  });
  return { display, stop: () => xvfb.kill() };
}


async function take_screenshots() {
  // Started from a VS Code terminal: these variables would make the instance run as Node or talk to that VS Code
  for (const key of Object.keys(process.env)) {
    if (key === 'ELECTRON_RUN_AS_NODE' || key === 'WAYLAND_DISPLAY' || key.startsWith('VSCODE_') && key !== 'VSCODE_TEST_VERSION')
      delete process.env[key];
  }
  process.env.XDG_SESSION_TYPE = 'x11';

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'obi-shots-'));
  const workspace = path.join(temp, 'my-erp');
  const user_data = path.join(temp, 'user');
  const extensions = path.join(temp, 'extensions');
  const raw = path.join(temp, 'raw');
  for (const dir of [workspace, path.join(user_data, 'User'), extensions, raw])
    fs.mkdirSync(dir, { recursive: true });

  create_sample_project(workspace, path.join(repo, 'obi-media'));
  create_build_history(workspace);

  // A quiet VS Code: Dark Modern, no welcome page, no chat, no minimap, English
  fs.writeFileSync(path.join(user_data, 'User/settings.json'), JSON.stringify({
    'workbench.colorTheme': 'Default Dark Modern',
    'workbench.startupEditor': 'none',
    'workbench.tips.enabled': false,
    'workbench.enableExperiments': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'workbench.layoutControl.enabled': false,
    'window.titleBarStyle': 'custom',
    'window.commandCenter': false,
    'chat.disableAIFeatures': true,
    'chat.commandCenter.enabled': false,
    'editor.minimap.enabled': false,
    'editor.fontSize': 13,
    'git.openRepositoryInParentFolders': 'never',
    'update.mode': 'none',
    'telemetry.telemetryLevel': 'off',
    'extensions.ignoreRecommendations': true,
    'security.workspace.trust.enabled': false,
    'obi.backend.autoUpdateLocal': false,
    'obi.buildHistory.maxBuilds': 100,
  }, null, 2));
  fs.writeFileSync(path.join(user_data, 'User/locale.json'), JSON.stringify({ locale: 'en' }));

  const xvfb = await start_xvfb();
  process.env.DISPLAY = xvfb.display;
  if (process.env.OBI_SHOTS_DEBUG)
    console.log(`DISPLAY=${xvfb.display}`);
  try {
    await runTests({
      extensionDevelopmentPath: repo,
      extensionTestsPath: path.join(here, 'shots.cjs'),
      // An empty extensions folder instead of --disable-extensions, which shows a notification
      launchArgs: [workspace, `--extensions-dir=${extensions}`, `--user-data-dir=${user_data}`, '--force-device-scale-factor=2', '--locale=en'],
      version: process.env.VSCODE_TEST_VERSION,
      extensionTestsEnv: { OBI_SHOTS_DEBUG: process.env.OBI_SHOTS_DEBUG ?? '', OBI_SHOTS_RAW: raw, OBI_SHOTS_ONLY: only, OBI_SHOTS_WORKSPACE: workspace },
    });
    crop(raw);
  }
  finally {
    xvfb.stop();
    if (args.includes('--keep'))
      console.log(`Kept ${temp} (raw captures: ${raw})`);
    else
      fs.rmSync(temp, { recursive: true, force: true });
  }
}


fs.mkdirSync(out, { recursive: true });
try {
  if (crop_only)
    crop(path.resolve(crop_only));
  else
    await take_screenshots();
}
catch (e) {
  console.error('Screenshots failed', e);
  process.exitCode = 1;
}

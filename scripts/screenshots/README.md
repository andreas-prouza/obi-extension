# Screenshots of the documentation

`run.mjs` takes the screenshots in `asserts/img/ext` in a real VS Code, with a sample project and a build history it creates itself. Run it after a change of the UI, then check the diff of the images.

```sh
npm run compile
node scripts/screenshots/run.mjs
```

It takes about two minutes. Linux only; it needs `Xvfb`, ImageMagick (`import`, `magick`), `python3` with libX11 and libXtst (no Python packages), and `git`. VS Code is downloaded into `.vscode-test` like for the tests; `VSCODE_TEST_VERSION=1.150.0` reuses a cached version.

| Option | |
|---|---|
| `--only after-init,summary` | Save only these captures (all steps still run) |
| `--keep` | Keep the temp folder with the sample project and the raw captures; the last line names it |
| `--crop <raw folder>` | Only cut the images out of kept raw captures, without starting VS Code |
| `--out <folder>` | Write the images there instead of `asserts/img/ext` |

## How it works

| File | |
|---|---|
| `run.mjs` | Creates the sample project, starts its own Xvfb (3200x2400) and VS Code (scale factor 2, Dark Modern, English, no other extensions), then cuts the images |
| `sample-project.mjs` | The sample project `my-erp`: config from `obi-media`, short RPG/SQL/DDS/CL sources written here, dependencies, descriptions, a source filter, a build package, a git repository with one changed source, and a build history of 30 days |
| `shots.cjs` | Runs inside VS Code as its extension tests: sets the side bar layout, brings the project into each state with VS Code and OBI commands and saves the whole window as `raw/<name>.png` |
| `crops.mjs` | Which part of which capture becomes which image (screen pixels) |
| `mouse.py`, `resize-window.py` | Mouse and keyboard (XTest) and window size (Xlib), through ctypes |

The sources of the sample project are written for the screenshots: don't copy sources from other projects into it (licence).

Without a window manager, some things need care:

* Xvfb is started with `-crtcs 1@3200x2400`. Otherwise its RandR monitor is 1280x1024, and VS Code takes mouse input only in that part of the window.
* No command sets the width of the side bar or the height of its views, so `shots.cjs` finds the borders in the capture (colours of Dark Modern) and drags them.
* Positions in webviews (`TOOLBAR_BUTTON`, `CONFIG_COMPILE_SETTINGS` in `shots.cjs`) and the crops are fixed pixels. After a layout change, run with `--keep`, look at the raw captures, adjust and run `--crop <raw folder>`.

`OBI_SHOTS_DEBUG=1` also saves the layout steps (`layout-<n>.png`); `OBI_SHOTS_DEBUG=wait` prints the display and waits 15 minutes before the layout, so you can try `DISPLAY=:<n> python3 mouse.py …` and `import -window root` by hand.

Not scripted: `concept.png`, `logo.png`, `welcome3.png`, `config-minimum.png` (incomplete configuration). The intro video in the README is separate too.

// Build state of the sources as file decorations: Explorer and Source filters (docs/features/explorer-build-decorations.md)

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfig } from '../../extension/config/AppConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import { DirTool } from '../../extension/utilities/DirTool';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { logger } from '../../extension/utilities/Logger';
import { Constants } from '../../shared/Constants';
import { DecorationState, LastResult, decoration_state } from '../../shared/BuildDecoration';
import { has_extension, md5_file } from '../../extension/obi/compile_list/modules/source_hashes';
import { BuildIndex } from '../build_history/BuildIndex';
import { last_results } from '../build_history/HistoryIndex';


interface FileHash {
  size: number;
  mtime_ms: number;
  md5: string;
}

/** Events of a burst (e.g. git checkout) are fired together */
const FIRE_DELAY_MS = 300;


export class BuildDecorations implements vscode.FileDecorationProvider {

  private static instance: BuildDecorations | undefined;

  private readonly emitter = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
  public readonly onDidChangeFileDecorations = this.emitter.event;

  /** Current hashes of the files asked for, valid while size and modification time stay */
  private readonly hashes = new Map<string, FileHash>();
  /** .obi/cache/source-hashes.json (of Preview build), read once: no hashing of files it knows unchanged */
  private hash_cache: Record<string, FileHash> | undefined;
  private built: Record<string, unknown> | undefined;
  private results: Map<string, LastResult> | undefined;
  private readonly queued = new Map<string, vscode.Uri>();
  private timer: ReturnType<typeof setTimeout> | undefined;


  public static init(context: vscode.ExtensionContext): void {
    const provider = new BuildDecorations();
    BuildDecorations.instance = provider;

    const source_dir = DirTool.get_local_source_dir();
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(source_dir), '**/*'));
    const changed = (uri: vscode.Uri) => provider.queue(uri);

    context.subscriptions.push(
      vscode.window.registerFileDecorationProvider(provider),
      provider.emitter,
      watcher,
      watcher.onDidCreate(changed),
      watcher.onDidChange(changed),
      watcher.onDidDelete(changed),
      // Unsaved → saved: the watcher fires too, but not for every file system
      vscode.workspace.onDidSaveTextDocument(document => changed(document.uri)),
      BuildIndex.on_changed(() => { provider.results = undefined; provider.refresh_all(); }),
      vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('obi.decorations.enabled')) provider.refresh_all(); }),
      { dispose: () => { provider.dispose(); BuildDecorations.instance = undefined; } },
    );
  }


  /** object-builds.json, the configuration or the source list changed: everything again */
  public static refresh(): void {
    const provider = BuildDecorations.instance;
    if (!provider)
      return;
    provider.built = undefined;
    provider.hash_cache = undefined;
    provider.refresh_all();
  }


  private refresh_all(): void {
    this.emitter.fire(undefined);
  }


  private queue(uri: vscode.Uri): void {
    this.queued.set(uri.toString(), uri);
    if (this.timer)
      return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const uris = [...this.queued.values()];
      this.queued.clear();
      this.emitter.fire(uris);
    }, FIRE_DELAY_MS);
  }


  private dispose(): void {
    if (this.timer)
      clearTimeout(this.timer);
    this.timer = undefined;
    this.queued.clear();
  }


  private built_hashes(): Record<string, unknown> {
    if (!this.built) {
      const file = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['compiled-object-list'] || Constants.COMPILED_OBJECT_LIST);
      const content: unknown = DirTool.file_exists(file) ? DirTool.get_json(file, false) : undefined;
      this.built = typeof content === 'object' && content !== null && !Array.isArray(content) ? content as Record<string, unknown> : {};
    }
    return this.built;
  }


  private last_results(): Map<string, LastResult> {
    this.results ??= last_results(BuildIndex.list(path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR)));
    return this.results;
  }


  private cached_hashes(): Record<string, FileHash> {
    if (!this.hash_cache) {
      try {
        const content = JSON.parse(fs.readFileSync(path.join(Workspace.get_workspace(), Constants.SOURCE_HASH_CACHE_FILE), 'utf8')) as { version?: unknown; entries?: unknown };
        this.hash_cache = content.version === 1 && typeof content.entries === 'object' && content.entries !== null ? content.entries as Record<string, FileHash> : {};
      }
      catch {
        this.hash_cache = {};
      }
    }
    return this.hash_cache;
  }


  /** MD5 of the file now: from memory or the hash cache while size and time match, otherwise read */
  private async current_hash(source: string, file: string): Promise<string | undefined> {
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(file);
    }
    catch {
      return undefined;
    }
    if (!stat.isFile())
      return undefined;
    const same = (entry: FileHash | undefined) => entry !== undefined && entry.size === stat.size && entry.mtime_ms === stat.mtimeMs;
    const known = [this.hashes.get(source), this.cached_hashes()[source]].find(same);
    if (known)
      return known.md5;
    const md5 = await md5_file(file);
    this.hashes.set(source, { size: stat.size, mtime_ms: stat.mtimeMs, md5 });
    return md5;
  }


  /** The source of a decorated file: in the source folder, with a type of supported-object-types */
  private static source_of(uri: vscode.Uri): string | undefined {
    if (uri.scheme !== 'file')
      return undefined;
    try {
      const source = DirTool.to_obi_source(uri.fsPath);
      return source && has_extension(source, AppConfig.get_app_config().general['supported-object-types'] ?? []) ? source : undefined;
    }
    catch {
      return undefined;   // no (valid) project
    }
  }


  public async provideFileDecoration(uri: vscode.Uri): Promise<vscode.FileDecoration | undefined> {
    if (!ExtensionSettings.decorations_enabled())
      return undefined;
    return BuildDecorations.decoration(await this.state(uri));
  }


  /** Build state of a source file; undefined if it isn't a source or nothing is to report */
  public async state(uri: vscode.Uri): Promise<DecorationState> {
    const source = BuildDecorations.source_of(uri);
    if (!source)
      return undefined;
    try {
      const built = this.built_hashes()[source];
      return decoration_state(await this.current_hash(source, uri.fsPath), typeof built === 'string' ? built : undefined, this.last_results().get(source));
    }
    catch (e: unknown) {
      logger.debug(`Build state of ${source}: ${e}`);
      return undefined;
    }
  }


  /** Build state of a source for other views (the dependency graph), with the provider of the Explorer */
  public static async state_of(uri: vscode.Uri): Promise<DecorationState> {
    return BuildDecorations.instance?.state(uri);
  }


  public static decoration(state: DecorationState): vscode.FileDecoration | undefined {
    if (!state)
      return undefined;
    let decoration: vscode.FileDecoration;
    switch (state.kind) {
      case 'failed':
        decoration = new vscode.FileDecoration('!', vscode.l10n.t('OBI: last build failed ({0})', state.time.toLocaleString()), new vscode.ThemeColor('obi.decoration.failed'));
        break;
      case 'new':
        decoration = new vscode.FileDecoration('B', vscode.l10n.t('OBI: new, not built yet'), new vscode.ThemeColor('obi.decoration.toBuild'));
        break;
      case 'changed':
        decoration = new vscode.FileDecoration('B', vscode.l10n.t('OBI: changed since the last build'), new vscode.ThemeColor('obi.decoration.toBuild'));
        break;
    }
    // Folders stay as they are: the git decorations remain readable
    decoration.propagate = false;
    return decoration;
  }
}

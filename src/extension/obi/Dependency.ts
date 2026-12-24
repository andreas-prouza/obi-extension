import path from "path";
import { AppConfig } from "../config/AppConfig";
import { Workspace } from "../utilities/Workspace";
import { DirTool } from "../utilities/DirTool";
import { logger } from "../utilities/Logger";


export class Dependencies { 
  [key: string]: string[];
}


export class DependencyList {

  private static dependency_list: Dependencies|undefined = undefined;
  private static loadPromise: Promise<void> | undefined = undefined;



  public static async get_dependencies(): Promise<Dependencies> {
    if (!DependencyList.dependency_list) {
      await DependencyList.load_dependencies();
    }
    return DependencyList.dependency_list || {};
  }



  public static async load_dependencies(): Promise<void> {

    if (DependencyList.loadPromise) {
      await DependencyList.loadPromise;
      return;
    }

    DependencyList.loadPromise = (async () => {
      try {
        const config = AppConfig.get_app_config();
        DependencyList.dependency_list = DirTool.get_json<Dependencies>(path.join(Workspace.get_workspace(), config.general['dependency-list'])) || {};
      } catch (error) {
        logger.error(`Error loading dependency list: ${error}`);
        DependencyList.dependency_list = {};
      } finally {
        DependencyList.loadPromise = undefined;
      }
    })();

    await DependencyList.loadPromise;
    // The loader runs synchronously: its finally ran before the promise was assigned above
    DependencyList.loadPromise = undefined;
  }




  /** The dependencies without waiting (e.g. while a page is rendered): the cache, or the file read now */
  public static get_dependencies_now(): Dependencies {
    if (!DependencyList.dependency_list) {
      try {
        DependencyList.dependency_list = DirTool.get_json<Dependencies>(path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['dependency-list'])) || {};
      }
      catch (error) {
        logger.warn(`Dependency list not readable: ${error}`);
        return {};
      }
    }
    return DependencyList.dependency_list || {};
  }



  private static file(): string {
    return path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['dependency-list']);
  }


  /**
   * Every change of dependency.json goes through here: `change` gets its current content, not the cache, which the file watcher reloads with a delay
   * (e.g. after a git pull). It changes that list and returns whether there is something to save. The cache follows
   * only after the file was written, so a failed save (it throws) leaves both as they were.
   */
  public static change(change: (dependency_list: Dependencies) => boolean): void {

    const content = DirTool.read_json_strict<Dependencies>(DependencyList.file());
    // An empty file and [] (created by old versions) are an empty list
    const dependency_list: Dependencies = content && !Array.isArray(content) ? content : {};

    if (change(dependency_list))
      DirTool.update_json(DependencyList.file(), dependency_list);
    DependencyList.dependency_list = dependency_list;
  }


  /** The entry a row of the dependency editor stands for. Type 1: `other` is a dependency of `source`; 2: the other way round */
  private static entry(source: string, type: number, other: string): { key: string; value: string } {
    return type == 1 ? { key: source, value: other } : { key: other, value: source };
  }


  /** Not written if the dependency is already listed */
  public static async add_dependency(source: string, type: number, new_source: string): Promise<void> {
    const { key, value } = DependencyList.entry(source, type, new_source);
    DependencyList.change(dependency_list => {
      if (dependency_list[key]?.includes(value))
        return false;
      dependency_list[key] = [...dependency_list[key] ?? [], value];
      return true;
    });
  }


  /** Not written if the dependency isn't listed */
  public static async delete_dependency(source: string, type: number, new_source: string): Promise<void> {
    const { key, value } = DependencyList.entry(source, type, new_source);
    DependencyList.change(dependency_list => {
      if (!dependency_list[key]?.includes(value))
        return false;
      dependency_list[key] = dependency_list[key].filter(dependency => dependency !== value);
      return true;
    });
  }


  /** Sources whose dependencies contain `source` */
  public static async dependents_of(source: string): Promise<string[]> {
    const dependency_list: Dependencies = await DependencyList.get_dependencies();
    return Object.entries(dependency_list).filter(([, dependencies]) => dependencies.includes(source)).map(([dependent]) => dependent);
  }


  /** A deleted source: its own entry and every reference to it are removed. Not written if it isn't in the list. */
  public static async remove_source(source: string): Promise<void> {
    DependencyList.change(dependency_list => {
      let changed = source in dependency_list;
      delete dependency_list[source];
      for (const [key, dependencies] of Object.entries(dependency_list)) {
        if (!dependencies.includes(source))
          continue;
        dependency_list[key] = dependencies.filter(dependency => dependency !== source);
        changed = true;
      }
      return changed;
    });
  }


  /**
   * Renamed sources (old → new name): their own entries (merged with an existing one of the new name) and every
   * reference to them. The order is kept. Written once for all of them; not written if none is in the list.
   */
  public static async rename_sources(names: ReadonlyMap<string, string>): Promise<void> {
    const renamed = (name: string) => names.get(name) ?? name;

    DependencyList.change(dependency_list => {
      const entries = Object.entries(dependency_list);
      if (!entries.some(([source, dependencies]) => [source, ...dependencies].some(name => renamed(name) !== name)))
        return false;

      const updated: Dependencies = {};
      for (const [source, dependencies] of entries) {
        updated[renamed(source)] = [...new Set([...updated[renamed(source)] ?? [], ...dependencies.map(renamed)])];
        delete dependency_list[source];
      }
      Object.assign(dependency_list, updated);
      return true;
    });
  }
}


/**
 * Element of a (TOML) object at `treeList`, e.g. ['global', 'cmds'], or null. Returns the element itself, not a copy:
 * callers must not modify it. With `add_path`, the keys of an object are prefixed with the path ("global.cmds.x").
 */
export function getTableElement(toml: unknown, treeList: string[], add_path: boolean = false): unknown {
  let node: unknown = toml;

  for (const entry of treeList) {
    if (!node || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, entry)) {
      return null;
    }
    node = (node as Record<string, unknown>)[entry];
  }

  if (add_path && node && typeof node === 'object' && !Array.isArray(node)) {
    const newToml: Record<string, unknown> = {};
    const prefix = treeList.join('.');
    for (const [key, value] of Object.entries(node)) {
      newToml[`${prefix}.${key}`] = value;
    }
    return newToml;
  }

  return node;
}


/** The table at `treeList` as in getTableElement; an empty one if it doesn't exist */
export function getTable(toml: unknown, treeList: string[], add_path: boolean = false): Record<string, unknown> {
  const table = getTableElement(toml, treeList, add_path);
  return typeof table === 'object' && table !== null ? table as Record<string, unknown> : {};
}

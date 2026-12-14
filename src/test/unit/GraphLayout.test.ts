import assert from 'assert';
import { DEFAULT_MAX_NODES, GraphLayout, NODE_HEIGHT, NODE_WIDTH, display_name, layout_graph, mermaid_text } from '../../webview/dependency_graph/GraphLayout';


const CPY = 'l/f/h.rpgle.cpy';
const TAB = 'l/f/tab.sqltable.file';
const MOD = 'l/f/mod.rpgle.module';
const SRV = 'l/f/srv.rpgle.srvpgm';
const PGM = 'l/f/pgm.rpgle.pgm';
const PGM2 = 'l/f/pgm2.rpgle.pgm';
const MENU = 'l/f/menu.clle.pgm';

// menu -> pgm -> srv -> mod -> (cpy, tab); pgm2 -> srv; menu -> pgm2; pgm -> tab
const DEPENDS_ON: Record<string, string[]> = {
  [MOD]: [CPY, TAB],
  [SRV]: [MOD],
  [PGM]: [SRV, TAB],
  [PGM2]: [SRV],
  [MENU]: [PGM, PGM2],
};

const columns = (layout: GraphLayout): Record<string, number> => Object.fromEntries(layout.nodes.map(node => [node.source, node.column]));
const edges = (layout: GraphLayout): string[] => layout.edges.map(edge => `${edge.from} > ${edge.to}`).sort();


suite('Dependency graph layout', () => {

  test('dependencies on the left, dependents on the right, by longest path', () => {
    const layout = layout_graph(SRV, DEPENDS_ON);
    assert.deepStrictEqual(columns(layout), { [CPY]: -2, [TAB]: -2, [MOD]: -1, [SRV]: 0, [PGM]: 1, [PGM2]: 1, [MENU]: 2 });
    assert.deepStrictEqual(edges(layout), [`${CPY} > ${MOD}`, `${MOD} > ${SRV}`, `${PGM2} > ${MENU}`, `${PGM} > ${MENU}`, `${SRV} > ${PGM2}`, `${SRV} > ${PGM}`, `${TAB} > ${MOD}`, `${TAB} > ${PGM}`].sort());
    assert.strictEqual(layout.center, SRV);
    assert.deepStrictEqual(layout.types, ['cpy', 'file', 'module', 'pgm', 'srvpgm']);
  });

  test('a dependent is placed after all dependents it needs (longest path, not shortest)', () => {
    // tab is needed by pgm directly and by mod -> srv -> pgm
    const layout = layout_graph(TAB, DEPENDS_ON);
    assert.deepStrictEqual(columns(layout), { [TAB]: 0, [MOD]: 1, [SRV]: 2, [PGM]: 3, [PGM2]: 3, [MENU]: 4 });
    // every edge points to the right
    const position = new Map(layout.nodes.map(node => [node.source, node]));
    for (const edge of layout.edges)
      assert.ok((position.get(edge.from)?.x ?? 0) < (position.get(edge.to)?.x ?? 0), `${edge.from} > ${edge.to}`);
  });

  test('depth limits both sides', () => {
    const layout = layout_graph(SRV, DEPENDS_ON, { depth: 1 });
    assert.deepStrictEqual(columns(layout), { [MOD]: -1, [SRV]: 0, [PGM]: 1, [PGM2]: 1 });
  });

  test('hidden types leave the center and connect through hidden sources', () => {
    const layout = layout_graph(SRV, DEPENDS_ON, { hidden_types: new Set(['module', 'srvpgm', 'pgm']) });
    // srv is the center: it stays; mod is hidden, so srv needs cpy and tab through it
    assert.deepStrictEqual(columns(layout), { [CPY]: -2, [TAB]: -2, [SRV]: 0 });
    assert.deepStrictEqual(edges(layout), [`${CPY} > ${SRV}`, `${TAB} > ${SRV}`]);
    // the type list still offers the hidden types
    assert.deepStrictEqual(layout.types, ['cpy', 'file', 'module', 'pgm', 'srvpgm']);
  });

  test('order within a column follows the neighbours nearer to the center', () => {
    const depends_on: Record<string, string[]> = {
      'l/f/b.rpgle.pgm': ['l/f/c.rpgle.cpy'],
      'l/f/a.rpgle.pgm': ['l/f/d.rpgle.cpy'],
      'l/f/z.rpgle.pgm': ['l/f/b.rpgle.pgm'],
      'l/f/y.rpgle.pgm': ['l/f/a.rpgle.pgm'],
      'l/f/c.rpgle.cpy': [], 'l/f/d.rpgle.cpy': [],
    };
    // center: a copybook used by both chains
    depends_on['l/f/c.rpgle.cpy'] = ['l/f/x.rpgle.cpy'];
    depends_on['l/f/d.rpgle.cpy'] = ['l/f/x.rpgle.cpy'];
    const layout = layout_graph('l/f/x.rpgle.cpy', depends_on);
    const rows = Object.fromEntries(layout.nodes.map(node => [node.source, node.row]));
    // column 1 alphabetically c, d; column 2 follows them (b needs c, a needs d); column 3 likewise
    assert.deepStrictEqual([rows['l/f/c.rpgle.cpy'], rows['l/f/d.rpgle.cpy']], [0, 1]);
    assert.deepStrictEqual([rows['l/f/b.rpgle.pgm'], rows['l/f/a.rpgle.pgm']], [0, 1]);
    assert.deepStrictEqual([rows['l/f/z.rpgle.pgm'], rows['l/f/y.rpgle.pgm']], [0, 1]);
  });

  test('positions and size', () => {
    const layout = layout_graph(SRV, DEPENDS_ON, { depth: 1 });
    const mod = layout.nodes.find(node => node.source === MOD);
    const pgm2 = layout.nodes.find(node => node.source === PGM2);
    assert.ok(mod && pgm2);
    assert.strictEqual(mod.x, 16);
    assert.strictEqual(pgm2.x, 16 + 2 * (NODE_WIDTH + 70));
    assert.strictEqual(pgm2.y, 16 + pgm2.row * (NODE_HEIGHT + 10));
    assert.strictEqual(layout.width, 16 + 3 * NODE_WIDTH + 2 * 70 + 16);
    assert.match(layout.edges[0].path, /^M \d+ \d+ C /);
  });

  test('above the node limit, each column shows the same number and collapses the rest', () => {
    const depends_on: Record<string, string[]> = {};
    for (let i = 0; i < 400; i++)
      depends_on[`l/f/p${String(i).padStart(3, '0')}.rpgle.pgm`] = ['l/f/h.rpgle.cpy'];
    const layout = layout_graph('l/f/h.rpgle.cpy', depends_on);
    // two columns: 300 / 2 per column
    assert.strictEqual(layout.nodes.length, 1 + DEFAULT_MAX_NODES / 2);
    assert.deepStrictEqual(layout.collapsed.map(c => [c.column, c.count]), [[1, 400 - DEFAULT_MAX_NODES / 2]]);
    // no edges to collapsed sources
    assert.strictEqual(layout.edges.length, DEFAULT_MAX_NODES / 2);
    // "show all"
    const all = layout_graph('l/f/h.rpgle.cpy', depends_on, { max_nodes: Number.MAX_SAFE_INTEGER });
    assert.strictEqual(all.nodes.length, 401);
    assert.deepStrictEqual(all.collapsed, []);
  });

  test('cycles, self references and wrong entries do not hang or break the layout', () => {
    const depends_on: Record<string, unknown> = {
      'l/f/a.rpgle.pgm': ['l/f/b.rpgle.pgm', 'l/f/a.rpgle.pgm', 42, 'l/f/b.rpgle.pgm'],
      'l/f/b.rpgle.pgm': ['l/f/c.rpgle.pgm'],
      'l/f/c.rpgle.pgm': ['l/f/a.rpgle.pgm'],
      'l/f/d.rpgle.pgm': 'not a list',
    };
    const layout = layout_graph('l/f/a.rpgle.pgm', depends_on);
    const cols = columns(layout);
    assert.deepStrictEqual(Object.keys(cols).sort(), ['l/f/a.rpgle.pgm', 'l/f/b.rpgle.pgm', 'l/f/c.rpgle.pgm']);
    assert.strictEqual(cols['l/f/a.rpgle.pgm'], 0);
    // each source once, the ones of the cycle on the right
    assert.ok(cols['l/f/b.rpgle.pgm'] > 0 && cols['l/f/c.rpgle.pgm'] > 0);
    assert.strictEqual(layout.edges.length, 3);
  });

  test('a source without dependencies is shown alone', () => {
    const layout = layout_graph('l/f/alone.rpgle.pgm', DEPENDS_ON);
    assert.deepStrictEqual(columns(layout), { 'l/f/alone.rpgle.pgm': 0 });
    assert.deepStrictEqual(layout.edges, []);
    assert.ok(layout.width > NODE_WIDTH && layout.height > NODE_HEIGHT);
  });

  test('Mermaid text', () => {
    const layout = layout_graph(SRV, DEPENDS_ON, { depth: 1 });
    assert.strictEqual(mermaid_text(layout), [
      'flowchart LR',
      '  n0["l/mod.rpgle.module"]',
      '  n1["l/srv.rpgle.srvpgm"]',
      '  n2["l/pgm.rpgle.pgm"]',
      '  n3["l/pgm2.rpgle.pgm"]',
      '  n0 --> n1',
      '  n1 --> n2',
      '  n1 --> n3',
      '  style n1 stroke-width:3px',
      '',
    ].join('\n'));
    // quotes in names do not end the label
    assert.match(mermaid_text(layout_graph('l/f/a"b.rpgle.pgm', {})), /n0\["l\/a#quot;b\.rpgle\.pgm"\]/);
  });

  test('node names: library and member, without the source file', () => {
    assert.strictEqual(display_name('prouzalib/qsqlsrc/logger.sqltable.file'), 'prouzalib/logger.sqltable.file');
    assert.strictEqual(display_name('prouzalib/logger.sqltable.file'), 'prouzalib/logger.sqltable.file');
    assert.strictEqual(display_name('logger.sqltable.file'), 'logger.sqltable.file');
  });
});

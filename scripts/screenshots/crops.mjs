// Images of the documentation (asserts/img/ext/<name>.png), cut out of the raw captures of shots.cjs.
// geometry: WxH+X+Y in screen pixels of the 3000x2280 window (scale factor 2). Window layout: title bar up to y 61,
// activity bar x 0-95, side bar x 96-803, editor from x 806; in the side bar the OBI Build view ends at y 730.
// After a change: node run.mjs --keep, then adjust here and run node run.mjs --crop <raw dir> (see README.md).

export const CROPS = {
  'obi-after-init': { from: 'after-init', geometry: '1700x940+0+62' },
  'controller-1': { from: 'preview', geometry: '708x668+96+62' },
  'show-changes': { from: 'preview', geometry: '2194x1640+806+62' },
  'build-summary': { from: 'summary', geometry: '2194x2150+806+62' },
  'codelens': { from: 'explorer-codelens', geometry: '2000x900+0+62' },
  'source-filter-1': { from: 'filter-config', geometry: '2904x1120+96+62' },
  'source-filter-2': { from: 'filter-table', geometry: '1494x660+806+62' },
  'dependency-1': { from: 'filter-config', geometry: '708x480+96+732' },
  'dependency-2': { from: 'dependency-editor', geometry: '2194x1320+806+62' },
  'dependency-graph': { from: 'graph', geometry: '2194x620+806+62' },
  'build-statistics': { from: 'statistics', geometry: '1900x1880+806+62' },
  'source-filter-3': { from: 'source-infos', geometry: '1700x1300+806+62' },
  'quick-search': { from: 'quick-search', geometry: '1320x338+860+62' },
  'compiled-obj-list': { from: 'toolbar-tooltip', geometry: '708x300+96+62' },
  'obi-path': { from: 'config', geometry: '1700x380+1240+1540' },
  'config-compile': { from: 'config-languages', geometry: '2194x1700+806+62' },
};

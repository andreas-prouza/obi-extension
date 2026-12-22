'use strict';
// Things for the daily work: profiles, quick search, source filters, build history, build packages, dependency graph, statistics.

window.SCENES.push({
  id: 'everyday',
  dur: 25.7,
  chapter: 'Everyday',

  build(tl, scene, t0) {
    const UI = window.UI;
    const { html, icon, row, pane, fx, source, LIB, PROJECT } = UI;

    /** A part of the VS Code window in its own small frame */
    const part = (zoom, width, title, body, cls = '') => `
      <div class="win"><div class="vsc part ${cls}" style="zoom:${zoom}; width:${width}px">
        <div class="part-title"><span class="vsc-dots"><i></i><i></i><i></i></span>${title}</div>
        ${body}
      </div></div>`;

    const path = key => `${LIB}/${source(key).file}/${source(key).name}`;
    const mark = (text, word) => text.replace(word, `<b>${word}</b>`);

    // ----- 01 build profiles
    const profiles = part(2.5, 272, 'OBI Build', `
      ${UI.controller_pane()}
      <div class="profile-room"></div>
      <div class="vsc-status">
        <span class="status-item">${icon('git-branch')}main</span>
        <span class="status-item status-obi" data-state="idle"><span data-s="idle">${icon('server-environment')}<span class="profile-name">default</span></span></span>
      </div>`);

    // ----- 02 quick search
    const everything = ['logger', 'testlog', 'testmod', 'errhdlsql', 'date', 'testlog2', 'testsqlerr'];
    const found = ['logger', 'testlog', 'testlog2'];
    const search = part(1.7, 570, 'Source quick search', `
      <div data-list="all">${UI.quick_pick({ placeholder: 'Search for a source by name or description...', items: everything.map(key => ({ label: path(key), desc: source(key).text })) })}</div>
      <div data-list="found">${UI.quick_pick({ value: 'log', items: found.map(key => ({ label: mark(path(key), 'log'), desc: source(key).text })) })}</div>`);

    // ----- 03 source filters
    const members = ['logger', 'testlog', 'testlog2'];
    // The table of a filter (asserts/templates/source_list/index.html: bootstrap-table in the colours of the theme)
    const filter_table = `
      <div class="filter-page">
        <div class="fp-bar"><h1>Source filter:</h1>${icon('filter')}<span class="fp-name">Logger</span></div>
        <div class="fp-body">
          <div class="fp-tools"><span>${icon('list-selection')}${icon('triangle-down')}</span><span>${icon('clear-all')}</span></div>
          <table class="filter-table">
            <tr>${['source-lib', 'source-file', 'source-member', 'description'].map(name => `<th>${name}<span class="sort"><i></i><i></i></span></th>`).join('')}</tr>
            <tr class="fp-filters"><td><i>${icon('chevron-down')}</i></td><td><i>${icon('chevron-down')}</i></td><td><i></i></td><td><i></i></td></tr>
            ${members.map(key => `<tr><td>${LIB}</td><td>${source(key).file}</td><td><a>${source(key).name}</a></td><td>${source(key).text}</td></tr>`).join('')}
          </table>
          <div class="filter-foot">Showing 1 to 3 of 3 rows</div>
        </div>
      </div>`;
    const filter_tree = part(1.7, 330, 'Source filters', pane({
      id: 'filters', name: 'Source filters', actions: ['search', 'add', 'open-preview', 'settings-gear', 'refresh'], body: [
        row({ depth: 0, open: false, glyph: 'filter', label: 'All sources' }),
        row({ depth: 0, open: false, glyph: 'filter', label: 'Logger', cls: 'selected', actions: ['open-preview', 'settings-gear', 'trash'] }),
        row({ depth: 0, open: false, glyph: 'filter', label: 'SQL error handling' }),
      ].join(''),
    }));
    const filters = filter_tree + part(1.7, 590, 'Source filter: Logger', filter_table, 'page');

    // ----- 04 build history and timeline
    const history = part(1.7, 420, 'Build history', pane({
      id: 'history', name: 'Build history', actions: UI.HISTORY_ACTIONS, body: [
        row({ depth: 0, open: true, glyph: 'calendar', label: PROJECT.day }),
        row({ depth: 1, open: true, glyph: 'file-text', label: '10:40:12 AM', desc: `i-Releaser ${PROJECT.deployment}` }),
        ...['logger', 'testlog', 'testmod'].map(key => row({ depth: 2, glyph: 'file-code', label: path(key) })),
        row({ depth: 1, open: false, glyph: 'file-text', label: '9:41:26 AM' }),
        row({ depth: 0, open: false, glyph: 'calendar', label: '2026-11-12' }),
      ].join(''),
    }));
    const timeline_row = (glyph, color, label, desc, time) => `
      <div class="row" style="--depth:1">${icon(glyph, `row-icon ${color}`)}<span class="row-label">${label}</span><span class="row-desc">${desc}</span><span class="timeline-time">${time}</span></div>`;
    const timeline = part(1.7, 420, 'Timeline', pane({
      id: 'timeline', name: 'Timeline: logger.sqlrpgle.srvpgm', actions: ['pin', 'refresh', 'filter'], body: [
        timeline_row('pass', 'passed', 'Build OK', '5 commands · current version', 'now'),
        timeline_row('error', 'failed', 'Build failed', 'failed at command 2 of 5', '1 hr'),
        timeline_row('git-commit', '', 'Log the job name', 'Andreas', '2 hrs'),
        timeline_row('pass', 'passed', 'Build OK', '5 commands', '1 day'),
      ].join(''),
    }));

    // ----- 05 build packages (the view Build packages, src/webview/build_packages/BuildPackagesProvider.ts)
    const in_package = ['logger', 'date', 'testsqlerr'];
    const packages = part(1.7, 470, 'Build packages', pane({
      id: 'packages', name: 'Build packages', actions: ['add', 'filter', 'archive', 'refresh'], body: [
        row({ depth: 0, open: true, glyph: 'package', color: 'passed', label: 'release-2026-12', desc: 'Logger rework · 3 sources · ✓ 12/21/26, 10:31 AM',
          actions: ['play', 'list-flat', 'add'], cls: 'selected', id: 'package' }),
        ...in_package.map(key => row({ depth: 1, glyph: 'file-code', label: source(key).name, desc: `${LIB}/${source(key).file} · ${source(key).text}` })),
        row({ depth: 0, open: false, glyph: 'package', color: 'failed', label: 'ticket-4711', desc: 'SQL error handling · 2 sources · ✗ 12/18/26, 2:05 PM' }),
        row({ depth: 0, open: false, glyph: 'archive', label: 'release-2026-11', desc: 'archived · 5 sources · ✓ 11/27/26, 9:12 AM' }),
      ].join(''),
    }));

    // ----- 06 dependency graph (asserts/templates/dependency_graph/index.html, drawn with the classes of ui.css)
    const NODE_W = 184, NODE_H = 26, COL = 214;
    const TYPE_ICON = { pgm: 'symbol-method', srvpgm: 'package', file: 'database', cpy: 'symbol-file' };
    const node = (name, col, y, cls = '', badge = '') => ({ name, x: col * COL, y, cls, badge, icon: TYPE_ICON[name.split('.').pop()] });
    const NODES = {
      cpy: node('logger.rpgle.cpy', 0, 34), table: node('logger.sqltable.file', 0, 68),
      logger: node('logger.sqlrpgle.srvpgm', 1, 51, 'is-center state-changed', 'B'),
      date: node('date.sqlrpgle.srvpgm', 2, 0), errhdlsql: node('errhdlsql.sqlrpgle.srvpgm', 2, 34),
      testlog: node('testlog.rpgle.pgm', 2, 68), testmod: node('testmod.rpgle.srvpgm', 2, 102),
      testsqlerr: node('testsqlerr.sqlrpgle.pgm', 3, 17, 'state-failed', '!'), testlog2: node('testlog2.sqlrpgle.pgm', 3, 51),
      errhdlsqlp: node('errhdlsqlp.sqlrpgle.pgm', 3, 85),
    };
    const EDGES = [['cpy', 'logger'], ['table', 'logger'], ['logger', 'date'], ['logger', 'errhdlsql'], ['logger', 'testlog'], ['logger', 'testmod'],
      ['logger', 'testlog2'], ['date', 'testsqlerr'], ['errhdlsql', 'testsqlerr'], ['errhdlsql', 'errhdlsqlp'], ['testmod', 'testlog2']];
    const edge_path = ([from, to]) => {
      const a = NODES[from], b = NODES[to];
      const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
      return `M ${x1} ${y1} C ${x1 + 34} ${y1}, ${x2 - 34} ${y2}, ${x2} ${y2}`;
    };
    const canvas_w = 3 * COL + NODE_W, canvas_h = 102 + NODE_H + 4;
    const graph = part(1.15, 885, 'Dependency graph: logger.sqlrpgle.srvpgm', `
      <div class="obi-page graph-page shot-page">
        <div class="page-header">
          <h1>Dependency graph</h1>
          <span class="cfg-source">${icon('file-code')}<code>${LIB}/qrpglesrc/logger.sqlrpgle.srvpgm</code></span>
          <span class="spacer"></span>
          <div class="page-actions"><span class="btn secondary">${icon('edit')}Edit dependencies</span><span class="btn secondary">${icon('copy')}Copy as Mermaid</span></div>
        </div>
        <div class="graph-toolbar">
          <label class="graph-depth">Depth <span class="obi-select shot-select">all${icon('chevron-down')}</span></label>
          <span class="graph-types">${['cpy', 'file', 'pgm', 'srvpgm'].map(type => `<label><input type="checkbox" class="obi-check" checked>${type}</label>`).join('')}</span>
          <span class="spacer"></span>
          <span class="obi-muted graph-counts">${icon('arrow-left')}needs 2 · needed by 7${icon('arrow-right')}</span>
        </div>
        <p class="obi-muted graph-help">Click a source to open it; double-click or Shift+Enter puts it in the middle.</p>
        <div class="graph-canvas" style="width:${canvas_w}px; height:${canvas_h}px">
          <svg class="graph-edges" width="${canvas_w}" height="${canvas_h}" aria-hidden="true">
            <defs><marker id="graph-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"></path></marker></defs>
            ${EDGES.map(pair => `<path class="graph-edge" data-from="${pair[0]}" d="${edge_path(pair)}" marker-end="url(#graph-arrow)"></path>`).join('')}
          </svg>
          ${Object.entries(NODES).map(([key, item]) => `
            <span class="graph-node ${item.cls}" data-node="${key}" data-col="${item.x / COL}" style="left:${item.x}px; top:${item.y}px; width:${NODE_W}px; height:${NODE_H}px">
              ${icon(item.icon)}<span class="graph-node-text"><span class="path-lib">${LIB}/</span>${item.name}</span>${item.badge ? `<span class="graph-badge">${item.badge}</span>` : ''}
            </span>`).join('')}
        </div>
      </div>`, 'page');

    // ----- 07 build statistics (asserts/templates/build_statistics/index.html)
    // 30 days: builds per day (0 = none) and how many of them had failed sources
    const DAYS = [[2, 1], [0, 0], [1, 0], [3, 1], [1, 0], [2, 1], [0, 0], [0, 0], [2, 0], [1, 1], [3, 0], [1, 0], [0, 0], [2, 1],
      [1, 0], [0, 0], [0, 0], [3, 1], [2, 0], [1, 0], [2, 1], [1, 0], [0, 0], [1, 0], [2, 2], [3, 0], [1, 0], [0, 0], [2, 1], [1, 0]];
    const builds = DAYS.reduce((sum, [count]) => sum + count, 0);
    const failed = DAYS.reduce((sum, [, count]) => sum + count, 0);
    const stat_row = (key, cells) => `<tr><td><span class="link-btn"><span class="path-lib">${LIB}/${source(key).file}/</span>${source(key).name}</span></td>${cells.map(cell => `<td class="num">${cell}</td>`).join('')}</tr>`;
    const stats = part(1.25, 720, 'Build statistics', `
      <div class="obi-page stats-page shot-page">
        <div class="page-header"><h1>Build statistics</h1><span class="spacer"></span></div>
        <div class="stats-toolbar">
          <label>Period <span class="obi-select shot-select">30 days${icon('chevron-down')}</span></label>
          <label>Build package <span class="obi-select shot-select">All${icon('chevron-down')}</span></label>
        </div>
        <section class="stats-section">
          <h2>Builds</h2>
          <p class="stats-summary">${builds} builds, ${failed} with failed sources (${Math.round(failed * 100 / builds)} %)</p>
          <div class="stats-bars">
            ${DAYS.map(([count, bad]) => `<div class="stats-bar"><div class="stats-bar-total" data-h="${count * 33}" style="height:${count * 33}%"><div class="stats-bar-failed" style="height:${count ? (bad * 100) / count : 0}%"></div></div></div>`).join('')}
          </div>
          <div class="stats-axis obi-muted"><span>2026-11-22</span><span>2026-12-21</span></div>
          <p class="stats-legend obi-muted"><span class="stats-swatch ok"></span>Builds <span class="stats-swatch failed"></span>with failed sources</p>
        </section>
        <section class="stats-section">
          <h2>Most failed</h2>
          <table class="cfg-table stats-table">
            <thead><tr><th>Source</th><th class="num">Failed</th><th class="num">Builds</th></tr></thead>
            <tbody>${stat_row('testsqlerr', [6, 19])}${stat_row('date', [2, 13])}</tbody>
          </table>
        </section>
        <section class="stats-section">
          <h2>Slowest sources</h2>
          <table class="cfg-table stats-table">
            <thead><tr><th>Source</th><th class="num">Median</th><th class="num">Maximum</th></tr></thead>
            <tbody>${stat_row('logger', ['27 s', '27 s'])}${stat_row('date', ['20 s', '23 s'])}${stat_row('errhdlsql', ['16 s', '16 s'])}</tbody>
          </table>
        </section>
      </div>`, 'page');

    const FEATURES = [
      { name: 'Build profiles', desc: 'Another user, library list or target library? Switch the profile with one click.', shot: profiles },
      { name: 'Quick search', desc: 'Find any source of the project by name or description — as you type.', shot: search },
      { name: 'Source filters', desc: 'Your own views of the project: group sources, describe them, sort and filter them in a table.', shot: filters, cls: 'stacked' },
      { name: 'Build history', desc: 'Every build is kept: by date, by source, and in the Timeline of each file.', shot: history + timeline, cls: 'stacked' },
      { name: 'Build packages', desc: 'Group the sources of a ticket or a release and build them together — with one click.', shot: packages },
      { name: 'Dependency graph', desc: 'What a source needs and what needs it — every object at a glance.', shot: graph },
      { name: 'Build statistics', desc: 'How often builds fail, which sources fail most, and where the time goes.', shot: stats },
    ];

    scene.append(html('<div class="head"><div class="eyebrow">Made for everyday IBM i work</div></div>'));
    scene.append(html(`<div class="feature-dots">${FEATURES.map(() => '<i></i>').join('')}</div>`));
    const dots = [...scene.querySelectorAll('.feature-dots i')];
    fx.in(tl, scene.querySelector('.head .eyebrow'), t0 + 0.2);
    fx.in(tl, dots, t0 + 0.4, { gap: 0.05 });

    const EACH = 3.55;
    const items = FEATURES.map((feature, index) => {
      const text = html(`
        <div class="feature-text">
          <div class="feature-no">0${index + 1}</div>
          <div class="feature-name">${feature.name}</div>
          <div class="feature-desc">${feature.desc}</div>
        </div>`);
      const shot = html(`<div class="feature-shot ${feature.cls ?? ''}">${feature.shot}</div>`);
      scene.append(text, shot);
      return { text, shot, at: t0 + 0.35 + index * EACH };
    });

    items.forEach(({ text, shot, at }, index) => {
      fx.up(tl, text.children, at, { gap: 0.08, y: 24 });
      tl.to(shot, { opacity: [0, 1], translate: ['60px 0', '0 0'], scale: [0.97, 1] }, at + 0.1, 0.8);
      tl.to(dots[index], { backgroundColor: ['rgba(150,180,230,.2)', '#2bd4ee'] }, at, 0.3);
      if (index < items.length - 1) {
        // The next one comes in while this one goes
        fx.out(tl, text.children, at + EACH - 0.3, { gap: 0.02 });
        tl.to(shot, { opacity: [1, 0], translate: ['0 0', '-40px 0'] }, at + EACH - 0.3, 0.4, { ease: 'inOut' });
        tl.to(dots[index], { backgroundColor: ['#2bd4ee', 'rgba(150,180,230,.2)'] }, at + EACH - 0.2, 0.3);
      }
    });

    // ----- 01: pick another profile
    {
      const { shot, at } = items[0];
      const dropdown = shot.querySelector('.dropdown');
      dropdown.append(html('<div class="dropdown-list"><div>Default User Config</div><div>Test system</div><div>Production</div></div>'));
      const options = [...dropdown.querySelectorAll('.dropdown-list div')];
      // The list has to be laid out to know where "Test system" is
      dropdown.classList.add('open');
      const target = UI.rect(options[1]);
      dropdown.classList.remove('open');

      const cursor = new UI.Cursor(shot, 0, 0);
      const base = UI.rect(shot);
      const local = box => ({ x: box.cx - base.x, y: box.cy - base.y });
      cursor.x = 760;
      cursor.y = 640;
      cursor.show(tl, at + 0.7);
      const opened = cursor.move(tl, local(UI.rect(dropdown)), at + 0.75, 0.6);
      cursor.click(tl, opened);
      tl.cls(dropdown, 'open', opened + 0.1, opened + 1.25);
      tl.cls(options[0], 'focus', opened + 0.1, opened + 0.75);
      tl.cls(options[1], 'focus', opened + 0.75, opened + 1.25);
      const picked = cursor.move(tl, local(target), opened + 0.35, 0.5);
      cursor.click(tl, picked + 0.3);
      tl.text(dropdown.querySelector('.dropdown-value'), 'Test system', picked + 0.4);
      tl.text(shot.querySelector('.profile-name'), 'test', picked + 0.4);
      fx.flash(tl, shot.querySelector('.status-obi'), picked + 0.45, 'rgba(43,212,238,.35)');
      cursor.hide(tl, picked + 1.0);
    }

    // ----- 03: open the table of a filter
    {
      const { shot, at } = items[2];
      const table = shot.querySelectorAll('.win')[1];
      const cursor = new UI.Cursor(shot, 0, 0);
      const base = UI.rect(shot);
      const button = UI.rect(shot.querySelector('.row.selected .codicon-open-preview'));
      cursor.x = 700;
      cursor.y = 330;
      cursor.show(tl, at + 0.5);
      const clicked = cursor.move(tl, { x: button.cx - base.x, y: button.cy - base.y }, at + 0.55, 0.6);
      cursor.click(tl, clicked);
      tl.to(table, { opacity: [0, 1], translate: ['0 -24px', '0 0'], scale: [0.97, 1] }, clicked + 0.2, 0.6);
      cursor.hide(tl, clicked + 0.9);
    }

    // ----- 05: run the build of a package (inline action of the package)
    {
      const { shot, at } = items[4];
      const cursor = new UI.Cursor(shot, 0, 0);
      const base = UI.rect(shot);
      const play = shot.querySelector('[data-row=package] .codicon-play');
      const button = UI.rect(play);
      cursor.x = 760;
      cursor.y = 620;
      cursor.show(tl, at + 0.6);
      const clicked = cursor.move(tl, { x: button.cx - base.x, y: button.cy - base.y }, at + 0.65, 0.7);
      cursor.click(tl, clicked);
      fx.flash(tl, shot.querySelector('[data-row=package]'), clicked + 0.05);
      // The package builds: its icon turns while the build runs
      const glyph = shot.querySelector('[data-row=package] .row-icon');
      tl.cls(glyph, 'codicon-sync', clicked + 0.15, clicked + 1.5);
      tl.cls(glyph, 'codicon-package', -1, clicked + 0.15);
      tl.cls(glyph, 'codicon-package', clicked + 1.5);
      tl.to(glyph, { rotate: ['0deg', '360deg'] }, clicked + 0.15, 1.35, { ease: 'linear' });
      cursor.hide(tl, clicked + 0.9);
    }

    // ----- 06: the graph builds up column by column, then the edges of the source in the middle light up
    {
      const { shot, at } = items[5];
      [0, 1, 2, 3].forEach(col => fx.pop(tl, shot.querySelectorAll(`.graph-node[data-col="${col}"]`), at + 0.4 + col * 0.25, { from: 0.9, gap: 0.04, dur: 0.45 }));
      tl.to(shot.querySelectorAll('.graph-edge'), { opacity: [0, 0.7] }, at + 0.9, 0.6);
      shot.querySelectorAll('.graph-edge[data-from=logger]').forEach(edge => tl.cls(edge, 'is-highlighted', at + 1.9));
      fx.flash(tl, shot.querySelector('.graph-node.is-center'), at + 1.9);
    }

    // ----- 07: the bars grow
    {
      const { shot, at } = items[6];
      shot.querySelectorAll('.stats-bar-total').forEach((bar, index) => {
        tl.to(bar, { height: ['0%', `${bar.dataset.h}%`] }, at + 0.4 + index * 0.025, 0.5, { ease: 'out' });
      });
    }

    // ----- 02: type "log"
    {
      const { shot, at } = items[1];
      const all = shot.querySelector('[data-list=all]');
      const hits = shot.querySelector('[data-list=found]');
      const typed = at + 1.0;
      const value = all.querySelector('.quick-value');
      tl.text(value, 'l', typed).text(value, 'lo', typed + 0.22).text(value, 'log', typed + 0.44);
      tl.cls(all.querySelector('.quick'), 'typed', typed);
      tl.cls(hits.querySelector('.quick'), 'typed', -1);
      tl.when(typed + 0.44, on => {
        all.style.display = on ? 'none' : '';
        hits.style.display = on ? '' : 'none';
      });
      fx.flash(tl, hits.querySelector('.quick-item'), typed + 0.5);
    }
  },
});

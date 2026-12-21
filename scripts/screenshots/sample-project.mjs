// The sample project of the screenshots: an OBI project with a few short RPG sources, dependencies, descriptions,
// source filters, a build package and a git repository. Build lists and the build history are created later, in
// VS Code (shots.cjs), by the extension's own Preview build.

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

const LIB = 'prouzalib';

/** Source → [description, content] */
const SOURCES = {
  'qsqlsrc/logger.sqltable.file': ['Log entries', `-- Log entries of the logger service
create or replace table logger (
  id        bigint generated always as identity,
  created   timestamp not null default current timestamp,
  program   varchar(10) not null,
  ext_ref   varchar(50),
  text      varchar(2000) not null,
  primary key (id)
) rcdfmt loggerr;

label on table logger is 'Log entries';
`],
  'qcpysrc/logger.rpgle.cpy': ['Logger prototypes', `**free
// Prototypes of the logger service program

dcl-pr logger_log ind extproc(*dclcase);
  text varchar(2000) const;
  ext_ref varchar(50) const options(*nopass);
  program char(10) const options(*nopass);
end-pr;
`],
  'qcpysrc/date.rpgle.cpy': ['Date prototypes', `**free
// Prototypes of the date service program

dcl-pr date_next_workday date extproc(*dclcase);
  from date const;
end-pr;
`],
  'qrpglesrc/logger.sqlrpgle.srvpgm': ['Logger service', `**free
ctl-opt nomain;

// No commitment control: a log entry is never rolled back
exec sql set option commit = *none;

/include 'qcpysrc/logger.rpgle.cpy'


//--------------------------------------------------------------
// Writes a log entry
//--------------------------------------------------------------
dcl-proc logger_log export;
  dcl-pi *n ind;
    text varchar(2000) const;
    ext_ref varchar(50) const options(*nopass);
    program char(10) const options(*nopass);
  end-pi;

  dcl-s l_ext_ref varchar(50);
  dcl-s l_program char(10) inz('*UNKNOWN');

  if %parms >= %parmnum(ext_ref);
    l_ext_ref = ext_ref;
  endif;
  if %parms >= %parmnum(program);
    l_program = program;
  endif;

  exec sql insert into logger (program, ext_ref, text)
           values (:l_program, :l_ext_ref, :text);

  return sqlcode >= 0;
end-proc;
`],
  'qrpglesrc/date.sqlrpgle.srvpgm': ['Date functions', `**free
ctl-opt nomain;

/include 'qcpysrc/date.rpgle.cpy'
/include 'qcpysrc/logger.rpgle.cpy'

dcl-proc date_next_workday export;
  dcl-pi *n date;
    from date const;
  end-pi;

  dcl-s next date;
  next = from + %days(1);
  dow %subdt(next: *days) = 6 or %subdt(next: *days) = 7;
    next += %days(1);
  enddo;

  logger_log('Next workday: ' + %char(next));
  return next;
end-proc;
`],
  'qrpglesrc/errhdlsql.sqlrpgle.srvpgm': ['SQL error handler', `**free
ctl-opt nomain;

/include 'qcpysrc/logger.rpgle.cpy'

dcl-proc errhdlsql_check export;
  dcl-pi *n ind;
    state char(5) const;
  end-pi;

  if state <> '00000' and %subst(state: 1: 2) <> '01';
    logger_log('SQL error ' + state);
    return *off;
  endif;
  return *on;
end-proc;
`],
  'qrpglesrc/testmod.rpgle.srvpgm': ['Test module', `**free
ctl-opt nomain;

/include 'qcpysrc/logger.rpgle.cpy'

dcl-proc testmod_run export;
  logger_log('testmod_run called');
end-proc;
`],
  'qrpglesrc/testlog.rpgle.pgm': ['Test for logger', `**free
ctl-opt main(main) dftactgrp(*no);

/include 'qcpysrc/logger.rpgle.cpy'

dcl-proc main;
  logger_log('Hello from testlog' : 'TEST-1');
end-proc;
`],
  'qrpglesrc/testlog2.sqlrpgle.pgm': ['Test for logger (SQL)', `**free
ctl-opt main(main) dftactgrp(*no);

/include 'qcpysrc/logger.rpgle.cpy'

dcl-proc main;
  dcl-s count int(10);
  exec sql select count(*) into :count from logger;
  logger_log(%char(count) + ' log entries');
end-proc;
`],
  'qrpglesrc/testsqlerr.sqlrpgle.pgm': ['Test SQL errors', `**free
ctl-opt main(main) dftactgrp(*no);

/include 'qcpysrc/logger.rpgle.cpy'
/include 'qcpysrc/date.rpgle.cpy'

dcl-proc main;
  dcl-s text varchar(100);
  exec sql select text into :text from logger where id = -1;
  logger_log('Next workday: ' + %char(date_next_workday(%date())));
end-proc;
`],
  'qrpglesrc/hello.rpgle.pgm': ['Hello world', `**free

dsply 'Welcome to OBI';

return;
`],
  'qcllesrc/testcl.clle.pgm': ['Test CL program', `PGM
  SNDPGMMSG  MSG('Test CL program')
ENDPGM
`],
  'qddssrc/orders.pf.file': ['Orders', `     A          R ORDERSR
     A            ORDNO          9P 0       COLHDG('Order' 'number')
     A            CUSTNO         9P 0       COLHDG('Customer')
     A            ORDDATE         L         COLHDG('Order' 'date')
     A          K ORDNO
`],
};

const DEPENDENCIES = {
  'qrpglesrc/logger.sqlrpgle.srvpgm': ['qsqlsrc/logger.sqltable.file', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/date.sqlrpgle.srvpgm': ['qrpglesrc/logger.sqlrpgle.srvpgm', 'qcpysrc/date.rpgle.cpy', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/errhdlsql.sqlrpgle.srvpgm': ['qrpglesrc/logger.sqlrpgle.srvpgm', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/testmod.rpgle.srvpgm': ['qrpglesrc/logger.sqlrpgle.srvpgm', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/testlog.rpgle.pgm': ['qrpglesrc/logger.sqlrpgle.srvpgm', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/testlog2.sqlrpgle.pgm': ['qrpglesrc/logger.sqlrpgle.srvpgm', 'qrpglesrc/testmod.rpgle.srvpgm', 'qcpysrc/logger.rpgle.cpy'],
  'qrpglesrc/testsqlerr.sqlrpgle.pgm': ['qrpglesrc/date.sqlrpgle.srvpgm', 'qrpglesrc/logger.sqlrpgle.srvpgm', 'qrpglesrc/errhdlsql.sqlrpgle.srvpgm', 'qcpysrc/logger.rpgle.cpy', 'qcpysrc/date.rpgle.cpy'],
};

/** Changed after the last build: Preview build builds it and everything that depends on it */
export const CHANGED_SOURCE = `${LIB}/qrpglesrc/logger.sqlrpgle.srvpgm`;

const full = name => `${LIB}/${name}`;
const write = (root, file, content) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
};


/** Writes the sample project into `root` (an empty folder). `template`: obi-media of the extension. */
export function create_sample_project(root, template) {
  fs.cpSync(template, root, { recursive: true });
  fs.rmSync(path.join(root, 'src'), { recursive: true, force: true });

  const config_file = path.join(root, '.obi/etc/app-config.toml');
  const config = fs.readFileSync(config_file, 'utf8')
    .replace('#remote-host = "my.ibmi.host"', 'remote-host = "my-ibmi.example.com"')
    .replace('remote-base-dir = "${workspaceFolderBasename}"', 'remote-base-dir = "/home/developer/my-erp"')
    .replace('remote-obi-dir = "/apps/obi"', 'remote-obi-dir = "/home/developer/obi"');
  fs.writeFileSync(config_file, config);
  fs.writeFileSync(path.join(root, '.obi/etc/.user-app-config.toml'), '[connection]\nssh-user = "developer"\n');

  for (const [name, [, content]] of Object.entries(SOURCES))
    write(root, `src/${full(name)}`, content);
  write(root, '.obi/etc/dependency.json', Object.fromEntries(Object.entries(DEPENDENCIES).map(([key, list]) => [full(key), list.map(full)])));
  write(root, '.obi/etc/source-infos.json', Object.fromEntries(Object.entries(SOURCES).map(([name, [description]]) => [full(name), { description }])));
  write(root, '.obi/source-list/logger.json', [{ 'source-lib': '*', 'source-file': '*', 'source-member': '*logger*', 'use-regex': false, 'show-empty-folders': false }]);
  write(root, '.obi/build-packages/ABC-123.json', { description: 'Logger with external reference', sources: [CHANGED_SOURCE, full('qrpglesrc/testlog.rpgle.pgm')] });

  // All sources built, then one changed: Preview build lists it with its dependents
  const hashes = Object.fromEntries(Object.keys(SOURCES).map(name => [full(name), createHash('md5').update(fs.readFileSync(path.join(root, 'src', full(name)))).digest('hex')]));
  write(root, '.obi/etc/object-builds.json', hashes);

  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'OBI', GIT_AUTHOR_EMAIL: 'obi@example.com', GIT_COMMITTER_NAME: 'OBI', GIT_COMMITTER_EMAIL: 'obi@example.com', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(path.dirname(root), 'gitconfig') } });
  fs.writeFileSync(path.join(path.dirname(root), 'gitconfig'), '');
  fs.writeFileSync(path.join(root, '.gitignore'), '.obi/etc/.user-app-config*.toml\n.obi/etc/object-builds.json\n.obi/etc/workspace-settings.json\n.obi/log/\n.obi/tmp/\n.obi/cache/\n.obi/build-output/\n.obi/build-history/\n.obi/etc/source-list-*.json\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'Logger and tests');

  // The change after the last build (not committed: the Explorer shows it like git does)
  const changed = path.join(root, 'src', CHANGED_SOURCE);
  fs.writeFileSync(changed, fs.readFileSync(changed, 'utf8').replace("dcl-s l_program char(10) inz('*UNKNOWN');", "dcl-s l_program char(10) inz('*UNKNOWN');\n  dcl-s l_job char(28) inz(*job);"));
}


// ---------------------------------------------------------------- build history

/** Plausible commands per type, as the default configuration creates them */
function commands_of(source) {
  const [lib, , member] = source.split('/');
  const name = member.split('.')[0];
  const stmf = `'src/${source}'`;
  const chgatr = `cl -v "CHGATR OBJ('src/${source}') ATR(*CCSID) VALUE(1208)"`;
  if (member.endsWith('.sqltable.file'))
    return [chgatr, `cl -v "RUNSQLSTM SRCSTMF(${stmf}) COMMIT(*NONE) DFTRDBCOL(${lib})"`];
  if (member.endsWith('.sqlrpgle.srvpgm'))
    return [chgatr, `liblist -a ${lib} ; cl -v "CRTSQLRPGI OBJ(${lib}/${name}) SRCSTMF(${stmf}) OBJTYPE(*MODULE)"`, `liblist -a ${lib} ; cl -v "CRTSRVPGM SRVPGM(${lib}/${name}) MODULE(${lib}/${name}) EXPORT(*ALL)"`];
  if (member.endsWith('.rpgle.srvpgm'))
    return [chgatr, `liblist -a ${lib} ; cl -v "CRTRPGMOD MODULE(${lib}/${name}) SRCSTMF(${stmf})"`, `liblist -a ${lib} ; cl -v "CRTSRVPGM SRVPGM(${lib}/${name}) MODULE(${lib}/${name}) EXPORT(*ALL)"`];
  if (member.endsWith('.sqlrpgle.pgm'))
    return [chgatr, `liblist -a ${lib} ; cl -v "CRTSQLRPGI OBJ(${lib}/${name}) SRCSTMF(${stmf}) OBJTYPE(*PGM)"`];
  if (member.endsWith('.clle.pgm'))
    return [chgatr, `liblist -a ${lib} ; cl -v "CRTBNDCL PGM(${lib}/${name}) SRCSTMF(${stmf})"`];
  return [chgatr, `liblist -a ${lib} ; cl -v "CRTBNDRPG PGM(${lib}/${name}) SRCSTMF(${stmf})"`];
}

const LEVELS = [
  ['qsqlsrc/logger.sqltable.file'],
  ['qrpglesrc/logger.sqlrpgle.srvpgm'],
  ['qrpglesrc/date.sqlrpgle.srvpgm', 'qrpglesrc/errhdlsql.sqlrpgle.srvpgm', 'qrpglesrc/testmod.rpgle.srvpgm', 'qrpglesrc/testlog.rpgle.pgm'],
  ['qrpglesrc/testlog2.sqlrpgle.pgm', 'qrpglesrc/testsqlerr.sqlrpgle.pgm'],
];
/** Seconds a command of the source takes on the IBM i */
const SECONDS = { 'logger.sqltable.file': 3, 'logger.sqlrpgle.srvpgm': 14, 'date.sqlrpgle.srvpgm': 11, 'errhdlsql.sqlrpgle.srvpgm': 9, 'testmod.rpgle.srvpgm': 5, 'testlog.rpgle.pgm': 4, 'testlog2.sqlrpgle.pgm': 8, 'testsqlerr.sqlrpgle.pgm': 7, 'hello.rpgle.pgm': 2, 'testcl.clle.pgm': 2, 'orders.pf.file': 2 };

const local_iso = date => {
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}000`;
};

/**
 * A finished build: `sources` (names without library) by level from LEVELS, `failed`: the source whose compile failed
 * (the build stops after its level). Returns the compile list.
 */
export function finished_build(start, levels, { failed, branch = 'main', commit = '3f2a1c9e5b', package_name } = {}) {
  let clock = start.getTime() + 20_000;
  let stopped = false;
  const compiles = [];
  for (const [index, names] of levels.entries()) {
    const sources = names.map(name => {
      const source = full(name);
      const seconds = SECONDS[name.split('/').pop()] ?? 4;
      let status = stopped ? 'new' : 'success';
      const cmds = commands_of(source).map((cmd, n) => {
        if (status !== 'success')
          return { cmd, status: 'new' };
        const started = new Date(clock);
        clock += (n === 0 ? 0.3 : seconds * (0.8 + ((index + n) % 3) * 0.15)) * 1000;
        if (name === failed && n === 1) {
          status = 'failed';
          return { cmd, status: 'failed', started: local_iso(started), updated: local_iso(new Date(clock)), 'exit-code': '1',
            stderr: 'CPF0001: Error found on CRTSQLRPGI command.', joblog: 'SQL0206 Column or global variable TEXT not found.\nSQL0312 Variable TEXT not defined or not usable.\nSQL7032 SQL package TESTSQLERR in PROUZALIB not created.' };
        }
        return { cmd, status: 'success', started: local_iso(started), updated: local_iso(new Date(clock)), 'exit-code': '0', joblog: `CPC2206 Ownership of object ${name.split('/').pop().split('.')[0].toUpperCase()} changed.` };
      });
      return { source, cmds, status, ignore: false };
    });
    compiles.push({ level: index + 1, sources });
    // A failed source stops the build after its level
    if (sources.some(item => item.status === 'failed'))
      stopped = true;
  }
  const list = { timestamp: local_iso(start).replace('T', ' '), compiles, git: { branch, commit } };
  if (package_name)
    list.package = package_name;
  return list;
}


/** About a month of builds in .obi/build-history, the newest `hours_ago` hours before now */
export function create_build_history(root, now = new Date()) {
  const day = 24 * 3600 * 1000;
  const builds = [];
  for (let i = 0; i < 26; i++) {
    const start = new Date(now.getTime() - (31 - i * 1.2) * day);
    start.setHours(8 + (i * 3) % 9, (i * 17) % 60, (i * 7) % 60, 0);
    const pick = i % 4;
    const levels = pick === 0 ? LEVELS
      : pick === 1 ? [['qrpglesrc/testsqlerr.sqlrpgle.pgm']]
      : pick === 2 ? [['qrpglesrc/date.sqlrpgle.srvpgm', 'qrpglesrc/testlog.rpgle.pgm'], ['qrpglesrc/testsqlerr.sqlrpgle.pgm']]
      : [['qrpglesrc/testmod.rpgle.srvpgm', 'qcllesrc/testcl.clle.pgm'], ['qrpglesrc/testlog2.sqlrpgle.pgm']];
    const failed = (i % 5 === 1 || i % 7 === 2) ? 'qrpglesrc/testsqlerr.sqlrpgle.pgm' : i % 9 === 4 ? 'qrpglesrc/date.sqlrpgle.srvpgm' : undefined;
    const on_branch = i % 6 === 3;
    builds.push(finished_build(start, levels, { failed, branch: on_branch ? 'feature/ABC-123' : 'main', package_name: on_branch ? 'ABC-123' : undefined }));
  }
  // The last build, two hours ago: testsqlerr failed (the Explorer shows it with "!")
  builds.push(finished_build(new Date(now.getTime() - 2 * 3600 * 1000), [['qrpglesrc/date.sqlrpgle.srvpgm'], ['qrpglesrc/testsqlerr.sqlrpgle.pgm']], { failed: 'qrpglesrc/testsqlerr.sqlrpgle.pgm' }));

  for (const [i, list] of builds.entries()) {
    const folder = path.join(root, '.obi/build-history', list.timestamp.replace(/:/g, '.').replace(' ', '_'));
    write(folder, 'compile-list.json', list);
    write(folder, 'timing.json', { upload_ms: 1800 + (i % 5) * 400, build_list_ms: 900 + (i % 3) * 300, run_ms: 30_000 + (i % 7) * 9000, download_ms: 2500 + (i % 4) * 700, total_ms: 38_000 + (i % 7) * 10_000 });
  }
}


'use strict';
// Finds the game, starts it with KOVAX's own engine and watches it until it is gone. The game's folder is only ever read.
const fs = require('node:fs'),
  path = require('node:path'),
  { spawn, execFile } = require('node:child_process'),
  log = require('./log');
const there = f => {
  try {
    return !!f && fs.existsSync(f);
  } catch {
    return false;
  }
};
const json = f => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};
const GAMES = ['game_scarlett_master.exe', 'game_scarlett.exe'];

const ENGINE = 'KOVAX-Engine.exe';
function gameIn(dir) {
  for (const d of [dir, path.join(dir, 'game')]) for (const n of GAMES) if (there(path.join(d, n))) return path.join(d, n);
  try {
    for (const n of fs.readdirSync(dir)) if (/^game_scarlett.*\.exe$/i.test(n)) return path.join(dir, n);
  } catch {
    /* not a folder */
  }
  return '';
}
// settings: { home: the KOVAX folder, game: the exe you chose, console: s, x or nothing, extra: start options of your own }
function detect(settings) {
  const home = settings.home || '',
    about = json(path.join(home, 'version.json')),
    exe = path.join(home, 'engine', ENGINE),
    r = {
      runner: '',
      runnerDir: '',
      runnerVersion: '',
      game: '',
      console: 'series-s',
      chosen: false,
      extra: [],
      env: {},
      data: '',
      notes: [],
    };
  if (about && there(exe)) Object.assign(r, { runner: exe, runnerDir: path.dirname(exe), runnerVersion: about.engine || '' });
  if (/\.exe$/i.test(settings.game || '') && there(settings.game)) r.game = settings.game;
  r.console = { s: 'series-s', x: 'series-x' }[settings.console] || 'series-s';
  r.chosen = !!settings.console;
  r.extra =
    String(settings.extra || '')
      .match(/"[^"]*"|\S+/g)
      ?.map(a => a.replace(/^"|"$/g, '')) ?? [];
  // straight to the menu. What stands behind -- goes to the game itself
  if (settings.skip && !r.extra.includes('--')) r.extra.push('--', '-skipToIIS');
  if (there(path.join(home, 'data'))) r.data = path.join(home, 'data');
  if (!r.runner) r.notes.push('The engine is not set up yet. Open Performance and press Set up KOVAX.');
  if (!r.game)
    r.notes.push(
      settings.game
        ? 'The game is not where it was. Choose it again.'
        : 'The game was not found yet. Press Find my game, or choose it yourself.',
    );
  return r;
}
function command(d) {
  return { file: d.runner, args: ['run', d.game, '--execute', '--console', d.console, ...d.extra], cwd: d.runnerDir, env: d.env };
}

function check(d) {
  const list = [];
  const add = (name, ok, detail) => list.push({ name, ok, detail });
  add('Engine', !!d.runner, d.runner ? `${d.runner}${d.runnerVersion ? `, version ${d.runnerVersion}` : ''}` : 'Not set up yet');
  let size = 0,
    exe = false;
  if (d.game)
    try {
      size = fs.statSync(d.game).size;
      const h = fs.openSync(d.game, 'r'),
        b = Buffer.alloc(2);
      fs.readSync(h, b, 0, 2, 0);
      fs.closeSync(h);
      exe = b.toString() === 'MZ';
    } catch {
      /* reported below */
    }
  add(
    'Game file',
    !!d.game && exe && size > 1e6,
    d.game
      ? exe && size > 1e6
        ? `${d.game}, ${Math.round(size / 1048576)} MB`
        : `${d.game} does not look like the game`
      : 'Not found',
  );
  add('Save folder', !!d.data, d.data || 'Appears after the first launch');
  return { list, ready: !!d.runner && list[1].ok };
}

const POWER = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'tasklist.exe') : '';
// The game is open while the engine is. The engine also prepares shaders, as a process of the same name: that one is not the game, so its
// number is left out
const helpers = new Set();
const pidIn = (list, name, skip = helpers) => {
  const row = new RegExp(`^"${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}","(\\d+)"`, 'gim');
  for (const m of String(list).matchAll(row)) if (!skip.has(Number(m[1]))) return Number(m[1]);
  return null;
};
function running(name = ENGINE) {
  return new Promise(done => {
    if (!POWER) return done(null);
    execFile(POWER, ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000, maxBuffer: 8e6 }, (e, out) =>
      done(e ? null : pidIn(out, name)),
    );
  });
}

// Windows' own numbers for why a program ended, in words
const reason = c =>
  ({
    0xc0000005: 'it reached for memory that was not there',
    0xc0000409: 'it stopped itself',
    0xc00000fd: 'it ran out of stack',
    0xc0000374: 'its memory was damaged',
    0xc000013a: 'it was closed from outside',
    0xc0000017: 'Windows had no memory left',
    0xc000012d: 'Windows had no memory left',
    0x887a0005: 'the graphics driver stopped',
    0x887a0006: 'the graphics driver stopped',
  })[c >>> 0] || `code ${c}`;
// The next start writes over game.log, so what a crash left behind gets a name of its own. The last five stay
function keepCrash(file, dir, late, more = []) {
  const mark = path.join(dir, 'game.crashed');
  if (!there(mark) || (late && !there(file))) return;
  try {
    const name = `crash-${new Date(Number(fs.readFileSync(mark, 'utf8').split(' ')[1]) || Date.now()).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.log`,
      parts = [fs.readFileSync(file, 'utf8').slice(-400000)];
    for (const f of more) if (there(f)) parts.push(`\n\n==== ${path.basename(f)}\n${fs.readFileSync(f, 'utf8').slice(-200000)}`);
    fs.writeFileSync(path.join(dir, name), parts.join(''));
    fs.rmSync(mark, { force: true });
    for (const f of fs
      .readdirSync(dir)
      .filter(f => /^crash-.*\.log$/.test(f))
      .sort()
      .slice(0, -5))
      fs.rmSync(path.join(dir, f), { force: true });
  } catch (e) {
    log.error('crash log', e);
  }
}

// One launch at a time. States: idle, checking, launching, running, failed
class Launcher {
  constructor(tell, logs) {
    this.tell = tell;
    this.logs = logs;
    this.state = { step: 'idle', text: '' };
    this.child = null;
    this.name = 'KOVAX';
    this.stopping = false;
  }
  set(step, text, more = {}) {
    this.state = { step, text, at: Date.now(), ...more };
    log.info('launch', step, text);
    this.tell(this.state);
  }
  async start(settings, chosen) {
    if (this.child || ['checking', 'launching'].includes(this.state.step)) return this.state;
    this.set('checking', 'Checking the game');
    const d = chosen || detect(settings),
      c = check(d);
    if (!c.ready) {
      const bad = c.list.find(i => !i.ok && /Engine|Game/.test(i.name));
      this.set('failed', `${bad.name}: ${bad.detail}`);
      return this.state;
    }
    const already = await running(path.basename(d.runner));
    if (already) {
      this.set('running', 'The game is already open', { outside: true });
      this.watch(path.basename(d.runner));
      return this.state;
    }
    const cmd = command(d);
    try {
      const w = this.before?.(d) || {};
      if (w.all) {
        cmd.args = w.all;
        cmd.env = {};
      }
      Object.assign(cmd.env, w.env);
      for (const k of w.unset || []) delete cmd.env[k];
      for (let i = 0; i < (w.args || []).length; i += 2) {
        const j = cmd.args.indexOf(w.args[i]);
        if (j > 0) cmd.args.splice(j, 2);
        const end = cmd.args.indexOf('--');
        cmd.args.splice(end > 0 ? end : cmd.args.length, 0, w.args[i], w.args[i + 1]);
      }
      if (w.file) {
        cmd.file = w.file;
        cmd.cwd = w.cwd;
      }
    } catch (e) {
      this.set('failed', e.message);
      return this.state;
    }
    cmd.env.LARP_LOG ??= 'info';
    cmd.env.NO_COLOR ??= '1';
    log.info('command', ...[cmd.file, cmd.args.join(' ')], `${Object.keys(cmd.env).length} settings`);
    this.set('launching', `Starting ${this.name}`);
    // the engine writes straight into the log file, so the game carries on untouched if this window is closed
    const file = path.join(this.logs, 'game.log');
    keepCrash(file, this.logs, true);
    let fd;
    try {
      fd = fs.openSync(file, 'w');
    } catch {
      fd = 'ignore';
    }
    const tail = () => {
      try {
        const n = fs.statSync(file).size,
          h = fs.openSync(file, 'r'),
          b = Buffer.alloc(Math.min(n, 60000));
        fs.readSync(h, b, 0, b.length, Math.max(0, n - b.length));
        fs.closeSync(h);
        return b.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
      } catch {
        return '';
      }
    };
    const env = { ...process.env, ...cmd.env };
    for (const k of Object.keys(env)) if (/^ELECTRON_|^NODE_/.test(k)) delete env[k];
    let child;
    try {
      child = spawn(cmd.file, cmd.args, { cwd: cmd.cwd, env, windowsHide: true, stdio: ['ignore', fd, fd], detached: true });
      if (fd !== 'ignore') fs.closeSync(fd);
    } catch (e) {
      this.after?.(false);
      this.set('failed', `Windows would not start ${this.name}: ${e.message}`);
      return this.state;
    }
    this.child = child;
    child.unref();
    const begun = Date.now(),
      hear = setInterval(() => {
        if (this.child !== child || this.state.step !== 'launching') return clearInterval(hear);
        if (/^mapped at|^title dll|^bound\s+game_scarlett/m.test(tail()) || Date.now() - begun > 25000)
          this.set('running', 'Game running', { since: Date.now() });
      }, 500);
    child.on('error', e => {
      this.child = null;
      this.after?.(false);
      this.set(
        'failed',
        e.code === 'ENOENT' ? 'The engine is gone. Press Check and repair' : `Windows would not start ${this.name}: ${e.message}`,
      );
    });
    child.on('exit', code => {
      clearInterval(hear);
      if (this.child !== child) return;
      this.child = null;
      this.after?.(true);
      if (this.stopping) {
        this.stopping = false;
        return this.set('idle', 'Game stopped', { ended: true, stopped: true });
      }
      const ran = this.state.since ? Date.now() - this.state.since : 0;
      if (this.state.step === 'launching' || (code && ran < 15000)) {
        const t = tail(),
          why = t
            .split(/\r?\n/)
            .filter(l => /error|fail|panic|missing|not found/i.test(l))
            .pop();
        this.set('failed', `${this.name} closed again straight away${code === null ? '' : `, code ${code}`}`, {
          quick: ran < 4000 && Date.now() - begun < 9000,
          detail: (why || t.trim().split('\n').pop() || 'It gave no reason').slice(0, 400),
        });
      } else {
        const why = code ? reason(code) : '';
        if (code) {
          log.info('crash', `code ${code} (0x${(code >>> 0).toString(16)}), after ${Math.round(ran / 1000)} s`);
          fs.writeFileSync(path.join(this.logs, 'game.crashed'), `${code} ${Date.now()}`);
          keepCrash(file, this.logs, false, [path.join(cmd.cwd, 'vise.log')]);
        }
        this.set('idle', code ? `The game crashed: ${why}. Its log is kept under Logs` : 'The game closed', {
          ended: true,
          crashed: !!code,
          code: code ? `0x${(code >>> 0).toString(16)}` : '',
          ran: Math.round(ran / 1000),
        });
      }
    });
    return this.state;
  }
  // Asks the game to close, the way its own X button does. Only when it does not answer is it ended by Windows
  async stop(settings, ms = 7000) {
    const d = detect(settings),
      n = d.runner ? path.basename(d.runner) : ENGINE,
      pid = this.child?.pid || (await running(n));
    if (!pid) {
      if (['running', 'launching'].includes(this.state.step)) this.set('idle', 'The game is not running', { ended: true });
      return false;
    }
    const alive = () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch (e) {
          return e.code === 'EPERM';
        }
      },
      tell = force =>
        process.platform === 'win32'
          ? new Promise(ok =>
              execFile(
                path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
                ['/PID', String(pid), ...(force ? ['/T', '/F'] : [])],
                { windowsHide: true, timeout: 8000 },
                () => ok(),
              ),
            )
          : Promise.resolve(process.kill(pid, force ? 'SIGKILL' : 'SIGTERM'));
    this.stopping = true;
    const s = this.state;
    this.set('stopping', 'Closing the game', { since: s.since, outside: s.outside });
    log.info('stop', pid);
    try {
      await tell(false);
      for (let t = Date.now(); alive() && Date.now() - t < ms;) await new Promise(r => setTimeout(r, 200));
      if (alive()) {
        log.info('stop', 'no answer, ending it');
        await tell(true);
        for (let t = Date.now(); alive() && Date.now() - t < 6000;) await new Promise(r => setTimeout(r, 200));
      }
    } catch (e) {
      log.error('stop', e);
    }
    if (alive()) {
      this.stopping = false;
      this.set('running', 'Game running', { since: s.since, outside: s.outside });
      throw Object.assign(Error('Windows would not close the game. Close it with Task Manager'), { told: true });
    }
    return true;
  }
  async resume(settings) {
    const d = detect(settings),
      n = d.runner && path.basename(d.runner);
    if (n && (await running(n))) {
      this.set('running', 'The game is already open', { outside: true });
      this.watch(n);
    }
  }
  watch(name) {
    clearInterval(this.timer);
    this.timer = setInterval(async () => {
      if (await running(name)) return;
      clearInterval(this.timer);
      this.after?.(true);
      const s = this.stopping;
      this.stopping = false;
      this.set('idle', s ? 'Game stopped' : 'The game closed', { ended: true, stopped: s });
    }, 4000);
  }
}
module.exports = { helpers, pidIn, ENGINE, detect, check, command, running, gameIn, reason, keepCrash, Launcher };

'use strict';
// Video memory. Windows counts what is in use, for Radeon and GeForce alike; the small program bin/meter.exe reads that every few seconds and never touches
// the game. When it gets tight KOVAX makes its own window lighter and tells you once. The game's textures are only ever lowered for the next start, and
// only if you switched that on.
const { spawn } = require('node:child_process'),
  path = require('node:path'),
  fs = require('node:fs');
const START = { on: true, limit: 0, budget: 0, warn: true, tidy: true, textures: false, drop: false },
  NEAR = 0.88,
  CALM = 0.82;
class Vram {
  constructor(o) {
    this.o = o;
    this.clear();
  }
  clear() {
    this.lean = !!this.lean;
    this.level = 'ok';
    this.hits = 0;
    this.rest = 0;
    this.told = false;
    this.low = 0;
    this.last = null;
    this.budget = null;
    this.peak = 0;
  }
  get set() {
    return this.o.set();
  }
  // how much of the card KOVAX may plan with. The engine keeps its textures and pipelines inside it; the lower of this and what Windows allows holds
  budgetArgs() {
    const b = this.set.budget;
    return b >= 4 ? ['--card-budget', String(Math.round(b * 1024))] : [];
  }
  // what counts as full: your own limit, else what Windows lets the game have, else nearly all of the card
  limit(total) {
    const own = this.set.limit * 1024;
    if (own >= 1024) return total > 0 ? Math.min(own, total) : own;
    return total > 0 ? Math.round(total * 0.94) : 0;
  }
  feed(m) {
    if (!m || !(m.used > 0) || !(m.total > 0)) return;
    this.last = { ...m, at: Date.now() };
    this.peak = Math.max(this.peak, m.used);
    const b = this.budget && Date.now() - this.budget.at < 15000 ? this.budget : null,
      part = Math.max(m.used / this.limit(m.total), b && !(this.set.limit > 0) ? b.used / b.may : 0);
    this.part = part;
    if (part >= 1) {
      this.hits++;
      this.rest = 0;
    } else if (part < CALM) {
      this.rest++;
      this.hits = 0;
    } else this.hits = Math.max(0, this.hits - 1);
    const was = this.level;
    if (this.hits >= 3) this.level = 'full';
    else if (this.level === 'full' ? this.rest >= 6 : part < NEAR) this.level = 'ok';
    else if (this.level !== 'full') this.level = 'near';
    if (this.level === 'full') this.low++;
    if (this.level === 'full' && this.set.warn && !this.told) {
      this.told = true;
      this.o.warn(this.last, this.limit(m.total));
    }
    const lean = this.level === 'full' && this.set.tidy;
    if (lean !== this.lean) {
      this.lean = lean;
      this.o.lean(lean);
    }
    if (was !== this.level) this.o.change(this.state());
  }
  // from inside the game: what it holds and what Windows lets it have
  game(used, may) {
    if (used > 0 && may > 0) this.budget = { used, may, at: Date.now() };
  }
  start() {
    if (this.child || !this.set.on || this.failed >= 2) return;
    const f = this.o.program();
    if (!f) return;
    let rest = '';
    const c = (this.child = spawn(f, ['5', ...this.o.names()], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }));
    c.stdin.on('error', () => {});
    c.stdout.on('data', d => {
      rest += d;
      const l = rest.split('\n');
      rest = l.pop().slice(-500);
      for (const t of l) {
        let j;
        try {
          j = JSON.parse(t);
        } catch {
          continue;
        }
        this.busy = j.busy;
        this.feed(j);
      }
    });
    const end = () => {
      if (this.child !== c) return;
      this.child = null;
      this.failed = (this.failed || 0) + 1;
    };
    c.on('error', end);
    c.on('exit', end);
  }
  // the game closed. If it was full for longer than a minute, and you allow it, KOVAX starts one texture step lower next time
  stop() {
    const c = this.child;
    this.child = null;
    try {
      c?.stdin.end();
      c?.kill();
    } catch {
      /* gone */
    }
    const long = this.low >= 12;
    if (this.lean) {
      this.lean = false;
      this.o.lean(false);
    }
    this.clear();
    return long;
  }
  state() {
    return {
      ...this.set,
      planned: this.set.budget || 0,
      level: this.level,
      last: this.last && Date.now() - this.last.at < 20000 ? this.last : null,
      budget: this.budget && Date.now() - this.budget.at < 15000 ? this.budget : null,
      limitMb: this.last ? this.limit(this.last.total) : 0,
      lean: !!this.lean,
      reads: !!this.child,
    };
  }
}
const program = () => {
  if (process.env.KX_METER) return process.env.KX_METER;
  if (process.platform !== 'win32') return '';
  const f = path.join(__dirname, '../../bin/meter.exe');
  return [f.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'), f].find(x => fs.existsSync(x)) || '';
};
module.exports = { Vram, START, program };

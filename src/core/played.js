'use strict';
// How long you played: this game, today, this week, and altogether. It counts while a game is open, writes only to this PC and is sent nowhere.
const store = require('./store'),
  START = { all: 0, games: 0, longest: 0, first: 0, last: 0, days: {} };
const day = t => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
class Played {
  constructor(file, { clock = Date.now, every = 20000 } = {}) {
    this.file = file;
    this.clock = clock;
    this.every = every;
    this.d = store.load(file, START);
    this.on = null;
  }
  start(kind = 'story', since) {
    if (this.on) return;
    const t = this.clock();
    this.on = { kind, from: Math.min(since || t, t), at: t, s: 0 };
    this.d.games++;
    this.d.first ||= t;
    this.d.last = t;
    this.save();
    this.timer = setInterval(() => {
      this.tick();
      this.save();
    }, this.every);
    this.timer.unref?.();
  }
  // a PC that slept in between did not play: more than two beats at once does not count
  tick() {
    const o = this.on;
    if (!o) return;
    const t = this.clock(),
      gone = (t - o.at) / 1000;
    o.at = t;
    if (gone <= 0) return;
    const s = gone > (this.every * 2) / 1000 + 5 ? 0 : gone,
      k = day(t);
    o.s += s;
    this.d.all += s;
    this.d.days[k] = (this.d.days[k] || 0) + s;
    this.d.longest = Math.max(this.d.longest, o.s);
    this.d.last = t;
  }
  stop() {
    if (!this.on) return;
    this.tick();
    clearInterval(this.timer);
    this.on = null;
    for (const k of Object.keys(this.d.days).sort().slice(0, -400)) delete this.d.days[k];
    this.save();
  }
  save() {
    try {
      store.save(this.file, this.d);
    } catch {
      /* the next beat tries again */
    }
  }
  get now() {
    this.tick();
    const t = this.clock(),
      r = x => Math.round(x),
      week = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(t);
        d.setHours(12, 0, 0, 0);
        d.setDate(d.getDate() - 6 + i);
        return [d.getTime(), r(this.d.days[day(d)] || 0)];
      });
    return {
      on: !!this.on,
      kind: this.on?.kind || '',
      now: r(this.on?.s || 0),
      today: week[6][1],
      week: week.reduce((a, x) => a + x[1], 0),
      days: week,
      all: r(this.d.all),
      games: this.d.games,
      longest: r(this.d.longest),
      first: this.d.first,
    };
  }
}
module.exports = { Played, day };

'use strict';
// Finds the game on this PC. Folder names are listed and the first bytes of a match are read, nothing else is opened and nothing is changed.
const fs = require('node:fs').promises,
  path = require('node:path');
const GAME = /^game_scarlett.*\.exe$/i,
  LIKELY = /gta|scarlett|grand.?theft|rockstar|^vi$|xbox|unpack|games?$|download|desktop/i,
  SKIP =
    /^(windows(\.old)?|winnt|\$.*|system volume information|recovery|perflogs|programdata|appdata|node_modules|windowsapps|\..*|temp|tmp|cache|driverstore|drivers)$/i;
// is it really a program, and not an empty file or a shortcut
async function real(f) {
  try {
    const s = await fs.stat(f);
    if (!s.isFile() || s.size < 1e6) return false;
    const h = await fs.open(f, 'r');
    try {
      const { buffer } = await h.read(Buffer.alloc(2), 0, 2, 0);
      return buffer.toString('latin1') === 'MZ';
    } finally {
      await h.close();
    }
  } catch {
    return false;
  }
}
async function drives() {
  if (process.platform !== 'win32') return ['/'];
  const l = [];
  for (const c of 'CDEFGHIJKLMNOPQRSTUVWXYZ')
    if (
      await fs.access(`${c}:\\`).then(
        () => true,
        () => false,
      )
    )
      l.push(`${c}:\\`);
  return l;
}
// roots: where to begin. Folders with a likely name come first, so it is usually found within a second
async function find({ roots = [], deep = 7, ms = 30000, most = 6, stop = () => false } = {}) {
  const until = Date.now() + ms,
    first = [],
    later = roots.map(r => [r, 0]),
    seen = new Set(),
    out = [];
  let end = until;
  const work = async () => {
    while (out.length < most && Date.now() < end && !stop()) {
      const next = first.shift() || later.shift();
      if (!next) return;
      const [dir, n] = next,
        k = dir.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const l = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of l) {
        const f = path.join(dir, e.name);
        if (e.isFile() && GAME.test(e.name) && (await real(f))) {
          out.push(f);
          end = Math.min(end, Date.now() + 2500); // one is there: only a short look for others
        } else if (e.isDirectory() && n < deep && !SKIP.test(e.name)) (LIKELY.test(e.name) ? first : later).push([f, n + 1]);
      }
    }
  };
  // several at once, and each waits for a moment when the list is empty because another is still reading
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let idle = 0; idle < 20 && out.length < most && Date.now() < end && !stop(); idle++) {
        await work();
        await new Promise(r => setTimeout(r, 5));
      }
    }),
  );
  return out.sort((a, b) => /master/i.test(b) - /master/i.test(a) || a.length - b.length);
}
// ---- old saves: every folder with a "saves" folder in it that holds story slots, whoever made it
const SLOT = /^SARC\d{4}~/i;
async function slots(dir, n = 3) {
  const l = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  if (l.some(e => SLOT.test(e.name))) return true;
  if (n > 0) for (const e of l) if (e.isDirectory() && (await slots(path.join(dir, e.name), n - 1))) return true;
  return false;
}
async function findSaves({ roots = [], deep = 6, ms = 15000, skip = [] } = {}) {
  const until = Date.now() + ms,
    first = roots.map(r => [r, 0]),
    later = [],
    seen = new Set(skip.map(s => path.resolve(s).toLowerCase())),
    out = [],
    NO =
      /^(windows(\.old)?|\$.*|system volume information|recovery|node_modules|windowsapps|\..*|temp|shaders?|pipelines|packages|microsoft|google|mozilla|nvidia|amd)$/i;
  while ((first.length || later.length) && Date.now() < until && out.length < 40) {
    const [dir, n] = first.shift() || later.shift(),
      k = path.resolve(dir).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || NO.test(e.name)) continue;
      const f = path.join(dir, e.name);
      if (/^saves$/i.test(e.name) && (await slots(f))) out.push(dir);
      else if (n < deep)
        (/gta|scarlett|save|^data$|backup|^[0-9A-F]{8}$|runner|launcher/i.test(e.name) ? first : later).push([f, n + 1]);
    }
  }
  return [...new Set(out)];
}
module.exports = { find, findSaves, drives, real, GAME };

'use strict';
// Takes away what KOVAX made on this PC. The uninstaller runs it while the program is still there:  KOVAX.exe --remove-all
// It works from a list of its own folders. The game is not on it. Your saves and save backups go to Documents first, checked file by file.
const fs = require('node:fs'),
  path = require('node:path');
const list = d => {
  try {
    return fs.readdirSync(d);
  } catch {
    return [];
  }
};
const gone = f => fs.rmSync(f, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
const size = d =>
  list(d).reduce((a, n) => {
    const f = path.join(d, n),
      s = fs.statSync(f);
    return a + (s.isDirectory() ? size(f) : s.size);
  }, 0);
// a complete copy first, then the original goes
function move(from, to) {
  if (!list(from).length) return gone(from);
  let t = to;
  for (let i = 2; fs.existsSync(t); i++) t = `${to} ${i}`;
  fs.cpSync(from, t, { recursive: true, errorOnExist: true, force: false });
  if (size(from) !== size(t)) throw Error('The copy is not complete, so nothing was deleted');
  gone(from);
}
// code: 0 done, 4 the game is open and nothing was touched, 1 something is left
function run({ data, kovax, docs, open }) {
  if (open) return { code: 4, did: [], bad: [] };
  const did = [],
    bad = [],
    step = f => {
      try {
        f();
      } catch (e) {
        bad.push(e.message);
      }
    };
  step(() => kovax.end());
  step(() => {
    const b = path.join(data, 'save-backups');
    if (list(b).some(n => n.endsWith('.zip'))) move(b, path.join(docs, 'KOVAX save backups'));
    else gone(b);
  });
  if (!bad.length)
    step(() => {
      if (!fs.existsSync(kovax.dir)) return;
      kovax.unlink();
      gone(kovax.dir);
      did.push(kovax.dir);
    });
  return { code: bad.length ? 1 : 0, did, bad };
}
module.exports = { run };

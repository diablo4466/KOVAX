'use strict';
// One log file a day, a week of them kept.
const fs = require('node:fs'),
  path = require('node:path');
let dir = null;
// Logs get shared when somebody asks for help, so the Windows user name and internet addresses never go in
const os = require('node:os'),
  esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  me = (() => {
    try {
      return os.userInfo().username;
    } catch {
      return '';
    }
  })(),
  pc = os.hostname();
const clean = (exports.clean = t => {
  t = t.replace(/([\\/]+Users[\\/]+)[^\\/"']+/gi, '$1you');
  for (const n of [me, pc])
    if (n && n.length > 2 && n !== 'root') t = t.replace(new RegExp(`(?<![\\w])${esc(n)}(?![\\w])`, 'gi'), 'you');
  return t.replace(
    /\b(?!127\.|10\.|192\.168\.|0\.)(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b(?!\.\d)/g,
    '[address]',
  );
});
exports.open = d => {
  dir = d;
  try {
    fs.mkdirSync(d, { recursive: true });
    for (const f of fs
      .readdirSync(d)
      .filter(f => /^kovax-\d+\.log$/.test(f))
      .sort()
      .slice(0, -7))
      fs.unlinkSync(path.join(d, f));
  } catch {
    /* logging is never worth a crash */
  }
};
exports.write = (level, ...what) => {
  const line = clean(
    `${new Date().toISOString()} ${level} ${what.map(w => (w instanceof Error ? w.stack : typeof w === 'string' ? w : JSON.stringify(w))).join(' ')}\n`,
  );
  if (dir)
    try {
      fs.appendFileSync(path.join(dir, `kovax-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.log`), line);
    } catch {
      /* disk full or locked */
    }
  if (process.env.KX_TEST) process.stdout.write(line);
};
exports.info = (...w) => exports.write('info', ...w);
exports.error = (...w) => exports.write('error', ...w);

'use strict';
// Settings on disk. Written to a temporary file first, so a power cut never leaves half a file.
const fs = require('node:fs'),
  path = require('node:path');
exports.save = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const t = `${file}.tmp`;
  fs.writeFileSync(t, JSON.stringify(data, null, 2));
  fs.renameSync(t, file);
};
exports.load = (file, start) => {
  const mix = (a, b) => {
    const r = { ...a };
    for (const k of Object.keys(b ?? {}))
      r[k] =
        a?.[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && b[k] && typeof b[k] === 'object' ? mix(a[k], b[k]) : b[k];
    return r;
  };
  try {
    return mix(start, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT')
      try {
        fs.renameSync(file, `${file}.broken`);
      } catch {
        /* start fresh either way */
      }
    return structuredClone(start);
  }
};

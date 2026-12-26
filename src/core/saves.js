'use strict';
// Story saves: look, back up, put back. Every backup is a zip with a list of checksums inside.
// Putting one back always makes a safety copy first, checks every file afterwards, and undoes itself if anything is off.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  Zip = require('adm-zip'),
  store = require('./store'),
  log = require('./log');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out);
    else if (e.isFile()) out.push(path.relative(base, f).split(path.sep).join('/'));
  }
  return out;
}
function folders(data) {
  const r = [];
  try {
    for (const t of fs.readdirSync(data, { withFileTypes: true })) {
      const s = path.join(data, t.name, 'saves');
      if (t.isDirectory() && fs.existsSync(s)) r.push(s);
    }
  } catch {
    /* no data folder yet */
  }
  return r;
}

// SARC0000~hash/v36/{0,1}: file 1 is the header the game's own load screen reads
function header(b) {
  if (!b || b.length < 40) return {};
  const t = b.readUInt32LE(16),
    title = b
      .subarray(36, 164)
      .toString('utf16le')
      .split('\0')[0]
      .replace(/[\u0000-\u001f]/g, '')
      .trim();
  return { title, savedAt: t > 1.5e9 && t < 4e9 ? t * 1000 : 0 };
}
function kind(name) {
  const n = name.split('~')[0],
    m = /^(SARC|SIXM)(\d{4})$/.exec(n);
  if (m) return { type: 'slot', label: m[2] === '0015' ? 'Autosave' : `Save slot ${Number(m[2]) + 1}`, mod: m[1] === 'SIXM' };
  return { type: 'profile', label: n === 'Player' ? 'Player profile' : /Settings/i.test(n) ? 'Settings profile' : n };
}
function list(data) {
  const r = [];
  for (const root of folders(data)) {
    let files;
    try {
      files = walk(root);
    } catch {
      continue;
    }
    const slots = new Map();
    for (const f of files) {
      const p = f.split('/'),
        i = p.findIndex(x => x.includes('~'));
      if (i < 0) continue;
      const k = p.slice(0, i + 1).join('/');
      (slots.get(k) || slots.set(k, []).get(k)).push(f);
    }
    for (const [k, fsl] of slots) {
      let size = 0,
        changed = 0,
        head = {};
      const versions = [...new Set(fsl.map(f => f.slice(k.length + 1).split('/')[0]))]
        .filter(v => /^v\d+$/.test(v))
        .sort((a, b) => b.slice(1) - a.slice(1));
      for (const f of fsl)
        try {
          const s = fs.statSync(path.join(root, f));
          size += s.size;
          changed = Math.max(changed, s.mtimeMs);
        } catch {
          /* the game may be writing */
        }
      try {
        head = header(fs.readFileSync(path.join(root, k, versions[0], '1')));
      } catch {
        /* profiles differ */
      }
      const what = kind(k.split('/').pop());
      r.push({
        id: k,
        root,
        ...what,
        title: what.type === 'slot' ? head.title || '' : '',
        savedAt: what.type === 'slot' && head.savedAt ? head.savedAt : changed,
        changed,
        size,
        place: path.join(root, k),
        files: fsl.length,
      });
    }
  }
  return r.sort((a, b) => (a.type === 'slot' ? 0 : 1) - (b.type === 'slot' ? 0 : 1) || b.savedAt - a.savedAt);
}

class Backups {
  constructor(dir) {
    this.dir = dir;
    this.index = path.join(dir, 'index.json');
    fs.mkdirSync(dir, { recursive: true });
  }
  all() {
    const kept = store.load(this.index, { items: [] }).items.filter(i => fs.existsSync(path.join(this.dir, i.file)));
    return kept.sort((a, b) => b.made - a.made);
  }
  put(items) {
    store.save(this.index, { items });
  }
  file(id) {
    const i = this.all().find(x => x.id === id);
    if (!i) throw Error('That backup is gone');
    return { item: i, path: path.join(this.dir, i.file) };
  }
  make(root, why, name = '') {
    const files = walk(root);
    if (!files.length) throw Error('There is nothing to back up yet');
    const zip = new Zip(),
      sums = {};
    for (const f of files) {
      const b = fs.readFileSync(path.join(root, f));
      sums[f] = sha(b);
      zip.addFile(`saves/${f}`, b);
    }
    // the same files seen twice means the game was not half way through writing them
    for (const f of files)
      if (sha(fs.readFileSync(path.join(root, f))) !== sums[f])
        throw Error('The game is saving right now. Try again in a few seconds');
    const id = crypto.randomUUID(),
      made = Date.now(),
      slots = this.titles(f => sums[f] && fs.readFileSync(path.join(root, f)), files);
    zip.addFile('kovax-backup.json', Buffer.from(JSON.stringify({ kind: 'kovax-save-backup', version: 1, made, why, sums })));
    const stamp = new Date(made).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-'),
      file = `save-${stamp}-${id.slice(0, 4)}.zip`,
      tmp = path.join(this.dir, `${file}.tmp`);
    fs.writeFileSync(tmp, zip.toBuffer());
    this.read(tmp);
    fs.renameSync(tmp, path.join(this.dir, file));
    const item = {
      id,
      file,
      made,
      why,
      name: name || slots[0]?.title || 'Story save',
      slots,
      size: fs.statSync(path.join(this.dir, file)).size,
      files: files.length,
      finger: sha(JSON.stringify(Object.entries(sums).sort())),
    };
    this.put([item, ...this.all()]);
    log.info('backup', file, why);
    return item;
  }
  titles(read, files) {
    const r = [];
    for (const f of files) {
      const m = /(SARC\d{4})~[^/]+\/v\d+\/1$/.exec(f);
      if (m) {
        const h = header(read(f));
        r.push({ label: kind(m[1]).label, ...h });
      }
    }
    return r.sort((a, b) => b.savedAt - a.savedAt);
  }
  // Opens a zip and proves it is a whole save backup before anything else happens with it
  read(file) {
    let zip;
    try {
      zip = new Zip(file);
    } catch {
      throw Error('That file is not a readable zip');
    }
    const files = new Map();
    let info = null,
      total = 0;
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      const n = e.entryName.replaceAll('\\', '/');
      if (n === 'kovax-backup.json') {
        try {
          info = JSON.parse(e.getData().toString('utf8'));
        } catch {
          throw Error('The backup list inside is damaged');
        }
        continue;
      }
      const m = /^(?:.*\/)?saves\/(.+)$/.exec(n);
      if (!m) continue;
      const p = m[1];
      if (
        p.split('/').some(x => x === '..' || x === '.' || x === '' || /[:*?"<>|\0]/.test(x)) ||
        (total += e.header.size) > 512 * 1048576
      )
        throw Error('That backup holds file names or sizes that do not belong in a save');
      const b = e.getData();
      if (b.length !== e.header.size) throw Error('The backup is damaged');
      files.set(p, b);
    }
    if (![...files.keys()].some(f => /(SARC\d{4})~/.test(f))) throw Error('There is no story save in that file');
    if (info)
      for (const [f, s] of Object.entries(info.sums ?? {}))
        if (!files.has(f) || sha(files.get(f)) !== s) throw Error(`The backup is damaged: ${f}`);
    return { files, info };
  }
  restore(id, root) {
    const { path: file } = this.file(id),
      { files } = this.read(file); // 1: whole and readable
    const safety = this.make(root, 'before restore', 'Before a restore'); // 2: what you have now
    const next = `${root}.kovax-new`,
      old = `${root}.kovax-old`;
    fs.rmSync(next, { recursive: true, force: true });
    fs.rmSync(old, { recursive: true, force: true });
    for (const [f, b] of files) {
      const to = path.join(next, f);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, b);
    }
    const same = d => {
      const have = walk(d);
      return (
        have.length === files.size && have.every(f => files.has(f) && sha(fs.readFileSync(path.join(d, f))) === sha(files.get(f)))
      );
    };
    if (!same(next)) {
      fs.rmSync(next, { recursive: true, force: true });
      throw Error('The files did not come out right. Nothing was changed');
    }
    fs.renameSync(root, old); // 3: swap in one go
    try {
      fs.renameSync(next, root);
      if (!same(root)) throw Error('The restored files did not match');
    } catch (e) {
      fs.rmSync(root, { recursive: true, force: true });
      fs.renameSync(old, root);
      throw Error(`${e.message}. Your save was put back as it was`);
    }
    fs.rmSync(old, { recursive: true, force: true });
    log.info('restored', id);
    return { files: files.size, safety: safety.id };
  }
  rename(id, name) {
    const all = this.all(),
      i = all.find(x => x.id === id);
    if (!i) throw Error('That backup is gone');
    i.name =
      String(name)
        .replace(/[\u0000-\u001f]/g, '')
        .trim()
        .slice(0, 60) || i.name;
    this.put(all);
    return i;
  }
  remove(id) {
    const { path: f } = this.file(id);
    fs.unlinkSync(f);
    this.put(this.all().filter(x => x.id !== id));
  }
  take(file) {
    // a backup made here, or any zip with a whole saves folder in it
    const { files, info } = this.read(file),
      id = crypto.randomUUID(),
      name = `imported-${id.slice(0, 8)}.zip`;
    fs.copyFileSync(file, path.join(this.dir, name));
    const slots = this.titles(f => files.get(f), [...files.keys()]),
      item = {
        id,
        file: name,
        made: info?.made || fs.statSync(file).mtimeMs,
        why: 'imported',
        name: slots[0]?.title || path.basename(file, '.zip'),
        slots,
        size: fs.statSync(file).size,
        files: files.size,
      };
    this.put([item, ...this.all()]);
    return item;
  }
  give(id, to) {
    fs.copyFileSync(this.file(id).path, to);
  }
  auto(root, most = 30) {
    // only when something really changed
    const files = walk(root),
      finger = sha(JSON.stringify(files.map(f => [f, sha(fs.readFileSync(path.join(root, f)))]).sort())),
      all = this.all();
    if (all.some(i => i.finger === finger)) return null;
    const item = this.make(root, 'automatic');
    for (const i of this.all()
      .filter(x => x.why === 'automatic')
      .slice(most))
      this.remove(i.id);
    return item;
  }
}
module.exports = { list, folders, Backups, header };

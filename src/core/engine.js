'use strict';
// Sets the engine up. It fetches one known release of it from its own project page and checks its fingerprint, lets the script that comes with it
// fetch the graphics files from their makers (each is checked against a fingerprint and a signature there), and hands the finished folder to KOVAX.
// Whose work the engine is and under which licence: legal/THIRD_PARTY_NOTICES.md
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  zlib = require('node:zlib'),
  { spawn } = require('node:child_process'),
  net = require('./net'),
  DIR = path.join(__dirname, '../../assets/panel');
let REL = {
  version: '0.6.0',
  url: 'https://github.com/recompdev/tequila/releases/download/v0.6.0/tequila-win64.zip',
  sha: '08cf558593c71af8e68f7eaab64605a9005c1ac2500d3b6293f83d277940fea6',
  size: 27392461,
  exe: 'tequila.exe',
};
if (process.env.KX_ENGINE && (process.defaultApp || !process.versions.electron))
  REL = { ...REL, ...JSON.parse(process.env.KX_ENGINE) };
const KEEP = /^(shader-replace|licenses)\/|^(LICENSE|ATTRIBUTION\.md|scripts\/get-runtimes\.ps1)$/,
  WANT = ['D3D12', 'DLSS', 'DLSSRR', 'Streamline', 'MFG', 'SDL3'],
  told = t => Object.assign(Error(t), { told: true });
const THEME =
  'bg=#0b0513;bg-elevated=#150a22;surface=#231338;surface-hover=#331c4e;border=#34204c;border-strong=#6a3f8f;fg=#fff5fc;fg-muted=#c9b4d8;fg-subtle=#8b75a3;accent=#ff2e97;ok=#3fe0b0;warn=#ffb454;danger=#ff5c6c';
const CREDIT = 'Open source, GPL-3.0-or-later. Licence and credits: licenses folder.';
const NOTICE = v =>
  [
    `KOVAX ${v}`,
    '',
    `The engine in this folder is a modified copy of Tequila ${REL.version} by recompdev and others, built on VODKA by skuza and on larp, under the GNU General Public License, version 3 or later.`,
    'It was changed by KOVAX on the day it was installed: the name, logo, typefaces and colours shown on the screen, the icon, the file details, the list of frame limits, the name of its profile in the NVIDIA driver, and the names in its messages and logs. The F10 menu and the F9 panel are drawn by kovax-panel.dll.',
    'It comes without any warranty.',
    'The licence is in engine\\licenses\\LICENSE.txt, everybody who worked on it in engine\\licenses\\CREDITS.md.',
    'Source code of the engine: https://github.com/recompdev/tequila',
    'Source code of the changes: src/core/engine.js, brand.js and design.js and the folder native/panel in the source code of KOVAX, under the same licence.',
    '',
  ].join('\r\n');
const is = b => b.includes('TEQUILA-BUILD-ID') || b.includes('TEQUILA v');
// its name, logo, two typefaces. The same number of bytes everywhere: not one byte of the program moves
function dress(b) {
  const seen = [],
    put = (i, x) => {
      x.copy(b, i);
      seen.push([i, x.length]);
    },
    once = k => {
      const i = b.indexOf(k);
      return i >= 0 && b.indexOf(k, i + 1) < 0 ? i : -1;
    };
  for (const [a, z] of [
    ['TEQUILA v', '  KOVAX v'],
    ['Tequila requires Direct3D 12', '  KOVAX requires Direct3D 12'],
    ['Tequila could not initialize', '  KOVAX could not initialize'],
    ['Tequila \u2014 High', '  KOVAX \u2014 High'],
  ]) {
    const i = once(Buffer.from(a));
    if (i < 0) throw Error(`${a} was not found`);
    put(i, Buffer.from(z));
  }
  const logo = fs.readFileSync(path.join(DIR, 'logo320.zlib'));
  let at = -1;
  for (const h of ['78da', '789c', '785e', '7801'])
    for (let i = b.indexOf(h, 0, 'hex'); i >= 0 && at < 0; i = b.indexOf(h, i + 1, 'hex')) {
      try {
        const r = zlib.inflateSync(b.subarray(i, i + 70000), { info: true, maxOutputLength: 199680 });
        if (r.buffer.length === 199680 && r.engine.bytesWritten >= logo.length) at = i;
      } catch {
        /* something else */
      }
    }
  if (at < 0) throw Error('The logo was not found');
  put(at, logo);
  const font = i => {
    const n = b.readUInt16BE(i + 4);
    if (n < 8 || n > 24) return 0;
    let len = 0;
    for (let k = 0; k < n; k++) {
      const e = i + 12 + k * 16;
      if (!/^[ -~]{4}$/.test(b.toString('latin1', e, e + 4))) return 0;
      len = Math.max(len, b.readUInt32BE(e + 8) + b.readUInt32BE(e + 12));
    }
    return len < 2e6 ? len : 0;
  };
  for (const [name, file] of [
    ['Unbounded ExtraBold', 'sign-heavy.ttf'],
    ['Unbounded SemiBold', 'sign.ttf'],
  ]) {
    const wide = Buffer.from(name, 'utf16le').swap16();
    let from = -1,
      len = 0;
    for (let i = b.indexOf('00010000', 0, 'hex'); i >= 0 && i + 400 < b.length; i = b.indexOf('00010000', i + 1, 'hex')) {
      const l = font(i);
      if (l > 3e5 && b.subarray(i, i + l).includes(wide)) {
        from = i;
        len = l;
        break;
      }
    }
    if (from < 0) throw Error('A typeface was not found');
    const t = fs.readFileSync(path.join(DIR, file));
    if (t.length > len) throw Error('A typeface does not fit');
    const x = Buffer.alloc(len);
    t.copy(x);
    put(from, x);
  }
  // its settings in the NVIDIA driver get a profile of KOVAX's own. The engine's is called larp, and other runners made from it share that one: theirs is never touched
  {
    let at = -1,
      n = 0;
    const pe = b.readUInt32LE(60),
      k = b.readUInt16LE(pe + 6),
      o = pe + 24 + b.readUInt16LE(pe + 20),
      S = Array.from({ length: k }, (_, i) => [8, 12, 16, 20].map(x => b.readUInt32LE(o + 40 * i + x))),
      rva = q => {
        const s = S.find(s => q >= s[3] && q < s[3] + s[2]);
        return s ? q - s[3] + s[1] : -1;
      },
      off = v => {
        const s = S.find(s => v >= s[1] && v < s[1] + s[2]);
        return s ? v - s[1] + s[3] : -1;
      },
      T = S[0],
      four = Buffer.from('ba04000000e8', 'hex');
    for (let i = b.indexOf(four, T[3]); i >= 0 && i < T[3] + T[2]; i = b.indexOf(four, i + 1))
      if (b.readUIntBE(i - 7, 3) === 0x488d0d) {
        const f = off(rva(i) + b.readInt32LE(i - 4));
        if (f > 0 && b.toString('latin1', f, f + 4) === 'larp') {
          at = i;
          n++;
        }
      }
    if (n !== 1) throw Error('The driver profile was not found');
    const to = b.indexOf('  KOVAX v') + 2,
      d = Buffer.alloc(4);
    d.writeInt32LE(rva(to) - rva(at));
    put(at - 4, d);
    put(at + 1, Buffer.from([5]));
  }
  // every other place it could show its old name: messages, logs, crash texts. Same length again. What switches read (LARP_...) and the notes of its authors inside the shader sources stay as they are
  const note = i => {
      const w = b.toString('latin1', Math.max(0, i - 160), i + 160);
      return w.includes('\n') && /\/\/|fn |let /.test(w);
    },
    done = i => seen.some(([a, l]) => i < a + l && i + 7 > a),
    all = (k, f) => {
      for (let i = b.indexOf(k, 0, 'latin1'); i >= 0; i = b.indexOf(k, i + 1, 'latin1')) if (!note(i) && !done(i)) f(i);
    };
  for (const [k, z] of [
    ['tequila', 'kovaxrt'],
    ['Tequila', '  KOVAX'],
    ['TEQUILA', 'KOVAXRT'],
  ])
    all(k, i => put(i, Buffer.from(z)));
  for (const k of ['apps\\larp', 'crates\\larp', 'apps/larp', 'crates/larp'])
    all(k, i => put(i + k.length - 4, Buffer.from('kvax')));
  all('larp', i => {
    if (/^larp(_[a-z0-9]+)?::/.test(b.toString('latin1', i, i + 24))) put(i, Buffer.from('kvax'));
  });
  for (const [k, z] of [
    ['(built on VODKA / larp)', '(open source, GPL-3.0) '],
    ['VODKA-CPU:', 'KOVAX-CPU:'],
    ['beside vodka.exe', 'next to this exe'],
    ['Generated by VODKA from', 'Generated by KOVAX from'],
    ['larp jobpool', 'kvax jobpool'],
    ['larp XMA', 'kvax XMA'],
    ['larp audio', 'kvax audio'],
    ['`larp run`', '`KOVAXrun`'],
    ['`larp nvprofile`', '`kvax nvprofile`'],
    ['the larp source', 'the kvax source'],
    ["past larp's", "past kvax's"],
    ['(larp-stalls.log', '(kvax-stalls.log'],
    [' | larp ', ' | now: '],
  ]) {
    if (k.length !== z.length) throw Error(k);
    all(k, i => put(i, Buffer.from(z)));
  }
  if (!title(b, seen)) throw Error('The window title was not found');
  return seen;
}
// the window itself: what the taskbar shows. The name goes into the empty space behind our own typeface, and the two places that name the window look there. true when it says KOVAX
const NAME = Buffer.from('KOVAX\0', 'utf16le');
function title(b, seen) {
  const put = (i, x) => {
      x.copy(b, i);
      seen.push([i, x.length]);
    },
    c = b.indexOf(' | kvax ');
  if (c >= 0) put(c, Buffer.from(' | now: '));
  const t = fs.readFileSync(path.join(DIR, 'sign.ttf')),
    f = b.indexOf(t);
  if (f < 0) return false;
  const at = (f + t.length + 31) & ~15;
  if (b.subarray(at, at + 12).equals(NAME)) return true;
  if (!b.subarray(at, at + 64).every(x => !x)) return false;
  const pe = b.readUInt32LE(60),
    o = pe + 24 + b.readUInt16LE(pe + 20),
    S = Array.from({ length: b.readUInt16LE(pe + 6) }, (_, i) => [12, 16, 20].map(x => b.readUInt32LE(o + 40 * i + x))),
    rva = q => {
      const s = S.find(s => q >= s[2] && q < s[2] + s[1]);
      return s ? q - s[2] + s[0] : -1;
    },
    T = S[0],
    old = new Set(),
    w = Buffer.from('larp\0', 'utf16le');
  for (let i = b.indexOf(w); i >= 0; i = b.indexOf(w, i + 1)) old.add(rva(i));
  const hit = [];
  for (let i = b.indexOf('488d', T[2], 'hex'); i >= 0 && i < T[2] + T[1] - 7; i = b.indexOf('488d', i + 1, 'hex'))
    if ([0x05, 0x15].includes(b[i + 2]) && old.has(rva(i) + 7 + b.readInt32LE(i + 3))) hit.push(i);
  if (
    hit.length !== 2 ||
    b[hit[0] + 2] !== 0x05 ||
    b[hit[1] + 2] !== 0x15 ||
    hit[1] - hit[0] > 400 ||
    !['31c94989d0', '33c94989d0', '31c94c8bc2', '33c94c8bc2'].includes(b.toString('hex', hit[1] + 7, hit[1] + 12))
  )
    return false;
  put(at, NAME);
  for (const i of hit) {
    const d = Buffer.alloc(4);
    d.writeInt32LE(rva(at) - rva(i) - 7);
    put(i + 3, d);
  }
  return true;
}
// a KOVAX that already has its name, but was made before the window had it too
const worn = b => b.includes('KOVAXRT-BUILD-ID'),
  again = b => {
    const seen = [];
    if (!title(b, seen)) throw Error('The window title was not found');
    return seen;
  };
async function get(tell, REL_ = REL) {
  const out = [];
  try {
    for await (const { b, have } of net.pieces(REL_.url)) {
      if (have > REL_.size) throw told('The download is not the file KOVAX knows. Nothing was installed');
      out.push(b);
      tell(have / REL_.size);
    }
  } catch (e) {
    if (e.status === 404 || e.status === 451) throw told('The engine is not on its project page any more');
    throw e.told ? e : told('The connection broke off. Try again');
  }
  const b = Buffer.concat(out);
  if (crypto.createHash('sha256').update(b).digest('hex') !== REL_.sha)
    throw told('The download is damaged or not the one KOVAX knows. Nothing was installed');
  return b;
}
// the script of the engine itself. It is inside the checked download, and is only run from there
const parts = (dir, tell, want = WANT) =>
  process.env.KX_ENGINE && REL.parts
    ? Promise.resolve(fs.cpSync(REL.parts, dir, { recursive: true }))
    : new Promise((ok, no) => {
        const c = spawn(
          path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'RemoteSigned',
            '-Command',
            `& '${path.join(dir, 'scripts', 'get-runtimes.ps1').replaceAll("'", "''")}' -Destination '${dir.replaceAll("'", "''")}' -Components ${want.join(',')} -Confirm:$false`,
          ],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let n = 0,
          last = '';
        const t = setTimeout(() => c.kill(), 1800000),
          hear = b => {
            const s = b.toString('utf8');
            last = (last + s).slice(-1500);
            n += (s.match(/Downloading |already verified/g) || []).length;
            tell(Math.min(0.95, n / want.length));
          };
        c.stdout.on('data', hear);
        c.stderr.on('data', hear);
        c.on('error', () => no(told('Windows would not start the download of the graphics files')));
        c.on('close', code => {
          clearTimeout(t);
          code ? no(told(`The graphics files could not be fetched: ${last.replace(/\s+/g, ' ').trim().slice(-220)}`)) : ok();
        });
      });
// gives back the finished folder
async function stage(dir, say, vendor = 'nvidia') {
  const from = vendor === 'amd' ? 'Microsoft and AMD' : 'Microsoft and NVIDIA',
    want = vendor === 'amd' ? ['D3D12', 'FSR', 'XeSS', 'SDL3'] : WANT;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const s = fs.statfsSync(dir);
  if (s.bavail * s.bsize < 3e9) throw told('KOVAX needs 3 GB of free space for this');
  say(0, 'Fetching the engine');
  const raw = await get(x => say(x * 25, 'Fetching the engine')),
    l = new (require('adm-zip'))(raw)
      .getEntries()
      .filter(e => !e.isDirectory)
      .map(e => [e.entryName.replaceAll('\\', '/'), e])
      .filter(([n]) => n === REL.exe || KEEP.test(n));
  if (!l.some(([n]) => n === REL.exe)) throw told('The engine is missing in the download');
  let i = 0;
  for (const [n, e] of l) {
    if (n.split('/').some(p => p === '..' || !p) || n.includes(':')) throw told('The download is not in order');
    const f = path.join(dir, ...(n === REL.exe ? ['engine.exe'] : n.split('/')));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, e.getData());
    if (++i % 40 === 0) {
      say(25 + (i / l.length) * 10, 'Unpacking');
      await new Promise(r => setImmediate(r));
    }
  }
  say(35, `Fetching the graphics files from ${from}`);
  await parts(dir, x => say(35 + x * 45, `Fetching the graphics files from ${from}`), want);
  if (!fs.existsSync(path.join(dir, 'D3D12', 'D3D12Core.dll'))) throw told('The graphics files did not arrive');
  fs.mkdirSync(path.join(dir, 'licenses'), { recursive: true });
  for (const [a, z] of [
    ['LICENSE', 'LICENSE.txt'],
    ['ATTRIBUTION.md', 'CREDITS.md'],
  ])
    if (fs.existsSync(path.join(dir, a))) fs.renameSync(path.join(dir, a), path.join(dir, 'licenses', z));
  fs.rmSync(path.join(dir, 'scripts'), { recursive: true, force: true });
  return {
    runner: path.join(dir, 'engine.exe'),
    runnerDir: dir,
    runnerVersion: REL.version,
    data: '',
    env: {},
    extra: [],
    game: '',
  };
}
module.exports = {
  worn,
  again,
  is,
  dress,
  THEME,
  CREDIT,
  NOTICE,
  stage,
  REL,
};

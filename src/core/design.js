'use strict';
// Puts KOVAX's own F10 and F9 into its copy of the engine. The engine draws and measures as before; right after it, and only then, kovax-panel.dll draws KOVAX's design over that picture
// and says where the mouse hits. Eight calls are turned to a few bytes of ours at the end of the file. Every one is checked first: if a single byte is not what it should be, nothing is put in.
const fs = require('node:fs'),
  path = require('node:path'),
  DLL = 'kovax-panel.dll';
// where the program calls its own drawing: [place, what is called there]
const MENU = [0x41c2e1, 0x42ac00],
  LAY = [
    [0x41bfe8, 0x428e70],
    [0x41c067, 0x428e70],
    [0xb66cc3, 0x428e70],
    [0xb6753a, 0x428e70],
  ],
  TAB = [0xc4a6cd, 0xb672b0],
  HUD = [
    [0x9a2e6c, 0x418250],
    [0x9a2eaf, 0x417a00],
  ];
const AROUND = [
  [0x41c2d4, '488d8d882800004889fac5f877e8'],
  [0x9a2e62, '488d15975684014c89f9e8'],
  [0x9a2ea2, '488d8d900c00004889dac5f877e8'],
  [0x9a2d2c, '488b95100e0000'],
  [0xc4a6d3, '4883f8ff'],
  [0xc4a6fa, '4883fb04'],
];
const up = (n, a) => Math.ceil(n / a) * a;
function join(b) {
  const pe = b.readUInt32LE(60),
    n = b.readUInt16LE(pe + 6),
    opt = pe + 24,
    tab = opt + b.readUInt16LE(pe + 20),
    S = Array.from({ length: n }, (_, i) => ({
      size: b.readUInt32LE(tab + 40 * i + 8),
      va: b.readUInt32LE(tab + 40 * i + 12),
      len: b.readUInt32LE(tab + 40 * i + 16),
      at: b.readUInt32LE(tab + 40 * i + 20),
    }));
  if (b.includes(DLL)) return null;
  const off = v => {
      const s = S.find(s => v >= s.va && v < s.va + s.len);
      if (!s) throw Error('a place is missing');
      return v - s.va + s.at;
    },
    hex = (v, l) => b.toString('hex', off(v), off(v) + l);
  for (const [v, h] of AROUND) if (hex(v, h.length / 2) !== h) throw Error('this engine is built differently');
  for (const [at, to] of [MENU, TAB, ...LAY, ...HUD])
    if (b[off(at)] !== 0xe8 || at + 5 + b.readInt32LE(off(at) + 1) !== to) throw Error('this engine is built differently');
  if (
    tab + 40 * (n + 2) > b.readUInt32LE(opt + 60) ||
    b.readUInt32LE(opt + 56) !== up(Math.max(...S.map(s => s.va + s.size)), 4096)
  )
    throw Error('no room for the panel');
  const code = b.readUInt32LE(opt + 56),
    data = code + 4096,
    raw = up(b.length, 512),
    dir = opt + 112 + 8,
    was = b.readUInt32LE(dir),
    old = [];
  for (let q = off(was); b.readUInt32LE(q + 12); q += 20) old.push(b.subarray(q, q + 20));
  // what is asked for: everything as before, and our three
  const D = Buffer.alloc(1024),
    names = ['KovaxMenu', 'KovaxLayout', 'KovaxHud'],
    look = 20 * (old.length + 2),
    iat = look + 32,
    text = iat + 32;
  let t = text;
  old.forEach((o, i) => o.copy(D, 20 * i));
  names.forEach((x, i) => {
    t = up(t, 2);
    for (const a of [look, iat]) D.writeBigUInt64LE(BigInt(data + t), a + 8 * i);
    D.write(x, t + 2, 'latin1');
    t += x.length + 3;
  });
  D.write(DLL, t, 'latin1');
  if (t + 20 > 1024) throw Error('no room for the panel');
  {
    const o = 20 * old.length;
    D.writeUInt32LE(data + look, o);
    D.writeUInt32LE(data + t, o + 12);
    D.writeUInt32LE(data + iat, o + 16);
  }
  const C = Buffer.alloc(512, 0xcc);
  let c = 0;
  const at = {},
    put = h => {
      c += C.write(h.replace(/ /g, ''), c, 'hex');
    },
    rel = v => {
      C.writeInt32LE(v - (code + c + 4), c);
      c += 4;
    },
    start = k => {
      c = up(c, 16);
      at[k] = code + c;
    },
    mine = i => {
      put('ff15');
      rel(data + iat + 8 * i);
    };
  // F10: keep the three things it was given, let the engine draw, then draw ours over it
  start('menu');
  put('56 57 53 4883ec20 4889ce 4889d7 4c89c3 e8');
  rel(MENU[1]);
  put('4889f1 4889fa 4989d8');
  mine(0);
  put('4889f0 4883c420 5b 5f 5e c3');
  start('lay');
  put('56 57 53 4883ec20 4889ce 4889d7 e8');
  rel(LAY[0][1]);
  put('4889f1 4889fa');
  mine(1);
  put('4889f0 4883c420 5b 5f 5e c3');
  // the pages stand on the left and along the top. The second four are the same four
  start('tab');
  put('4883ec28 e8');
  rel(TAB[1]);
  put('4883c428 4885c0 750a 4883fa04 7204 4883ea04 c3');
  // F9: the picture is finished, and about to go to the card. Ours goes over it, then on as before, with everything the call was given
  HUD.forEach(([, to], i) => {
    start('hud' + i);
    put('51 52 4150 4151 4883ec28 488d8d50060000 488b95100e0000');
    mine(2);
    put('4883c428 4159 4158 5a 59 e9');
    rel(to);
  });
  const out = Buffer.concat([b, Buffer.alloc(raw - b.length), C, D]),
    turn = (v, to) => out.writeInt32LE(to - v - 5, off(v) + 1);
  turn(MENU[0], at.menu);
  turn(TAB[0], at.tab);
  for (const [v] of LAY) turn(v, at.lay);
  HUD.forEach(([v], i) => turn(v, at['hud' + i]));
  const sect = (i, name, va, len, p, flags) => {
    const h = tab + 40 * (n + i);
    out.fill(0, h, h + 40);
    out.write(name, h, 'latin1');
    out.writeUInt32LE(len, h + 8);
    out.writeUInt32LE(va, h + 12);
    out.writeUInt32LE(len, h + 16);
    out.writeUInt32LE(p, h + 20);
    out.writeUInt32LE(flags, h + 36);
  };
  sect(0, '.kovax', code, 512, raw, 0x60000020);
  sect(1, '.kovaxd', data, 1024, raw + 512, 0xc0000040);
  out.writeUInt16LE(n + 2, pe + 6);
  out.writeUInt32LE(data + 4096, opt + 56);
  out.writeUInt32LE(data, dir);
  out.writeUInt32LE(20 * (old.length + 2), dir + 4);
  out.writeUInt32LE(0, opt + 64);
  return out;
}
// F10's list of frame limits ended at 60. A longer one goes into the empty space behind our typeface, and the one place that names the list looks there
const RATES = [30, 40, 60, 90, 120, 144, 165, 180, 240],
  num = x => {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(x);
    return b;
  };
function rates(b) {
  const pe = b.readUInt32LE(60),
    opt = pe + 24,
    tab = opt + b.readUInt16LE(pe + 20),
    S = Array.from({ length: b.readUInt16LE(pe + 6) }, (_, i) => ({
      h: tab + 40 * i,
      size: b.readUInt32LE(tab + 40 * i + 8),
      va: b.readUInt32LE(tab + 40 * i + 12),
      len: b.readUInt32LE(tab + 40 * i + 16),
      at: b.readUInt32LE(tab + 40 * i + 20),
    }));
  const off = v => {
      const s = S.find(s => v >= s.va && v < s.va + s.len);
      if (!s) throw Error('a place is missing');
      return v - s.va + s.at;
    },
    rva = q => {
      const s = S.find(s => q >= s.at && q < s.at + s.len);
      return q - s.at + s.va;
    },
    base = b.readBigUInt64LE(opt + 24);
  const font = fs.readFileSync(path.join(__dirname, '../../assets/panel/sign.ttf')),
    f = b.indexOf(font);
  if (f < 0) throw Error('no room for the list');
  let to = ((f + font.length + 63) & ~15) + 64;
  if ((rva(to) & 4095) > 3700) to += 512;
  const mark = Buffer.from('30406090120144165180240');
  if (b.subarray(to, to + mark.length).equals(mark)) return null;
  if (!b.subarray(to, to + 288).every(x => !x)) throw Error('no room for the list');
  let list = -1;
  for (let i = b.indexOf(num(20)); i >= 0; i = b.indexOf(num(20), i + 1))
    if (
      [30, 40, 60].every((x, k) => b.subarray(i + 24 * (k + 1), i + 24 * (k + 1) + 8).equals(num(x))) &&
      [2n, 2n, 2n, 2n].every((n, k) => b.readBigUInt64LE(i + 24 * k - 8) === n)
    ) {
      if (list >= 0) throw Error('two lists');
      list = i - 16;
    }
  if (list < 0) throw Error('the list was not found');
  const who = Buffer.alloc(16);
  who.writeBigUInt64LE(base + BigInt(rva(list)));
  who.writeBigUInt64LE(4n, 8);
  const at = b.indexOf(who);
  if (at < 0 || b.indexOf(who, at + 1) >= 0) throw Error('the list was not found');
  const o = Buffer.from(b),
    arr = (to + mark.length + 15) & ~15;
  mark.copy(o, to);
  let c = to;
  RATES.forEach((x, k) => {
    const n = String(x).length,
      e = arr + 24 * k;
    o.writeBigUInt64LE(base + BigInt(rva(c)), e);
    o.writeBigUInt64LE(BigInt(n), e + 8);
    o.writeDoubleLE(x, e + 16);
    c += n;
  });
  o.writeBigUInt64LE(base + BigInt(rva(arr)), at);
  o.writeBigUInt64LE(BigInt(RATES.length), at + 8);
  // Windows may put the program anywhere, so the new addresses are written on its list of addresses
  const dir = opt + 112 + 40,
    rv = b.readUInt32LE(dir),
    sz = b.readUInt32LE(dir + 4),
    sec = S.find(s => rv >= s.va && rv < s.va + Math.max(s.size, s.len)),
    page = rva(arr) & ~4095,
    n = 8 + 2 * (RATES.length + (RATES.length % 2)),
    end = off(rv) + sz;
  if (
    rva(arr + 24 * RATES.length) > page + 4096 ||
    sz % 4 ||
    end + n > sec.at + sec.len ||
    !b.subarray(end, end + n).every(x => !x)
  )
    throw Error('no room for the list');
  o.writeUInt32LE(page, end);
  o.writeUInt32LE(n, end + 4);
  RATES.forEach((_, k) => o.writeUInt16LE(0xa000 | (rva(arr) + 24 * k - page), end + 8 + 2 * k));
  o.writeUInt32LE(sz + n, dir + 4);
  o.writeUInt32LE(Math.max(sec.size, rv - sec.va + sz + n), sec.h + 8);
  return o;
}
// file: the program. The panel goes in only when its library is next to it
function design(file) {
  const b = fs.readFileSync(file),
    to = path.join(path.dirname(file), DLL);
  let out = join(b),
    more = false;
  try {
    const x = rates(out || b);
    if (x) out = x;
    more = true;
  } catch (e) {
    require('./log').error('kovax rates', e);
  }
  fs.copyFileSync(path.join(__dirname, '../../assets/panel', DLL), to);
  if (out) {
    fs.writeFileSync(`${file}.new`, out);
    fs.renameSync(`${file}.new`, file);
  }
  return more ? 2 : 1;
}
module.exports = { join, rates, design, DLL, RATES };

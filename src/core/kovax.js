'use strict';
// The runner. It lives in one folder of its own: engine, settings, shader cache, saves and measurements.
// The game's own files are only ever read. Nothing here writes outside the KOVAX folder, except your saves to Documents when you remove it.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  log = require('./log'),
  { brand, LOOK: NAMED } = require('./brand'),
  { helpers } = require('./game'),
  { THEME, NOTICE } = require('./engine'),
  { spawn } = require('node:child_process');
const VERSION = require('../../package.json').version,
  EXE = 'KOVAX-Engine.exe', // not KOVAX.exe: that is this app, and Windows has to be able to tell the two apart
  CAME = 'engine.exe', // the name it is unpacked under, before it gets ours
  there = f => {
    try {
      return fs.existsSync(f);
    } catch {
      return false;
    }
  },
  json = f => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      return null;
    }
  };
const write = (f, b) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.new`, b);
  fs.renameSync(`${f}.new`, f);
};
const FILES = [CAME, 'SDL3.dll', 'LICENSE', 'ATTRIBUTION.md', 'sdl3-license.txt'],
  DIRS = ['D3D12', 'shader-replace', 'licenses', 'dlss', 'dlss-int8', 'streamline', 'mfg', 'fsr', 'xess'];
// how much a card can carry. Strong cards are never pushed down to low settings
const tier = g => (!g || g.built_in || (g.gb && g.gb < 7.5) ? 0 : g.gb >= 11.5 ? 2 : 1);
const row = (upscaler_mode, draw, people, texture_detail, more = {}) => ({
  upscaler_mode,
  draw_scale: `${draw}%`,
  crowd_density: `${people}%`,
  traffic_density: `${people}%`,
  texture_detail,
  ...more,
});
const LIGHT = {
    motion_blur: 'off',
    volumetrics_quality: 'low',
    shadow_grass_shadows: 'low',
    local_shadow_quality: 'low',
    grass_lod: '0.5',
  },
  CLEAN = { motion_blur: 'off', shadow_grass_shadows: 'low' };
const PROFILES = {
  original: {
    name: 'Original picture',
    about: 'Your own graphics settings, all of them. KOVAX only looks after steady frames, input delay and in-between frames.',
    set: [{}, {}, {}],
    cap: '',
  },
  performance: {
    name: 'Performance',
    about: 'As many frames and as little delay as your card can give.',
    set: [
      row('performance', 40, 40, '1 level down', LIGHT),
      row('performance', 50, 40, '1 level down', LIGHT),
      row('balanced', 70, 75, 'full', CLEAN),
    ],
    cap: '120',
  },
  balanced: {
    name: 'Balanced',
    about: 'Clearly lighter than the normal settings, and still a clean picture.',
    set: [
      row('performance', 60, 50, '1 level down', CLEAN),
      row('balanced', 60, 50, 'full', CLEAN),
      row('quality', 90, 100, 'full', { motion_blur: 'off' }),
    ],
    cap: '120',
  },
  quality: {
    name: 'Quality',
    about: 'The best picture that still runs well on this card.',
    set: [row('balanced', 80, 75, 'full'), row('quality', 80, 75, 'full'), row('quality', 100, 100, 'full')],
    cap: '120',
  },
  smooth: {
    name: 'Ultra Smooth',
    about: 'Holds one steady speed instead of chasing peaks. Fewer stutters, and the card runs cooler.',
    set: [
      row('performance', 40, 40, '1 level down', LIGHT),
      row('performance', 50, 40, 'full', LIGHT),
      row('balanced', 70, 75, 'full', CLEAN),
    ],
    cap: ['30', '40', '60'],
  },
  clean: {
    name: 'Clean Gameplay',
    about: 'For driving and fighting: sharp edges, no motion blur, little fog, nothing between you and what moves.',
    set: [
      row('performance', 60, 50, '1 level down', { ...LIGHT, volumetrics_quality: 'low' }),
      row('quality', 80, 75, 'full', { ...CLEAN, volumetrics_quality: 'low' }),
      row('quality', 100, 100, 'full', { ...CLEAN, volumetrics_quality: 'low' }),
    ],
    cap: '120',
  },
  cinema: {
    name: 'Cinematic',
    about: 'For screenshots and slow drives: everything the engine draws, blur and fog included, at one steady speed.',
    set: [row('quality', 80, 75, 'full'), row('quality', 100, 100, 'full'), row('quality', 100, 100, 'full')],
    cap: ['30', '30', '40'],
  },
  radeon: {
    name: 'Radeon Smooth Gameplay',
    about: 'Made for Radeon cards: FSR, one steady speed your card can hold, and nothing in between that costs quick controls.',
    amd: true,
    set: [{}, {}, {}],
    cap: ['30', '40', '60'],
  },
  custom: { name: 'Custom', about: 'Yours. KOVAX leaves every setting alone; change them with F10 in the game.', set: null },
};
// Radeon by its generation. What each can carry at 1080p to 1440p is taken from published tests of this engine; the steady speed follows your own last games as soon as there are some
//   RDNA 2, RX 6000: FSR without its machine learning. RDNA 3, RX 7000: stronger, same FSR. RDNA 4, RX 9000: FSR 4 cleans up a lower picture, so a lower one is fine
const RDNA = g => (g?.vendor !== 'amd' ? 0 : g.built_in ? 1 : g.gen >= 9000 ? 4 : g.gen >= 7000 ? 3 : g.gen >= 6000 ? 2 : 0);
const MODES = {
  balanced: { name: 'Balanced', about: 'A clean picture at a steady speed' },
  smooth: { name: 'Smooth Gameplay', about: 'Even frames first. Heavy effects are lighter' },
  performance: { name: 'Performance', about: 'As light as it gets, for chases and full streets' },
};
function radeon(g, mode = 'smooth') {
  const a = RDNA(g),
    big = g.gb >= 11.5,
    tex = g.gb && g.gb < 7.5 ? '1 level down' : 'full';
  if (a <= 1) return row('performance', mode === 'balanced' ? 50 : 30, 40, '1 level down', LIGHT);
  if (mode === 'performance') return row('performance', a >= 3 && big ? 60 : 40, 40, tex, LIGHT);
  if (mode === 'balanced') return row(a === 4 ? 'balanced' : 'quality', big ? 90 : 70, big ? 100 : 60, tex, CLEAN);
  return row(a === 4 ? 'balanced' : a === 3 && big ? 'balanced' : 'performance', big ? 70 : 50, big ? 60 : 40, tex, {
    ...CLEAN,
    volumetrics_quality: 'low',
    local_shadow_quality: 'low',
  });
}
const PACE = ['frame_rate', 'frame_generation', 'frame_generator', 'reflex'],
  SHOWN = Object.entries({
    frame_generation: 'In-between frames',
    frame_generator: 'Made by',
    reflex: 'NVIDIA Reflex',
    frame_rate: 'Frame limit',
    upscaler: 'Upscaler',
    upscaler_mode: 'Upscaler mode',
    texture_detail: 'Texture detail',
    draw_scale: 'Far detail',
    crowd_density: 'People',
    traffic_density: 'Cars',
    motion_blur: 'Motion blur',
    volumetrics_quality: 'Fog and light beams',
    local_shadow_quality: 'Lamp shadows',
    shadow_grass_shadows: 'Grass shadows',
    grass_lod: 'Grass distance',
  });
const KEYS = [
  ...new Set(['frame_rate', 'upscaler', ...Object.values(PROFILES).flatMap(p => (p.set || []).flatMap(s => Object.keys(s)))]),
];
function put(text, set) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n',
    lines = text ? text.split(/\r?\n/) : ['[picture]'];
  for (const [k, v] of Object.entries(set)) {
    const i = lines.findIndex(l => new RegExp(`^\\s*${k}\\s*=`).test(l));
    if (i >= 0) lines[i] = `${k} = ${v}`;
    else {
      let p = lines.findIndex(l => l.trim() === '[picture]');
      if (p < 0) p = lines.push('[picture]') - 1;
      lines.splice(p + 1, 0, `${k} = ${v}`);
    }
  }
  return lines.join(nl);
}
const read = (text, k) => (new RegExp(`^\\s*${k}\\s*=\\s*(.*?)\\s*$`, 'm').exec(text) || [])[1] || 'default';
// ---- in-between frames. Which generator can really run here, at what rate, and what it costs. The rules are the engine's own (its README and changelog)
//   DLSS: RTX 50 up to 4x and RTX 40 2x on their own. Anything above that, and RTX 20/30, needs MFG Unlocker, and then the engine skips Reflex's delay
//   FSR: 2x on any card. XeSS: 2x on NVIDIA and Radeon. Each needs its files, and an upscaler has to be on
function makers(g, dir) {
  const at = (...p) => there(path.join(dir, ...p)),
    sr = at('dlss', 'nvngx_dlss.dll'),
    sl = at('streamline', 'sl.interposer.dll'),
    un = at('mfg', 'MFGUnlocker.dll'),
    nv = g?.vendor === 'nvidia' && /RTX/i.test(g.name || 'RTX') && (g.gen || 0) >= 20,
    own = !nv ? 0 : g.gen >= 50 ? 4 : g.gen >= 40 ? 2 : 0;
  const dl = !nv
    ? { max: 0, why: 'Needs an NVIDIA RTX card' }
    : !sr || !sl
      ? { max: 0, why: 'DLSS or Streamline is not installed. Press Check and repair' }
      : own || un
        ? { max: un ? 4 : own, own }
        : { max: 0, why: 'RTX 20 and 30 need the MFG part. Press Check and repair' };
  return {
    dlss: { name: 'NVIDIA DLSS', ...dl },
    fsr: {
      name: 'AMD FSR',
      ...(at('fsr', 'amd_fidelityfx_loader_dx12.dll')
        ? { max: 2, own: 2 }
        : { max: 0, why: 'FSR is not installed. Press Check and repair' }),
    },
    xess: {
      name: 'Intel XeSS',
      ...(at('xess', 'libxess_fg.dll') ? { max: 2, own: 2 } : { max: 0, why: 'XeSS is not installed. Press Check and repair' }),
    },
  };
}
// auto: only the road that keeps the controls quick. Radeon starts without, because the engine calls it experimental there
function between(g, dir, o = {}) {
  const m = makers(g, dir),
    rate = Number(/^([234])x$/.exec(o.rate || '')?.[1] || 0),
    by = m[o.by] ? o.by : '';
  if (o.rate === 'off') return { rate: 0, by: '', note: '' };
  if (!rate) return m.dlss.max && m.dlss.own ? { rate: 2, by: 'dlss', note: '' } : { rate: 0, by: '', note: '' };
  const k = by || (m.dlss.max >= rate ? 'dlss' : ['dlss', 'fsr', 'xess'].find(x => m[x].max) || '');
  if (!k || !m[k].max)
    return { rate: 0, by: '', note: k ? m[k].why : 'In-between frames are not possible with what is installed' };
  const r = Math.min(rate, m[k].max);
  return {
    rate: r,
    by: k,
    unlock: k === 'dlss' && r > m[k].own,
    note: r < rate ? `${m[k].name} makes at most ${m[k].max}x on this PC` : '',
  };
}
// the picture settings and the delay settings for this card. Only what is really installed is switched on
function road(g, dir, o = {}) {
  const at = (...p) => there(path.join(dir, ...p)),
    up = {},
    n = between(g, dir, o);
  let note = n.note;
  const nv = g?.vendor === 'nvidia';
  if (nv && at('dlss', 'nvngx_dlss.dll')) up.upscaler = 'dlss';
  else if (!nv && at('fsr', 'amd_fidelityfx_loader_dx12.dll')) up.upscaler = 'fsr';
  else
    note ||= nv
      ? 'DLSS is not installed. Press Check and repair'
      : "FSR is not installed, so the game's own upscaler is used. Press Check and repair";
  if (!up.upscaler && n.rate) up.upscaler = n.by;
  const reflex = !nv ? 'default' : ['off', 'on', 'boost'].includes(o.reflex) ? o.reflex : 'on';
  return {
    up,
    set: {
      reflex: n.rate && n.by === 'dlss' && reflex === 'off' ? 'on' : reflex,
      frame_generation: n.rate ? `${n.rate}x` : 'off',
      frame_generator: n.rate ? n.by : 'default',
    },
    n,
    note,
  };
}
// Real frames and the frames in between have to fit on the screen together. Real frames never go under 30: then rather fewer in between, and by itself none at all on a slow screen
function pace(o, hz) {
  const want = Number(/^([234])x$/.exec(o.rate || '')?.[1] || 0);
  if (!hz) return o;
  if (!want) return (!o.rate || o.rate === 'auto') && hz < 110 ? { ...o, rate: 'off' } : o;
  let n = want;
  while (n > 2 && 30 * n > hz + 1) n--;
  return n === want ? o : { ...o, rate: `${n}x`, fewer: want };
}
const fit = (cap, rate, hz) =>
    !rate || !hz || (Number(cap) || 60) * rate <= hz + 1
      ? cap
      : ['120', '90', '60', '40'].find(x => Number(x) <= (Number(cap) || 60) && Number(x) * rate <= hz + 1) || '30',
  LIFT = (hw, cpu) => {
    // how the makers of the engine start it on this kind of PC. None of it lowers the picture. Measured by them in a busy street on an i5-14600KF: 31.5 real fps before, 36.4 after
    const n = hw.cpu || '',
      t = hw.threads || 0,
      c = hw.cores || 0,
      mixed = /intel/i.test(n) && (/ultra/i.test(n) || (c > 0 && t !== c && t !== c * 2)),
      many = cpu !== 'own' && (/X3D/i.test(n) || (mixed && t >= 16));
    return {
      why: many ? (mixed ? 'mixed' : 'x3d') : '',
      console: hw.gpu?.gb >= 11.5 ? 'series-x' : '',
      env: {
        LARP_RT: 'hardware',
        LARP_MIP_BIAS: 'stable',
        LARP_WEATHER_FIX: '1',
        LARP_LAZY_PIPELINES: '0',
        LARP_PERF_OVERLAY: '0',
        LARP_ULTRAWIDE: hw.screen?.h && hw.screen.w / hw.screen.h > 2 ? '1' : '0',
        LARP_QUAD_PREWARM: 'masked',
        ...(hw.ram >= 30 && hw.gpu?.gb >= 11.5 ? { LARP_KEEP_GRAPHICS_PIPELINES: 'base' } : {}),
        LARP_SUBRENDER_WORKERS: many ? '8' : 'auto',
        ...(many ? { LARP_ASYNC_COMPUTE: '0' } : {}),
      },
    };
  },
  CAPS = ['30', '40', '60', '90', '120', '144', '165', '180', '240'],
  // the engine's own list ends at 60. Anything above goes in as its start option (LARP_FRAME_RATE), and the settings file keeps 60
  held = c => (Number(c) > 60 ? '60' : c),
  over = c => (Number(c) > 60 ? { fps: Number(c) } : {});
// files you put into the engine folder yourself are yours: they stay through updates and repairs
const MODS = /^(plugins|profiles|scripts|mods)([\\/]|$)|^(vise[-_.]|xinput1_4\.dll|ViceHook)/i;
const LINKS = ['saves', 'storage'],
  TITLE = '7952987A',
  PARTS = [
    ['LARP_DLSS_PATH', 'dlss', 'nvngx_dlss.dll'],
    ['LARP_STREAMLINE_DIR', 'streamline', 'sl.interposer.dll'],
    ['LARP_MFG_UNLOCKER', 'mfg', 'MFGUnlocker.dll'],
    ['LARP_FSR_PATH', 'fsr', 'amd_fidelityfx_loader_dx12.dll'],
    ['LARP_XESS_PATH', 'xess', 'libxess.dll'],
  ];
const best = () => 'original'; // nobody's picture is made worse without asking
class Kovax {
  // docs: where your saves go when KOVAX is taken away
  constructor(dir, docs = '') {
    this.dir = dir;
    this.docs = docs;
    this.engine = path.join(dir, 'engine');
    this.exe = path.join(this.engine, EXE);
    this.mine = path.join(dir, 'config', 'settings.ini');
    this.theirs = path.join(dir, 'config', 'settings-backup.ini');
    this.first = path.join(dir, 'config', 'first-settings.ini');
    this.mark = path.join(dir, 'config', 'in-use.json');
    this.scores = path.join(dir, 'results.json');
    this.about = path.join(dir, 'version.json');
  }
  get ready() {
    return there(this.exe) && there(this.mine) && !!json(this.about);
  }
  get inUse() {
    return json(this.mark);
  }
  get version() {
    return json(this.about);
  }
  place(d) {
    if (!d.data) return '';
    try {
      for (const n of fs.readdirSync(d.data))
        if (/^[0-9A-F]{8}$/i.test(n) && fs.statSync(path.join(d.data, n)).isDirectory())
          return path.join(d.data, n, 'settings.ini');
    } catch {
      /* no data yet */
    }
    return '';
  }
  print(f) {
    const s = fs.statSync(f);
    return `${s.size}-${Math.round(s.mtimeMs)}`;
  }
  // also the update: a complete new engine is made next to the old one, checked, and only then takes its place
  async install(d, tell = () => {}) {
    if (this.inUse) throw Error('Close the game first');
    if (this.worker) throw Error('Stop preparing the shaders first');
    const from = d.runnerDir,
      to = `${this.engine}.new`,
      l = [];
    for (const f of FILES) if (there(path.join(from, f))) l.push(f);
    for (const k of DIRS)
      if (there(path.join(from, k)))
        for (const e of fs.readdirSync(path.join(from, k), { recursive: true, withFileTypes: true }))
          if (e.isFile()) l.push(path.relative(from, path.join(e.parentPath || e.path, e.name)));
    if (!l.includes(CAME)) throw Error('The engine did not arrive completely. Try again');
    const all = l.reduce((t, f) => t + fs.statSync(path.join(from, f)).size, 0);
    let done = 0;
    const s = fs.statfsSync(path.dirname(this.dir));
    if (s.bavail * s.bsize < all + 2e8) throw Error(`KOVAX needs ${Math.ceil(all / 1048576)} MB of free space`);
    fs.rmSync(to, { recursive: true, force: true });
    try {
      for (const f of l) {
        const a = path.join(from, f),
          b = path.join(to, f);
        await fs.promises.mkdir(path.dirname(b), { recursive: true });
        await fs.promises.copyFile(a, b);
        const n = (await fs.promises.stat(b)).size;
        if (n !== (await fs.promises.stat(a)).size) throw Error(`${f} was not copied completely`);
        done += n;
        tell(Math.round((done / all) * 100));
      }
      const h = async f =>
        crypto
          .createHash('sha256')
          .update(await fs.promises.readFile(f))
          .digest('hex');
      if ((await h(d.runner)) !== (await h(path.join(to, CAME)))) throw Error('The engine copy is damaged. Try again');
    } catch (e) {
      fs.rmSync(to, { recursive: true, force: true });
      throw e;
    }
    fs.renameSync(path.join(to, CAME), path.join(to, EXE));
    let named = true,
      rates;
    try {
      await brand(path.join(to, EXE), path.join(__dirname, '../../assets/kovax.ico'), VERSION);
      rates = this.look(path.join(to, EXE)) === 2;
    } catch (e) {
      named = false;
      log.error('kovax name', e);
    } // then it runs under its own old name
    if (there(this.engine))
      for (const n of fs.readdirSync(this.engine))
        if (MODS.test(n) && !there(path.join(to, n))) fs.cpSync(path.join(this.engine, n), path.join(to, n), { recursive: true });
    const before = this.version,
      old = path.join(this.dir, 'engine-before');
    if (there(this.exe) && before && before.from !== this.print(d.runner)) {
      fs.rmSync(old, { recursive: true, force: true });
      fs.renameSync(this.engine, old);
      write(path.join(this.dir, 'config', 'before.json'), JSON.stringify(before));
    } else fs.rmSync(this.engine, { recursive: true, force: true });
    fs.renameSync(to, this.engine);
    await this.list();
    this.notice();
    write(
      this.about,
      JSON.stringify({
        kovax: VERSION,
        rates,
        engine: d.runnerVersion || '',
        from: this.print(d.runner),
        size: all,
        named,
        look: named ? NAMED : 0,
        plain: named ? undefined : NAMED,
        at: Date.now(),
      }),
    );
    fs.mkdirSync(this.cache, { recursive: true });
    log.info('kovax', `engine ${d.runnerVersion} in place, ${l.length} files`);
  }
  // pipelines of the engine before this one are of no use to the new one. Only the cache folder is emptied
  empty() {
    if (this.inUse) return;
    const s = fs.lstatSync(this.cache, { throwIfNoEntry: false });
    if (!s?.isDirectory()) return;
    for (const n of fs.readdirSync(this.cache))
      try {
        fs.rmSync(path.join(this.cache, n), { recursive: true, force: true });
      } catch (e) {
        log.error('old pipelines', e);
      }
    fs.rmSync(path.join(this.dir, 'config', 'shaders.json'), { force: true });
  }
  // what belongs in the engine folder, with a fingerprint of each file, so a damaged KOVAX can be found and mended
  async sums(tell = () => {}) {
    const l = fs
        .readdirSync(this.engine, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile() && !/^RTX.*\.(log|json|ini)$|\.log$/i.test(e.name))
        .map(e => path.join(e.parentPath || e.path, e.name))
        .filter(f => !MODS.test(path.relative(this.engine, f))),
      o = {};
    let n = 0;
    for (const f of l) {
      const h = crypto.createHash('sha256');
      await new Promise((ok, no) =>
        fs
          .createReadStream(f)
          .on('data', b => h.update(b))
          .on('error', no)
          .on('end', ok),
      );
      o[path.relative(this.engine, f).replaceAll('\\', '/')] = h.digest('hex');
      tell(Math.round((++n / l.length) * 100));
    }
    return o;
  }
  // the licence asks for this one: whose work the engine is, in one place
  notice() {
    write(path.join(this.dir, 'licenses', 'NOTICE.txt'), NOTICE(VERSION));
  }
  async list() {
    write(path.join(this.dir, 'config', 'files.json'), JSON.stringify(await this.sums()));
  }
  // every file of the engine against its fingerprint. Gives the names of what is damaged or missing
  async verify(tell) {
    if (!this.ready) throw Error('Install KOVAX first');
    const want = json(path.join(this.dir, 'config', 'files.json'));
    if (!want) {
      await this.list();
      return { bad: [], first: true, files: Object.keys(json(path.join(this.dir, 'config', 'files.json')) || {}).length };
    }
    const is = await this.sums(tell);
    return { bad: Object.keys(want).filter(f => is[f] !== want[f]), files: Object.keys(want).length };
  }
  // back to the engine from before the last update. The two change places, so it can be undone too
  get earlier() {
    return there(path.join(this.dir, 'engine-before', EXE)) ? json(path.join(this.dir, 'config', 'before.json')) : null;
  }
  async rollback() {
    if (this.inUse) throw Error('Close the game first');
    if (this.worker) throw Error('Stop preparing the shaders first');
    const was = this.earlier,
      now = this.version;
    if (!was) throw Error('There is no earlier engine to go back to');
    const a = path.join(this.dir, 'engine-before'),
      t = path.join(this.dir, 'engine-swap');
    fs.rmSync(t, { recursive: true, force: true });
    fs.renameSync(this.engine, t);
    try {
      fs.renameSync(a, this.engine);
    } catch (e) {
      fs.renameSync(t, this.engine);
      throw e;
    }
    fs.renameSync(t, a);
    write(this.about, JSON.stringify({ ...was, back: now?.from }));
    write(path.join(this.dir, 'config', 'before.json'), JSON.stringify(now));
    await this.list();
    log.info('kovax', `back to engine ${was.engine}`);
    return was;
  }
  // its own F10 and F9. Without them it still runs, with the plain ones
  look(exe) {
    try {
      return require('./design').design(exe);
    } catch (e) {
      log.error('kovax look', e);
      return false;
    }
  }
  // an engine that an older KOVAX made: what is newer in the look goes in
  get old() {
    const v = this.version;
    return this.ready && !!v && v.look !== NAMED && v.plain !== NAMED;
  }
  async freshen() {
    if (!this.old || this.inUse) return false;
    const v = this.version,
      to = `${this.exe}.fresh`;
    try {
      fs.rmSync(to, { force: true });
      await fs.promises.copyFile(this.exe, to);
      if (!fs.readFileSync(to).includes('kovax-panel.dll'))
        await brand(to, path.join(__dirname, '../../assets/kovax.ico'), VERSION);
      fs.renameSync(to, this.exe);
      v.rates = this.look(this.exe) === 2;
    } catch (e) {
      fs.rmSync(to, { force: true });
      log.error('kovax name', e);
      return false;
    }
    this.notice();
    write(this.about, JSON.stringify({ ...v, kovax: VERSION, named: true, look: NAMED, plain: undefined }));
    await this.list();
    log.info('kovax', 'its own name and colours put in');
    return true;
  }
  // Shaders and pipelines made before you play, by the engine's own command, into KOVAX's own cache. It can be stopped at any time; what is done stays done
  // safer shaders: every object reads its colours the long way round. For cards where cars or objects turn black. Costs a few frames, and everything is prepared again for it
  get solid() {
    return there(path.join(this.dir, 'config', 'solid'));
  }
  set solid(on) {
    const f = path.join(this.dir, 'config', 'solid');
    if (on) write(f, '1');
    else fs.rmSync(f, { force: true });
  }
  get warmed() {
    return json(path.join(this.dir, 'config', 'shaders.json'));
  }
  // ready for this engine, this driver and this game, and still on the disk: then nobody has to wait for it again
  stamp(d) {
    try {
      const s = fs.statSync(d.game);
      return `${s.size}-${Math.round(s.mtimeMs)}`;
    } catch {
      return '';
    }
  }
  warmNow(d, driver) {
    const w = this.warmed;
    if (
      !w ||
      !!w.solid !== this.solid ||
      w.from !== (this.version?.from || '') ||
      (driver && w.driver && w.driver !== driver) ||
      (w.game && w.game !== this.stamp(d))
    )
      return false;
    try {
      return (
        fs.readdirSync(path.join(this.cache, 'pipelines')).length > 0 &&
        fs.readdirSync(path.join(this.cache, 'shaders')).length > 0
      );
    } catch {
      return false;
    }
  }
  get warming() {
    return !!this.worker;
  }
  warm(d, driver, tell = () => {}, keep = 8e9) {
    if (this.worker) throw Error('The shaders are already being prepared');
    if (this.inUse) throw Error('Close the game first');
    if (!d.game) throw Error('The game was not found. Choose it on the Play page');
    fs.mkdirSync(this.cache, { recursive: true });
    const s = fs.statfsSync(this.cache),
      free = s.bavail * s.bsize;
    if (free < keep)
      throw Error(
        `Preparing needs about ${Math.round(keep / 1e9)} GB of free space on this drive. There are ${(free / 1e9).toFixed(1)} GB`,
      );
    const dir = path.dirname(d.game),
      up = path.dirname(dir),
      root = /^game$/i.test(path.basename(dir)) && path.dirname(up) !== up ? up : dir,
      w = this.way(d),
      env = { ...process.env, ...d.env, ...w.env, NO_COLOR: '1' };
    for (const k of Object.keys(env)) if (/^ELECTRON_|^NODE_/.test(k) || w.unset.includes(k)) delete env[k];
    delete env.LARP_LOG;
    return new Promise((ok, no) => {
      const t0 = Date.now(),
        c = spawn(w.file, ['prepare-shaders', root, '--prepare-mode', 'full'], {
          cwd: w.cwd,
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      this.worker = c;
      if (c.pid) helpers.add(c.pid);
      this.halted = false;
      let rest = '',
        last = [],
        sum = null,
        at = 0;
      try {
        require('node:os').setPriority(c.pid, 10);
      } catch {
        /* it just ended */
      }
      const hear = b => {
        rest += b.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
        const l = rest.split(/[\r\n]+/);
        rest = l.pop().slice(-2000);
        for (const x of l) {
          let m;
          if ((m = /^PROGRESS (\d+)\/(\d+)/.exec(x))) {
            const a = Number(m[1]),
              z = Number(m[2]);
            if (Date.now() - at > 250 || a === z) {
              at = Date.now();
              const gone = (at - t0) / 1000;
              tell({ step: 'shaders', done: a, all: z, left: a > 200 && gone > 8 ? Math.round((gone / a) * (z - a)) : 0 });
            }
          } else if (/^containers/.test(x)) tell({ step: 'looking' });
          else if (
            (m =
              /^prepared\s+(\d+)\/(\d+) shaders(?: \((\d+) cached, (\d+) newly translated, (\d+) pipelines, (\d+) skipped)?/.exec(
                x,
              ))
          )
            sum = {
              done: Number(m[1]),
              all: Number(m[2]),
              cached: Number(m[3] || 0),
              made: Number(m[4] || 0),
              pipelines: Number(m[5] || 0),
            };
          else if (x.trim()) {
            last.push(x.trim());
            if (last.length > 12) last.shift();
          }
        }
      };
      c.stdout.on('data', hear);
      c.stderr.on('data', hear);
      const end = (code, e) => {
        if (this.worker !== c) return;
        hear('\n');
        this.worker = null;
        setTimeout(() => helpers.delete(c.pid), 30000).unref?.(); // Windows may list it for a moment longer
        if (this.halted) return ok({ stopped: true });
        if (e || code || !sum?.all) {
          const why =
            e?.message ||
            last.filter(x => /error|incomplete|refused|no replacement/i.test(x)).pop() ||
            (sum ? 'No shaders were found in the game folder' : `The engine stopped with code ${code}`);
          log.error('shaders', why);
          return no(
            Error(
              /space/i.test(why)
                ? 'The drive ran full. Free some space and press it again, it goes on where it stopped'
                : why.slice(0, 200),
            ),
          );
        }
        const r = {
          ...sum,
          engine: this.version?.engine || '',
          from: this.version?.from || '',
          driver: driver || '',
          solid: this.solid,
          game: this.stamp(d),
          seconds: Math.round((Date.now() - t0) / 1000),
          at: Date.now(),
        };
        write(path.join(this.dir, 'config', 'shaders.json'), JSON.stringify(r));
        log.info('shaders', JSON.stringify(r));
        ok(r);
      };
      c.on('error', e => end(1, e));
      c.on('close', code => end(code));
    });
  }
  cool() {
    const c = this.worker;
    if (!c) return false;
    this.halted = true;
    c.kill();
    return true;
  }
  // stops it, and is done when it is really gone. What is prepared stays, and it goes on from there next time
  async settle(ms = 15000) {
    if (!this.cool()) return false;
    for (let t = Date.now(); this.worker && Date.now() - t < ms;) await new Promise(r => setTimeout(r, 100));
    if (this.worker) throw Error('The shader preparation does not stop. Close KOVAX, open it again and press Play');
    return true;
  }
  hold() {
    const low = this.results().kovax?.low;
    return low ? ['60', '40', '30'].find(x => Number(x) <= low + 1) || '30' : '';
  }
  before() {
    return there(this.first) ? fs.readFileSync(this.first, 'utf8') : '';
  }
  // on automatic KOVAX aims for 120 real frames, or what a faster screen can show. In-between frames never push it down
  most(o, hz) {
    return CAPS.includes(o.cap) ? '' : CAPS.findLast(x => Number(x) <= Math.max(120, (hz || 0) + 1));
  }
  // an engine without our longer list of limits keeps 60 in its settings, and gets the rest when it starts
  held(c) {
    return this.version?.rates ? c : held(c);
  }
  over(c) {
    return this.version?.rates ? {} : over(c);
  }
  // o: { rate: auto|off|2x|3x|4x, by: auto|dlss|fsr|xess, reflex: auto|off|on|boost, cap: auto|30 to 240 }
  // o.own: what you set yourself on the Graphics page. It always wins over the profile
  tune(profile, hw, o = {}, fresh) {
    const note = this.tuneProfile(profile, hw, o, fresh);
    if (o.own && Object.keys(o.own).length) write(this.mine, put(fs.readFileSync(this.mine, 'utf8'), o.own));
    return note;
  }
  // takes a setting of yours away again: back to what the first settings had
  unset(keys) {
    if (this.inUse) throw Error('Close the game first');
    if (there(this.mine))
      write(this.mine, put(fs.readFileSync(this.mine, 'utf8'), Object.fromEntries(keys.map(k => [k, read(this.before(), k)]))));
  }
  // what the settings say now, for these keys
  values(keys) {
    const t = there(this.mine) ? fs.readFileSync(this.mine, 'utf8') : '';
    return Object.fromEntries(keys.map(k => [k, read(t, k)]));
  }
  tuneProfile(profile, hw, o = {}, fresh) {
    const p = PROFILES[profile];
    if (!p) throw Error('No such profile');
    const top = Array.isArray(p.cap) ? '' : this.most(o, hw.screen?.hz || 0);
    this.lift = LIFT(hw, o.cpu);
    const first = this.before(),
      exact = this.exact(profile, o);
    if (exact) o = { ...o, rate: exact.rate, by: exact.by };
    else o = pace(o, hw.screen?.hz || 0);
    const base = !fresh && there(this.mine) ? fs.readFileSync(this.mine, 'utf8') : first;
    if (!p.set) {
      write(this.mine, base || '[picture]\n');
      this.plan({});
      return '';
    }
    const t = tier(hw.gpu),
      e = road(hw.gpu, this.engine, o),
      same = profile === 'original',
      pic = profile === 'radeon' ? radeon(hw.gpu, o.radeon) : { ...p.set[t] };
    // exactly as you had it in the settings you brought along: every one of them, the unlocker too, so it looks and runs the same
    if (exact && (exact.rate === 'off' || (e.n.rate && !e.n.note))) {
      write(
        this.mine,
        put(base, {
          ...Object.fromEntries(KEYS.concat('frame_generation', 'frame_generator', 'reflex').map(k => [k, read(first, k)])),
          ...(['off', 'on', 'boost'].includes(o.reflex) ? { reflex: o.reflex } : {}),
          ...(CAPS.includes(o.cap) ? { frame_rate: this.held(o.cap) } : top ? { frame_rate: this.held(top) } : {}),
          ...(o.lighter && ['full', 'default'].includes(read(first, 'texture_detail')) ? { texture_detail: '1 level down' } : {}),
        }),
      );
      this.plan({ unlock: true, ...(CAPS.includes(o.cap) ? this.over(o.cap) : top ? this.over(top) : {}) });
      return '';
    }
    // the original picture keeps your upscaler. In-between frames cannot work without one: then it is DLSS or FSR at Quality, which draws as many pixels as the game does by itself (1280x720 for a 1080p screen)
    if (!same) Object.assign(pic, e.up);
    else if (e.n.rate && !['dlss', 'fsr', 'xess'].includes(read(first, 'upscaler')))
      Object.assign(pic, {
        upscaler: e.up.upscaler || e.n.by,
        upscaler_mode: read(first, 'upscaler_mode') === 'default' ? 'quality' : read(first, 'upscaler_mode'),
      });
    if (o.lighter && ['full', 'default'].includes(pic.texture_detail || read(first, 'texture_detail')))
      pic.texture_detail = '1 level down'; // video memory ran out last time, and you allowed this
    const hz = hw.screen?.hz || 0;
    let cap = CAPS.includes(o.cap) ? o.cap : Array.isArray(p.cap) ? this.hold() || p.cap[t] : p.cap || read(first, 'frame_rate'),
      note = e.note;
    if (top) cap = top;
    else if (!CAPS.includes(o.cap) && !e.n.rate && hz && Number(cap) > 60)
      cap = CAPS.findLast(x => Number(x) <= Math.min(hz + 1, Number(cap))) || '60';
    if (e.n.rate && hz && (Number(cap) || 60) * e.n.rate > hz + 1 && !top && !CAPS.includes(o.cap)) {
      cap = fit(cap, e.n.rate, hz);
      note ||= o.fewer
        ? `Your screen shows ${hz} pictures a second, which is too few for ${o.fewer}x. KOVAX uses ${e.n.rate}x with ${cap} real frames, so the controls stay quick`
        : `Your screen shows ${hz} pictures a second, so the game is held at ${cap} real frames. With ${e.n.rate}x that is ${cap * e.n.rate} on screen, evenly spaced`;
    }
    const lows = this.results().kovax?.low;
    if (e.n.rate && hw.gpu?.vendor === 'amd' && lows && lows < 38)
      note ||= `Your last game went down to ${lows} real frames. Below about 40 the frames in between look smeared and the controls feel late. A lighter mode helps more than 2x`;
    write(
      this.mine,
      put(base, { ...Object.fromEntries(KEYS.map(k => [k, read(first, k)])), ...pic, frame_rate: this.held(cap), ...e.set }),
    );
    this.plan({ unlock: !!e.n.unlock, ...this.over(cap) });
    return note;
  }
  // the choice about in-between frames in the settings you brought along, when the original picture is on and you left KOVAX on automatic
  exact(profile, o = {}) {
    const m = read(this.before(), 'frame_generation'),
      by = read(this.before(), 'frame_generator');
    return profile === 'original' && (!o.rate || o.rate === 'auto') && (!o.by || o.by === 'auto') && /^(off|[234]x)$/.test(m)
      ? { rate: m, by: ['dlss', 'fsr', 'xess'].includes(by) ? by : 'auto' }
      : null;
  }
  plan(p) {
    write(path.join(this.dir, 'config', 'plan.json'), JSON.stringify(this.lift ? { ...p, lift: this.lift } : p));
  }
  // everything that is not as the game has it by itself, said openly
  changes() {
    if (!there(this.mine)) return [];
    const a = this.before(),
      b = fs.readFileSync(this.mine, 'utf8');
    return SHOWN.map(([k, name]) => ({ key: k, name, was: read(a, k), is: read(b, k), picture: !PACE.includes(k) })).filter(
      x => x.was !== x.is,
    );
  }
  // Your progress lives in KOVAX's own folder. Saves from anywhere else only come in when you ask for it, with bring()
  mine0(from, to) {
    const l = q =>
        there(q)
          ? fs
              .readdirSync(q, { recursive: true, withFileTypes: true })
              .filter(e => e.isFile())
              .map(e => path.join(e.parentPath || e.path, e.name))
          : [],
      all = l(from);
    fs.rmSync(`${to}.new`, { recursive: true, force: true });
    fs.mkdirSync(`${to}.new`, { recursive: true });
    if (all.length) fs.cpSync(from, `${to}.new`, { recursive: true });
    const got = l(`${to}.new`),
      size = q => q.reduce((t, f) => t + fs.statSync(f).size, 0);
    if (got.length !== all.length || size(got) !== size(all)) {
      fs.rmSync(`${to}.new`, { recursive: true, force: true });
      throw Error('Your story could not be copied completely, so nothing was started');
    }
    fs.renameSync(`${to}.new`, to);
    return all.length;
  }
  own(d) {
    const base = path.join(this.dir, 'data');
    for (const n of LINKS) fs.mkdirSync(path.join(base, TITLE, n), { recursive: true });
    return { ...d, data: base };
  }
  // saves from any folder that holds some: a backup, or a folder you choose. It is only read. What KOVAX had goes to "before"
  bring(title) {
    if (this.inUse) throw Error('Close the game first');
    const name = /^[0-9A-F]{8}$/i.test(path.basename(title)) ? path.basename(title) : TITLE,
      b = path.join(this.dir, 'data', name),
      at = String(Date.now());
    if (path.resolve(title) === path.resolve(b)) throw Error('KOVAX has these saves already');
    if (!there(path.join(title, 'saves'))) throw Error('There are no saves in that folder');
    fs.mkdirSync(b, { recursive: true });
    let n = 0;
    const done = [];
    try {
      for (const k of LINKS) {
        const from = path.join(title, k),
          y = path.join(b, k),
          old = path.join(this.dir, 'before', at, k);
        if (!there(from)) continue;
        const s = fs.lstatSync(y, { throwIfNoEntry: false });
        if (s?.isSymbolicLink()) fs.unlinkSync(y);
        else if (s) {
          fs.mkdirSync(path.dirname(old), { recursive: true });
          fs.renameSync(y, old);
        }
        done.push([y, s && !s.isSymbolicLink() ? old : '']);
        n += this.mine0(from, y);
      }
    } catch (e) {
      for (const [y, old] of done) {
        fs.rmSync(y, { recursive: true, force: true });
        if (old) fs.renameSync(old, y);
      }
      throw e;
    }
    for (const k of LINKS) fs.mkdirSync(path.join(b, k), { recursive: true });
    // the graphics settings that lie next to the saves are what "Original picture" goes back to
    const ini = path.join(title, 'settings.ini');
    if (there(ini)) write(this.first, fs.readFileSync(ini));
    log.info('kovax', `${n} save files brought over`);
    return n;
  }
  // before anything is deleted: the links go first, so nothing can reach through them
  unlink() {
    const p = path.join(this.dir, 'data');
    if (!there(p)) return;
    this.hand(p);
    for (const n of fs.readdirSync(p))
      for (const l of LINKS) {
        const y = path.join(p, n, l),
          s = fs.lstatSync(y, { throwIfNoEntry: false });
        if (!s) continue;
        if (!s.isSymbolicLink()) {
          if (s.isDirectory() && fs.readdirSync(y).length)
            throw Error(
              'There are saves in the KOVAX folder that are nowhere else. Start the game with KOVAX once, then try again',
            );
          continue;
        }
        fs.unlinkSync(y);
        if (fs.lstatSync(y, { throwIfNoEntry: false })) throw Error('A link to your saves could not be removed');
      }
  }
  // when the story lives here and KOVAX is taken away, the story goes to your Documents first, checked file by file
  hand(p) {
    const out = path.join(
      this.docs || path.join(process.env.USERPROFILE || process.env.HOME || this.dir, 'Documents'),
      'GTA VI saves from KOVAX',
    );
    if (out.startsWith(this.dir + path.sep)) throw Error('No place was found for your saves');
    let n = 0;
    for (const t of fs.readdirSync(p))
      for (const l of LINKS) {
        const y = path.join(p, t, l),
          s = fs.lstatSync(y, { throwIfNoEntry: false });
        if (!s || s.isSymbolicLink()) continue;
        const l0 = q => fs.readdirSync(q, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).length,
          all = l0(y);
        if (all) {
          const to = path.join(out, `${t} ${Date.now()}`, l);
          fs.cpSync(y, to, { recursive: true });
          if (l0(to) !== all) throw Error('Your saves could not be copied to Documents completely, so nothing was deleted');
          n += all;
        }
        fs.rmSync(y, { recursive: true });
      }
    if (n) log.info('kovax', `${n} save files to Documents`);
  }
  // its own shader cache. Every shader and pipeline the engine makes stays in here
  get cache() {
    return path.join(this.dir, 'cache');
  }
  renew() {
    const v = this.version;
    if (v && v.kovax !== VERSION) write(this.about, JSON.stringify({ ...v, kovax: VERSION }));
  }
  remove() {
    if (this.inUse) throw Error('Close the game first');
    if (this.worker) throw Error('Stop preparing the shaders first');
    this.unlink();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
  // the engine wants 2 GB of shader memory in the NVIDIA driver, or the card can drop out in the middle of a game. That is a setting of the driver, so it is only made after a yes,
  // for KOVAX-Engine.exe alone, in a profile of its own. Windows asks for it once. 0: it is set, 2: needs the administrator, 3: nothing to set here
  // the driver also keeps finished pipelines. Everybody shares one small store, so those of the game are thrown out again and built again while you play. KOVAX gets a store of its own, up to 16 GB, inside its own folder
  get store() {
    return path.join(this.dir, 'driver');
  }
  heap(admin) {
    return new Promise(done => {
      try {
        fs.mkdirSync(this.store, { recursive: true });
      } catch {
        /* the engine says so */
      }
      const env = { ...process.env, LOCALAPPDATA: this.store, NO_COLOR: '1' },
        end = c => done(c ?? 1),
        q = s => `'${s.replaceAll("'", "''")}'`;
      delete env.LARP_CACHE_DIR;
      if (!admin || process.platform !== 'win32') {
        const c = spawn(this.exe, ['nvprofile'], { cwd: this.engine, env, windowsHide: true, stdio: 'ignore', timeout: 60000 });
        c.on('error', () => end(1));
        c.on('close', end);
        return;
      }
      // in plain sight: an ordinary window, nothing encoded
      const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'),
        c = spawn(
          path.join(sys, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `try { $p = Start-Process -FilePath ${q(path.join(sys, 'cmd.exe'))} -ArgumentList ${q(this.driverLine())} -Verb RunAs -Wait -PassThru; exit $p.ExitCode } catch { exit 5 }`,
          ],
          { windowsHide: true, stdio: 'ignore' },
        );
      c.on('error', () => end(1));
      c.on('close', end);
    });
  }
  driverLine() {
    return `/d /s /c "title KOVAX: shader memory in the NVIDIA driver&& set "LARP_CACHE_DIR="& set "LOCALAPPDATA=${this.store}"&& cd /d "${this.engine}"&& "${this.exe}" nvprofile"`;
  }
  // the unlocker for 3x and 4x would open its own menu over the game the first time
  quiet() {
    const f = path.join(this.engine, 'RTX40MFG-UI.ini');
    try {
      if (!there(f)) fs.writeFileSync(f, '[Overlay]\r\nFirstLaunchMenuShown=1\r\n');
    } catch {
      /* it only shows its menu then */
    }
  }
  way(d) {
    const env = {
        LARP_OVERLAY_THEME: THEME,
        LARP_DATA_DIR: d.data,
        LARP_SHADER_REPLACE: path.join(this.engine, 'shader-replace'),
      },
      at = (k, ...p) => {
        const f = path.join(this.engine, ...p);
        if (there(f)) env[k] = f;
      };
    at('LARP_DLSS_PATH', 'dlss');
    at('LARP_STREAMLINE_DIR', 'streamline');
    const p = json(path.join(this.dir, 'config', 'plan.json')) || {},
      un = p.unlock || !('unlock' in p);
    const lift = p.lift;
    if (lift) {
      for (const [k, v] of Object.entries(lift.env)) if (!d.env?.[k]) env[k] = v;
      this.quiet();
    }
    env.LARP_PIPELINE_BANNER = 'startup';
    if (this.solid) env.LARP_PROMOTE_BINDINGS = '0';
    if (p.fps > 60 && p.fps <= 240) env.LARP_FRAME_RATE = String(p.fps);
    if (!d.env?.VIKING_PIPELINE_DROP_MS) env.VIKING_PIPELINE_DROP_MS = '0';
    if (un) at('LARP_MFG_UNLOCKER', 'mfg', 'MFGUnlocker.dll');
    at('LARP_FSR_PATH', 'fsr');
    at('LARP_XESS_PATH', 'xess');
    env.LARP_CACHE_DIR = this.cache;
    env.LARP_MNK_BINDINGS = path.join(this.dir, 'config', 'bindings.ini');
    return {
      file: this.exe,
      cwd: this.engine,
      env,
      unset: PARTS.map(p => p[0]).filter(k => !(k in env)),
      args: lift && lift.console && !d.chosen ? ['--console', lift.console] : [],
    };
  } // nothing is ever loaded from a folder that is not KOVAX's
  begin(d) {
    this.end();
    const f = this.place(d) || path.join(this.dir, 'data', TITLE, 'settings.ini');
    const was = there(f);
    if (was) {
      const b = fs.readFileSync(f);
      write(this.theirs, b);
      if (!fs.readFileSync(this.theirs).equals(b)) throw Error('Your settings could not be copied, so nothing was changed');
    }
    write(this.mark, JSON.stringify({ file: f, was }));
    write(f, fs.readFileSync(this.mine));
    log.info('kovax', 'settings in place');
  }
  // after the game, or at the next start if the PC went off in between
  end() {
    const u = this.inUse;
    if (!u) return false;
    try {
      if (there(u.file)) write(this.mine, fs.readFileSync(u.file));
    } catch (e) {
      log.error('kovax keep', e);
    }
    if (u.was) write(u.file, fs.readFileSync(this.theirs));
    else fs.rmSync(u.file, { force: true });
    fs.rmSync(this.mark, { force: true });
    log.info('kovax', 'settings kept');
    return true;
  }
  now() {
    const t = there(this.mine) ? fs.readFileSync(this.mine, 'utf8') : '';
    return t
      ? Object.fromEntries(
          [
            'upscaler',
            'upscaler_mode',
            'frame_rate',
            'frame_generation',
            'frame_generator',
            'reflex',
            'draw_scale',
            'crowd_density',
            'traffic_density',
            'texture_detail',
          ].map(k => [k, read(t, k)]),
        )
      : null;
  }
  results() {
    return json(this.scores) || {};
  }
  keep(runner, r) {
    const l = this.history(),
      a = this.results();
    a[runner] = r;
    write(this.scores, JSON.stringify(a));
    l.push({ runner, ...r });
    write(path.join(this.dir, 'history.json'), JSON.stringify(l.slice(-60)));
  }
  // every measured game, oldest first
  history() {
    const l = json(path.join(this.dir, 'history.json'));
    return Array.isArray(l)
      ? l
      : Object.entries(this.results())
          .map(([runner, r]) => ({ runner, ...r }))
          .sort((a, b) => a.at - b.at);
  }
  forget() {
    for (const f of [this.scores, path.join(this.dir, 'history.json')]) fs.rmSync(f, { force: true });
  }
  // the settings as they are now, before something changes them, and back again
  mark_(choice) {
    if (there(this.mine))
      write(
        path.join(this.dir, 'config', 'undo.json'),
        JSON.stringify({
          choice,
          text: fs.readFileSync(this.mine, 'utf8'),
          plan: json(path.join(this.dir, 'config', 'plan.json')) || {},
          at: Date.now(),
        }),
      );
  }
  // what a change would do, setting by setting, without doing it
  preview(f) {
    const a = fs.readFileSync(this.mine, 'utf8'),
      p = json(path.join(this.dir, 'config', 'plan.json')) || {};
    let b;
    try {
      f();
      b = fs.readFileSync(this.mine, 'utf8');
    } finally {
      write(this.mine, a);
      this.plan(p);
    }
    return SHOWN.map(([k, name]) => ({ key: k, name, was: read(a, k), is: read(b, k), picture: !PACE.includes(k) })).filter(
      x => x.was !== x.is,
    );
  }
  get undo() {
    const u = json(path.join(this.dir, 'config', 'undo.json'));
    return u && there(this.mine) && u.text !== fs.readFileSync(this.mine, 'utf8') ? u : null;
  }
  back() {
    const u = this.undo;
    if (!u) throw Error('Nothing to put back');
    if (this.inUse) throw Error('Close the game first');
    write(this.mine, u.text);
    this.plan(u.plan);
    fs.rmSync(path.join(this.dir, 'config', 'undo.json'), { force: true });
    return u.choice;
  }
}
// ---- measuring. The engine writes the frames the game really made to its log every five seconds. In-between frames are not in that number;
// a line of their own says how many pictures reached the screen for each real frame. 1 means none, even while the setting is on
function tail(file, most) {
  try {
    const n = fs.statSync(file).size,
      h = fs.openSync(file, 'r'),
      b = Buffer.alloc(Math.min(n, most));
    fs.readSync(h, b, 0, b.length, Math.max(0, n - b.length));
    fs.closeSync(h);
    return b.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
  } catch {
    return '';
  }
}
const mid = (l, q = 0.5) => (l.length ? l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] : null);
const CAUSE = {
  prep_ms: 'processor',
  pre_prep_ms: 'processor',
  thin_wait_ms: 'processor',
  gpu_wait_ms: 'card',
  present_ms: 'screen',
  dlssfg_ms: 'in-between frames',
  pso_wait_ms: 'shaders',
  heapfeed_ms: 'video memory',
  residency_ms: 'video memory',
  copies_ms: 'video memory',
  copyback_ms: 'video memory',
  reflex_ms: 'frame limit',
  frame_wait_ms: 'frame limit',
};
function frames(text) {
  const out = [];
  let p99 = 0,
    worst = 0,
    each = 1,
    hits = [];
  for (const m of text.matchAll(
    /times between presents over \d+ frames:.*?99th ([\d.]+), longest ([\d.]+)|: ([\d.]+) fps, ([\d.]+) ms\/frame \(([\d.]+) ms preparing.*? (\d+) draws\/frame|frame generation: (?:running .*?presented_each=(\d+)|(paused|off|stopped|window focus))|hitch: frame interval exceeded threshold (.*)/gi,
  )) {
    if (m[1]) {
      p99 = Number(m[1]);
      worst = Number(m[2]);
    } else if (m[7]) each = Math.max(1, Number(m[7]));
    else if (m[8]) each = 1;
    else if (m[9]) {
      const v = Object.fromEntries([...m[9].matchAll(/(\w+)=([\d.]+)/g)].map(x => [x[1], Number(x[2])])),
        k = Object.keys(CAUSE).reduce((a, b) => ((v[b] || 0) > (v[a] || 0) ? b : a));
      if (v.dt_ms < 3000) hits.push({ ms: v.dt_ms, why: (v[k] || 0) > v.dt_ms * 0.25 ? CAUSE[k] : 'unknown' });
    } else {
      out.push({
        fps: Number(m[3]),
        prep: Number(m[5]),
        draws: Number(m[6]),
        p99,
        worst,
        each,
        shown: Number(m[3]) * each,
        hits,
      });
      p99 = worst = 0;
      hits = [];
    }
  }
  return out;
}
function measure(file, samples, look = '') {
  const l = frames(tail(file, 12e6)).filter(x => x.draws > 1500 && x.fps > 5);
  if (l.length < 12) return null; // a minute in the city at least
  const f = l.map(x => x.fps),
    s = samples.filter(x => x.gpu > 5),
    p = l.map(x => x.p99).filter(Boolean),
    h = l.flatMap(x => x.hits),
    w = {};
  for (const x of h) w[x.why] = (w[x.why] || 0) + 1;
  const made = l.filter(x => x.each > 1);
  return {
    fps: Math.round(mid(f)),
    low: Math.round(mid(f, 0.05)),
    worst: p.length ? Math.round(1000 / mid(p)) : null,
    even: p.length ? Math.round((mid(p) / (1000 / mid(f))) * 10) / 10 : null,
    shown: made.length ? Math.round(mid(made.map(x => x.shown))) : null,
    made: Math.round((made.length / l.length) * 100),
    hitches: h.length,
    why: Object.entries(w).sort((a, b) => b[1] - a[1])[0]?.[0] || '',
    spikes: l.filter(x => x.worst > 120).length,
    minutes: Math.max(1, Math.round(l.length / 12)),
    gpu: mid(s.map(x => x.gpu)),
    heat: s.length ? Math.max(...s.map(x => x.heat)) : null,
    vram: mid(
      s.map(x => (x.vram / x.vramAll) * 100),
      0.9,
    ),
    cpu: mid(samples.map(x => x.cpu).filter(x => x !== null && x !== undefined)),
    ram: mid(samples.map(x => x.ram)),
    look,
    at: Date.now(),
  };
}
// two games can only be compared when the picture was the same. This is what the picture was made of
const LOOK = SHOWN.map(x => x[0]).filter(k => !PACE.includes(k));
const lookOf = text => LOOK.map(k => read(text, k)).join('|');
const FIX = {
  processor: 'The processor could not keep up. Fewer people and cars or less far detail help; a softer picture does not.',
  card: 'The graphics card was busy. A lower upscaler mode helps.',
  shaders: 'New shaders were being built. That stops by itself once you have been everywhere.',
  'video memory': 'Textures were moved in and out of video memory. Texture detail one level down helps.',
  screen: 'Windows or the screen held the picture back. Close overlays and recorders.',
  'in-between frames': 'Making in-between frames took too long. Try 2x, or turn them off.',
  'frame limit': 'The frame limit was waiting. Choose a lower steady speed.',
  unknown: 'The engine did not say why.',
};
// which profile would help, from what was measured in your own last games. Never a promise about how much
function suggest(r, hw) {
  if (!r)
    return {
      profile: '',
      why: 'Play a few minutes in the city with KOVAX first. The advice comes from what is measured on your own PC',
    };
  if (r.fps >= 55 && r.low >= 40)
    return { profile: '', why: `You had ${r.fps} real frames a second, ${r.low} at the lowest. Nothing needs to change` };
  if (r.vram >= 93)
    return {
      profile: tier(hw.gpu) ? 'balanced' : 'performance',
      why: 'Your video memory was almost full. Lighter textures and less far detail stop the hitches that causes',
    };
  if (r.gpu !== null && r.gpu < 80)
    return {
      profile: 'performance',
      why: 'Your processor is what holds the game back. Fewer people and cars and less far detail take work off it',
    };
  return {
    profile: r.fps < 35 ? 'performance' : 'balanced',
    why: `Your graphics card was ${r.gpu ?? 'nearly '}% busy at ${r.fps} real frames a second. Fewer pixels and a little less detail give it room`,
  };
}
// plain advice, each line from a number that was really measured
function advise(r, hw, now) {
  if (!r) return [];
  const o = [],
    up = now?.upscaler_mode;
  if (r.gpu !== null)
    o.push(
      r.gpu >= 94
        ? [
            'Your graphics card is the limit',
            'That is normal and good: it is working for your picture. For more fps lower the upscaler mode or far detail.',
          ]
        : r.gpu < 80
          ? [
              'Your processor is the limit',
              'The card was waiting. Fewer people and cars, and less far detail, help more than a softer picture.',
            ]
          : ['Card and processor are well balanced', 'Neither one holds the other back much.'],
    );
  if (r.vram >= 93)
    o.push(['Video memory is almost full', 'That causes hitches when driving. Set Texture detail one level down.']);
  if (r.heat >= 84)
    o.push([`The card reached ${r.heat} °C`, 'It may slow itself down. Clean the fans, give the PC air, or use Ultra Smooth.']);
  if (r.ram >= 92) o.push(['Windows memory is almost full', 'Close browsers and other games before you play.']);
  if (r.hitches > r.minutes) o.push([`${r.hitches} hitches in ${r.minutes} minutes`, FIX[r.why] || FIX.unknown]);
  if (now && now.frame_generation !== 'off' && now.frame_generation !== 'default' && r.made !== undefined && r.made < 60)
    o.push([
      'In-between frames were often missing',
      `They reached the screen only ${r.made}% of the time. The engine pauses them in menus, when the window is not in front, and when the game gives it nothing to work with.`,
    ]);
  if (r.shown && r.fps < 40)
    o.push([
      `Your controls answer at ${r.fps} fps`,
      'In-between frames make movement look smoother, not quicker. Under 40 real frames a lower far detail does more for the feel.',
    ]);
  if (hw && !hw.hags && hw.gpu.vendor === 'nvidia' && hw.gpu.gen >= 40)
    o.push([
      'GPU scheduling is off in Windows',
      'NVIDIA in-between frames need it: Settings, Display, Graphics, Hardware-accelerated GPU scheduling.',
    ]);
  void up;
  return o.map(([title, text]) => ({ title, text }));
}
module.exports = {
  CAPS,
  LIFT,
  Kovax,
  EXE,
  suggest,
  pace,
  fit,
  PROFILES,
  MODES,
  RDNA,
  radeon,
  VERSION,
  tier,
  best,
  road,
  makers,
  between,
  lookOf,
  put,
  read,
  frames,
  tail,
  measure,
  advise,
};

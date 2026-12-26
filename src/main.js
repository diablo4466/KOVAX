'use strict';
// KOVAX. This file is the program itself: the window, the settings, and every action the page may ask for.
// The runner is in core/kovax.js, starting the game in core/game.js, fetching the engine in core/engine.js.
const { app, BrowserWindow, ipcMain, dialog, shell, session, net, Notification, screen: monitors } = require('electron');
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os'),
  crypto = require('node:crypto');
const pkg = require('../package.json'),
  log = require('./core/log'),
  store = require('./core/store'),
  game = require('./core/game'),
  saves = require('./core/saves'),
  kv = require('./core/kovax'),
  engine = require('./core/engine'),
  hardware = require('./core/hardware'),
  vram = require('./core/vram'),
  updates = require('./core/updates'),
  line = require('./core/net'),
  finder = require('./core/find'),
  { Power } = require('./core/power'),
  GRAPHICS = require('./core/graphics.json'),
  OPTIONS = require('./core/options.json'),
  { Played } = require('./core/played');

app.setName('KOVAX');
app.setAppUserModelId('KOVAX.Runner');
if (!app.isPackaged && process.env.KX_DATA) app.setPath('userData', process.env.KX_DATA);
const DATA = app.getPath('userData'),
  HOME = path.join(process.env.LOCALAPPDATA || DATA, 'KOVAX Runner'),
  DOCS = app.getPath('documents'),
  FILE = path.join(DATA, 'settings.json'),
  LOGS = path.join(DATA, 'logs'),
  HW = path.join(DATA, 'hardware.json');
const kovax = new kv.Kovax(HOME, DOCS),
  DISCORD = 'https://discord.gg/8qa6hNUc4',
  OPT = new Map(OPTIONS.flatMap(g => g.items).map(x => [x.key, x])),
  power = new Power(path.join(DATA, 'power-plan.txt')),
  ALL = new Map(GRAPHICS.flatMap(g => g.items).map(x => [x.key, x])),
  IN_FILE = [...ALL.keys()].filter(k => k !== 'resolution'); // the size of the picture is given at the start

// the uninstaller asks for this: no window, only an answer. It gets a data folder of its own for the moment, so nothing in the real one is held open
const wipe = process.argv.includes('--remove-all');
if (wipe) {
  app.setPath('userData', path.join(app.getPath('temp'), 'kovax-bye'));
  (async () => {
    let r;
    try {
      r = require('./core/clean').run({ data: DATA, kovax, docs: DOCS, open: !!(await game.running()) });
    } catch (e) {
      r = { code: 1, did: [], bad: [e.message] };
    }
    if (process.env.KX_TEST) console.log(JSON.stringify(r));
    app.exit(r.code);
  })();
}
if (!wipe && !app.requestSingleInstanceLock()) app.exit(0);
for (const s of ['disable-component-update', 'disable-background-networking', 'no-pings']) app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch('lang', 'en-GB');
// without this the browser part would fetch a dictionary by itself
app.on('session-created', s => {
  s.setSpellCheckerEnabled(false);
  if (process.platform !== 'darwin') s.setSpellCheckerLanguages([]);
});

if (!wipe) log.open(LOGS);
process.on('uncaughtException', e => {
  log.error('crash', e);
  if (app.isReady()) dialog.showErrorBox('KOVAX hit a problem', `${e.message}\n\nThe details are under Settings, Diagnostics.`);
});
process.on('unhandledRejection', e => log.error('rejected', e instanceof Error ? e : String(e)));

// ---- settings
const START = {
  paths: { game: '', console: '', extra: '' },
  view: { size: '1280x800', full: false, motion: true, scale: 100 },
  startup: { withWindows: false, page: 'play' },
  notify: { game: true, backup: true },
  backup: { auto: true, minutes: 10, before: true, keep: 30 },
  updates: { check: true },
  runner: {
    profile: 'original',
    rate: 'auto',
    by: 'auto',
    reflex: 'auto',
    cap: 'auto',
    cpu: 'auto',
    heap: 0,
    calm: true,
    radeon: 'smooth',
    fell: '',
    own: {},
    engine: {},
  },
  vram: { ...vram.START },
};
let set = store.load(FILE, START),
  win = null,
  last = { step: 'idle', text: '' },
  saveAt = null;
const keep = () => {
    clearTimeout(saveAt);
    saveAt = setTimeout(() => store.save(FILE, set), 200);
  },
  keepNow = () => {
    clearTimeout(saveAt);
    store.save(FILE, set);
  };
const tell = (what, d) => win && !win.isDestroyed() && win.webContents.send('tell', what, d);
const bye = t => Object.assign(Error(t), { told: true });
const toast = (title, body, on) => {
  if (on && Notification.isSupported() && win && !win.isFocused())
    new Notification({ title, body, icon: path.join(__dirname, '../assets/icon.png') }).show();
};

// ---- the game
const backups = wipe ? null : new saves.Backups(path.join(DATA, 'save-backups'));
const played = new Played(path.join(DATA, 'played.json'));
const place = () => ({ home: HOME, skip: set.runner.engine.skipIntro !== 'off', ...set.paths }),
  found = () => game.detect(place());
let playing = false,
  between = '', // a Radeon that would not start with in-between frames gets them switched off again
  pic = '',
  used = null,
  hw = store.load(HW, {}),
  scanning = null,
  copying = -1,
  copyText = '',
  samples = [],
  sampler = null,
  lookOff = null,
  checked = null,
  warmth = null;

const launcher = new game.Launcher(s => {
  if (s.step === 'running') played.start('game');
  else if (!['stopping', 'checking', 'launching'].includes(s.step)) played.stop();
  if (s.step === 'failed' && /x$/.test(between)) {
    set.runner.fell = between;
    set.runner.rate = 'off';
    keepNow();
    tuneKovax().catch(e => log.error('fallback', e));
    log.info('radeon', 'in-between frames off after a failed start');
    between = '';
  }
  last = s;
  tell('game', s);
  if (s.step === 'running') mem.start();
  if (s.step === 'running' && win && !s.outside) win.minimize();
  if (s.step === 'failed') toast('The game did not start', s.text, set.notify.game);
  if (s.ended) {
    win?.restore();
    toast('KOVAX', s.text, set.notify.game);
    autoBackup();
  }
}, LOGS);
const open = async () => !!(await game.running()) || ['launching', 'running', 'stopping'].includes(launcher.state.step);

// ---- this PC
const look = again =>
  hw.gpu && !again && Date.now() - hw.at < 6048e5
    ? Promise.resolve(hw)
    : (scanning ||= hardware
        .scan()
        .then(r => {
          hw = r;
          store.save(HW, r);
          return r;
        })
        .finally(() => {
          scanning = null;
        }));
const know = async again => {
  const h = await look(again);
  try {
    const hz = Math.round(monitors.getPrimaryDisplay().displayFrequency || 0);
    if (hz >= 24 && !process.env.KX_HW) h.screen = { ...h.screen, hz };
  } catch {
    /* what Windows said, then */
  }
  return h;
};
// video memory, watched while the game runs
const mem = new vram.Vram({
  set: () => set.vram,
  program: vram.program,
  names: () => [game.ENGINE],
  lean: on => tell('lean', on),
  change: s => tell('vram', s),
  warn: (m, l) => {
    log.info('vram', m.used, l);
    toast(
      'Video memory is nearly full',
      `The game and Windows use ${(m.used / 1024).toFixed(1)} of ${(l / 1024).toFixed(1)} GB. If it stutters, close other programs or lower the textures in the game`,
      set.notify.game,
    );
  },
});
const measuring = on => {
  sampler?.();
  sampler = null;
  calm(on && set.runner.calm);
  if (!on) return;
  samples = [];
  sampler = hardware.watch(
    () => hw.gpu?.vendor,
    s => {
      samples.push(s);
      if (samples.length > 1500) samples.shift();
    },
    () => mem.last && { last: mem.last, busy: mem.busy },
  );
};
// while the game runs KOVAX's own window steps back: Windows gives its share of the processor to whatever needs it more. It ends with the game
let calmed = false;
const calm = on => {
  if (on === calmed) return;
  calmed = on;
  for (const p of app.getAppMetrics())
    try {
      os.setPriority(p.pid, on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL);
    } catch {
      /* it just closed */
    }
};
// unpacked game data may use a third of what is free, never more than 64 GB. The engine itself would go up to 256
const diskCache = () => {
  try {
    const s = fs.statfsSync(HOME);
    return Math.min(64, Math.max(4, Math.floor((s.bavail * s.bsize) / 3e9)));
  } catch {
    return 16;
  }
};
launcher.before = d => {
  calm(set.runner.calm);
  used = kovax.own(d);
  kovax.begin(used);
  playing = true;
  const way = kovax.way(used);
  way.env.LARP_DSTORAGE_CACHE_GB = String(diskCache());
  for (const [k, v] of Object.entries(set.runner.engine)) if (/^LARP_/.test(k)) way.env[k] = v;
  if (set.runner.engine.power === 'on') power.on().catch(e => log.error('power', e));
  if (set.runner.own.resolution) way.env.LARP_RESOLUTION = set.runner.own.resolution;
  return { ...way, args: [...way.args, ...mem.budgetArgs()] };
};
launcher.after = ran => {
  power.off().catch(e => log.error('power', e));
  measuring(false);
  const long = mem.stop();
  if (long && playing && set.vram.textures && !set.vram.drop) {
    set.vram.drop = true;
    keepNow();
    tuneKovax().catch(e => log.error('textures', e));
    toast(
      'Textures one step lower',
      'Video memory was full for a long time. KOVAX starts one step lower next time. You can undo it under Memory',
      set.notify.game,
    );
  }
  between = playing && kovax.ready && hw.gpu?.vendor === 'amd' ? kovax.now()?.frame_generation || '' : '';
  clearInterval(lookOff);
  try {
    pic = kv.lookOf(fs.readFileSync(kovax.place(used || found()), 'utf8'));
  } catch {
    pic = '';
  }
  try {
    // what was changed with F10 in the game counts as yours from now on
    if (kovax.end()) {
      const now = kovax.values(IN_FILE);
      for (const k of Object.keys(set.runner.own))
        if (k in now) {
          if (now[k] === 'default') delete set.runner.own[k];
          else set.runner.own[k] = now[k];
        }
      keepNow();
    }
  } catch (e) {
    log.error('kovax', e);
  }
  if (ran && playing)
    try {
      const r = kv.measure(path.join(LOGS, 'game.log'), samples, pic);
      if (r) kovax.keep('kovax', r);
    } catch (e) {
      log.error('fps', e);
    }
  playing = false;
};
// heat, load and memory are only read while you look at the Monitor page during a game. A game on its own is left alone
let lookAt = 0;
const looking = () => {
  lookAt = Date.now();
  if (sampler || !['running', 'launching'].includes(launcher.state.step)) return;
  measuring(true);
  clearInterval(lookOff);
  lookOff = setInterval(() => {
    if (Date.now() - lookAt > 15000) {
      clearInterval(lookOff);
      sampler?.();
      sampler = null;
    }
  }, 5000);
};

// ---- finding the game. Runs by itself the first time, and again when the game is not where it was
let games = [],
  searching = null;
const search = () =>
  (searching ||= (async () => {
    tell('search', true);
    const h = os.homedir(),
      near = ['Downloads', 'Desktop', 'Documents', 'Games'].map(n => path.join(h, n));
    games = await finder.find({
      roots: process.env.KX_ROOT && !app.isPackaged ? [process.env.KX_ROOT] : [...near, ...(await finder.drives())],
    });
    log.info('search', `${games.length} found`);
    if (games.length === 1 || (games.length && !fs.existsSync(set.paths.game || ''))) {
      set.paths.game = games[0];
      keepNow();
    }
    return { games, game: set.paths.game };
  })().finally(() => {
    searching = null;
    tell('search', false);
  }));

// ---- setting KOVAX up
const nicely = f =>
  Promise.resolve()
    .then(f)
    .catch(e => {
      log.error('kovax', e);
      throw bye(e.message);
    });
const ownFile = o => ({ ...o, own: Object.fromEntries(Object.entries(set.runner.own).filter(([k]) => k !== 'resolution')) });
const lighter = () => set.vram.textures && set.vram.drop;
const tuneKovax = async fresh =>
  kovax.tune(set.runner.profile, await know(), ownFile({ ...set.runner, lighter: lighter() }), fresh);
// mend: the engine is there already and is fetched once more
async function getKovax(mend) {
  const had = kovax.ready;
  if (had && !mend) throw bye('KOVAX is set up already');
  if (kovax.warming) throw bye('The shaders are still being prepared. Stop that first');
  if (copying >= 0) throw bye('KOVAX is being set up already');
  const h = await know(true);
  if (!['yes', 'test'].includes(h.gpu?.works))
    throw bye(h.gpu?.note || 'KOVAX needs an NVIDIA RTX card, or a Radeon RX 6000 or newer');
  const at = path.join(DATA, 'engine-download'),
    say = (n, t) => {
      n = Math.min(99, Math.round(n));
      if (n === copying && t === copyText) return;
      copying = n;
      copyText = t;
      tell('copying', { n, t });
    };
  copying = 0;
  try {
    fs.mkdirSync(HOME, { recursive: true });
    const f = await nicely(() => engine.stage(at, say, h.gpu?.vendor));
    await nicely(() => kovax.install(f, n => say(80 + n * 0.19, 'Putting everything in its place')));
    if (had && kovax.warmed)
      fs.writeFileSync(path.join(HOME, 'config', 'shaders.json'), JSON.stringify({ ...kovax.warmed, from: kovax.version.from }));
    if (!had) {
      set.runner.profile = kv.best(h);
      await nicely(() => tuneKovax(true));
      keepNow();
    }
    return had ? 'KOVAX is repaired' : 'KOVAX is ready';
  } finally {
    copying = -1;
    copyText = '';
    fs.rmSync(at, { recursive: true, force: true });
    tell('copying', -1);
  }
}
const warm = async () => {
  const h = await know();
  warmth = { step: 'looking' };
  tell('warm', warmth);
  try {
    return await kovax.warm(kovax.own(found()), h.gpu?.driver, m => {
      warmth = m;
      tell('warm', m);
    });
  } finally {
    warmth = null;
    tell('warm', null);
  }
};
// everything the Performance, Monitor and Memory pages show
const runners = async () => {
  const d = found(),
    h = await know(),
    v = kovax.version,
    res = fs.existsSync(kovax.scores) ? kovax.results() : {},
    exact = kovax.ready && kovax.exact(set.runner.profile, set.runner);
  return {
    ready: kovax.ready,
    copying,
    copyText,
    busy: await open(),
    game: !!d.game,
    kovax: v && { version: v.kovax, engine: v.engine, size: v.size, dir: HOME },
    plainName: !!v && v.named === false,
    heap: v && h.gpu?.vendor === 'nvidia' ? (set.runner.heap === 2 ? 'done' : 'need') : '',
    solid: kovax.solid,
    warm: warmth,
    warmed: kovax.warmed && { ...kovax.warmed, now: kovax.warmNow(d, h.gpu?.driver) },
    profile: set.runner.profile,
    best: kv.best(h),
    profiles: Object.entries(kv.PROFILES)
      .filter(([, p]) => !p.amd || h.gpu?.vendor === 'amd')
      .map(([id, p]) => ({ id, name: p.name, about: p.about })),
    opts: Object.fromEntries(['rate', 'by', 'reflex', 'cap', 'cpu', 'calm', 'radeon'].map(k => [k, set.runner[k]])),
    fell: set.runner.fell,
    modes: kv.MODES,
    amd: kv.RDNA(h.gpu),
    makers: kv.makers(h.gpu, kovax.engine),
    auto: exact
      ? { rate: exact.rate === 'off' ? 0 : Number(exact.rate[0]), by: exact.by, yours: true }
      : kv.between(h.gpu, kovax.engine),
    changes: kovax.ready ? kovax.changes() : [],
    now: kovax.now(),
    hw: h,
    vram: mem.state(),
    results: res,
    history: kovax.history().slice(-24),
    advice: res.kovax ? kv.advise(res.kovax, h, kovax.now()) : [],
    undo: kovax.undo ? kovax.undo.at : 0,
    earlier: kovax.earlier?.engine ?? (kovax.earlier ? 'earlier' : ''),
    checked,
  };
};

// ---- saves
const slotsOf = t =>
    saves
      .list(path.dirname(t))
      .filter(s => s.type === 'slot' && !s.mod && path.resolve(s.root) === path.resolve(path.join(t, 'saves'))),
  hasSlots = t => {
    try {
      return slotsOf(t).length > 0;
    } catch {
      return false;
    }
  };
let chosen = [],
  old = [], // folders with old saves, found on this PC
  lookedAt = 0;
// every folder below this one that holds a story. Only read
const stories = (at, deep) => {
  const l = [],
    go = (q, n) => {
      if (l.length > 20) return;
      if (fs.existsSync(path.join(q, 'saves'))) return void l.push(q);
      if (n > 0)
        try {
          for (const e of fs.readdirSync(q, { withFileTypes: true })) if (e.isDirectory()) go(path.join(q, e.name), n - 1);
        } catch {
          /* not ours to read */
        }
    };
  if (path.basename(at) === 'saves') l.push(path.dirname(at));
  else go(at, deep);
  return l.filter(hasSlots);
};
// what a removed KOVAX left in Documents, and the folder you chose
function elsewhere() {
  const all = [],
    seen = new Set(),
    add = (name, dirs) => {
      for (const t of dirs) {
        let k = path.resolve(t);
        try {
          k = fs.realpathSync(k);
        } catch {
          /* as written */
        }
        if (seen.has(k) || k.toLowerCase().startsWith(path.resolve(HOME).toLowerCase() + path.sep)) continue;
        seen.add(k);
        const l = slotsOf(t);
        if (l.length)
          all.push({
            id: crypto.createHash('sha1').update(k).digest('hex').slice(0, 12),
            dir: t,
            name,
            title: l[0].title || 'Story',
            at: l[0].savedAt,
            place: t,
            slots: l.map(s => ({ label: s.label, title: s.title, savedAt: s.savedAt })),
          });
      }
    };
  add('The folder you chose', chosen);
  add('Found on this PC', old);
  try {
    for (const n of fs.readdirSync(DOCS))
      if (/^GTA VI (backup|saves)/.test(n)) add('Backup in Documents', stories(path.join(DOCS, n), 4));
  } catch {
    /* none */
  }
  return all.sort((a, b) => b.at - a.at);
}
const root = () => {
  const l = saves.folders(path.join(HOME, 'data')).filter(s => fs.readdirSync(s).length);
  if (!l.length) throw bye('There are no story saves yet. Play once, or bring your saves over');
  return l[0];
};
// looks for saves of before, and puts the newest ones in by itself as long as KOVAX has none. They are copied, the old folder keeps its own
const hasOwn = () => saves.list(path.join(HOME, 'data')).some(s => s.type === 'slot');
let seekingSaves = null;
const oldSaves = () =>
  (seekingSaves ||= (async () => {
    const h = os.homedir(),
      roots =
        process.env.KX_ROOT && !app.isPackaged
          ? [process.env.KX_ROOT]
          : [
              process.env.LOCALAPPDATA,
              process.env.APPDATA,
              DOCS,
              path.join(h, 'Downloads'),
              path.join(h, 'Desktop'),
              path.join(h, 'Saved Games'),
              set.paths.game && path.dirname(path.dirname(set.paths.game)),
              ...(await finder.drives()),
            ].filter(Boolean);
    old = (await finder.findSaves({ roots, skip: [HOME, DATA] })).filter(hasSlots);
    lookedAt = Date.now();
    log.info('saves', `${old.length} folders with old saves`);
    let took = '';
    if (kovax.ready && !hasOwn() && !(await open())) {
      const best = elsewhere()[0];
      if (best) {
        kovax.bring(best.dir);
        await tuneKovax(true).catch(e => log.error('tune', e));
        took = `${best.title}, saved ${new Date(best.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
        log.info('saves', 'the newest were put in');
        tell('saves');
        tell('good', `Your old save is in: ${took}`);
      }
    }
    return { found: elsewhere().length, took };
  })().finally(() => {
    seekingSaves = null;
  }));
function autoBackup() {
  if (!set.backup.auto) return;
  try {
    const i = backups.auto(root(), set.backup.keep);
    if (i) {
      tell('saves');
      toast('Story save backed up', i.name, set.notify.backup);
    }
  } catch (e) {
    if (!e.told) log.error('auto backup', e);
  }
}
let clock;
const timer = () => {
  clearInterval(clock);
  clock = setInterval(autoBackup, Math.max(2, set.backup.minutes) * 60000);
};

const play = async () => {
  if (copying >= 0) throw bye('KOVAX is being set up, one moment');
  if (updating) throw bye('KOVAX is updating, one moment');
  if (!kovax.ready) throw bye('Set KOVAX up first');
  if (!found().game) await search();
  if (await nicely(() => kovax.settle())) log.info('shaders', 'stopped, the game goes first');
  await kovax.freshen().catch(e => log.error('kovax', e));
  const r = await launcher.start(place());
  if (set.backup.before && r.step !== 'failed') setTimeout(autoBackup, 1200);
  return r;
};

// ---- a newer KOVAX: fetched, checked, installed over this one, and opened again. Engine, shaders, settings and saves are not in that folder
let updating = null;
const NEWER = path.join(DATA, 'update'),
  HERE = path.dirname(process.execPath);
async function updateNow() {
  const u = await updates.check(pkg);
  if (u.state !== 'new') throw bye(u.text);
  if (process.platform !== 'win32' || !fs.existsSync(path.join(HERE, 'Uninstall KOVAX.exe')))
    throw bye('This copy was not installed with the setup. Get the new version from the release page');
  if (copying >= 0) throw bye('KOVAX is being set up, one moment');
  const free = d => {
    const s = fs.statfsSync(d);
    return s.bavail * s.bsize;
  };
  if (free(HERE) < 1e9 || free(DATA) < 3e8) throw bye('The update needs 1 GB of free space');
  const say = (n, t) => tell('updating', { n: Math.floor(n * 100), t });
  try {
    say(0, 'Downloading');
    log.info('update', `${pkg.version} to ${u.version}`);
    const { file, sha } = await updates.fetchSetup(u, NEWER, n => say(n, 'Downloading'));
    if (await open()) throw bye('The update is downloaded. Close the game, then press Update once more');
    if (copying >= 0) throw bye('KOVAX is being set up, one moment');
    say(1, 'Installing. KOVAX opens again by itself');
    await kovax.settle();
    autoBackup();
    keepNow();
    if ((await updates.shaOf(file)) !== sha) throw bye('The download was changed on this PC. Nothing was installed');
    await new Promise((ok, no) => {
      const c = require('node:child_process').spawn(file, ['/S', '/UPDATE'], {
        detached: true,
        stdio: 'ignore',
        cwd: app.getPath('temp'),
      });
      c.once('error', e => {
        log.error('update', e);
        no(bye('Windows would not start the setup. Get it from the release page'));
      });
      c.once('spawn', () => {
        c.unref();
        ok();
      });
    });
    log.info('update', 'the setup takes over');
    setTimeout(() => app.quit(), 600);
    setTimeout(() => app.exit(0), 6000);
    return true;
  } catch (e) {
    tell('updating', null);
    throw e;
  }
}

// ---- everything the page may ask for
const pick = async o => {
  const r = await dialog.showOpenDialog(win, o);
  return r.canceled ? '' : r.filePaths[0];
};
const crashLogs = () => {
  try {
    return fs
      .readdirSync(LOGS)
      .filter(f => /^crash-.*\.log$/.test(f))
      .sort()
      .reverse();
  } catch {
    return [];
  }
};
const DO = {
  boot: () => ({
    updated: process.argv.includes('--updated') ? 'yes' : process.argv.includes('--update-failed') ? 'failed' : '',
    searching: !!searching,
    settings: set,
    version: pkg.version,
    repo: updates.repoOf(pkg),
    game: last,
  }),
  settings: d => {
    for (const k of ['view', 'startup', 'notify', 'backup', 'updates'])
      if (d[k]) for (const [a, b] of Object.entries(d[k])) if (a in START[k] && typeof b === typeof START[k][a]) set[k][a] = b;
    if (d.view) applyView(d.view);
    if (d.startup && process.platform === 'win32' && app.isPackaged)
      app.setLoginItemSettings({ openAtLogin: set.startup.withWindows });
    if (d.backup) timer();
    keep();
    return set;
  },

  // the game
  find: () => {
    const d = found(),
      c = d.runner && d.game && game.command(d);
    return {
      ...d,
      env: undefined,
      check: game.check(d),
      command: c ? [c.file, ...c.args].map(a => (/ /.test(a) ? `"${a}"` : a)).join(' ') : '',
    };
  },
  // the exe, or the folder it is in
  choose: async what => {
    const f = await pick(
      what === 'folder'
        ? { title: 'Choose the folder with your GTA VI files', properties: ['openDirectory'] }
        : {
            title: 'Choose game_scarlett_master.exe',
            properties: ['openFile'],
            filters: [{ name: 'Game', extensions: ['exe'] }],
          },
    );
    if (!f) return false;
    let exe = f;
    if (what === 'folder') {
      [exe] = await finder.find({ roots: [f], deep: 6, ms: 20000 });
      if (!exe) throw bye('There is no game_scarlett_master.exe in that folder. The game files have to be unpacked');
    } else if (!finder.GAME.test(path.basename(f)))
      throw bye('That is not the game. It is called game_scarlett_master.exe or game_scarlett.exe');
    set.paths.game = exe;
    keepNow();
    return exe;
  },
  search: () => search(),
  useGame: async f => {
    if (!games.includes(f)) throw bye('Search again first');
    set.paths.game = f;
    keepNow();
    return true;
  },
  console: c => {
    set.paths.console = ['s', 'x'].includes(c) ? c : '';
    keepNow();
    return true;
  },
  extra: t => {
    set.paths.extra = String(t || '').slice(0, 400);
    keepNow();
    return true;
  },
  play: () => play(),
  stopGame: () => {
    autoBackup();
    return launcher.stop(place());
  },
  played: () => played.now,

  // the runner
  runners,
  runnerStop: () => kovax.cool(),
  runner: async d => {
    if (await open()) throw bye('Close the game first');
    if (copying >= 0) throw bye('KOVAX is still being set up');
    let note = '',
      turned = false;
    const was = set.runner.profile,
      need = () => {
        if (!kovax.ready) throw bye('Set KOVAX up first');
      };
    const opt = {
      rate: ['auto', 'off', '2x', '3x', '4x'],
      by: ['auto', 'dlss', 'fsr', 'xess'],
      reflex: ['auto', 'off', 'on', 'boost'],
      cap: ['auto', ...kv.CAPS],
      cpu: ['auto', 'own'],
      calm: [true, false],
      radeon: Object.keys(kv.MODES),
    };
    if (d.profile && !kv.PROFILES[d.profile]) throw bye('No such profile');
    for (const [k, l] of Object.entries(opt)) if (k in d && !l.includes(d[k])) throw bye('No such setting');
    if (kovax.ready && (d.profile || d.reset || Object.keys(opt).some(k => k in d && k !== 'calm')))
      kovax.mark_({ ...set.runner, profile: was });
    if (d.profile) set.runner.profile = d.profile;
    if ('rate' in d) set.runner.fell = '';
    for (const k of Object.keys(opt))
      if (k in d) {
        set.runner[k] = d[k];
        turned = true;
      }
    if (d.fetch) note = await getKovax(false);
    if (d.heap) {
      need();
      let c = await nicely(() => kovax.heap());
      if (c === 2) c = await nicely(() => kovax.heap(true));
      if (c !== 0 && c !== 3)
        throw bye(
          c === 5
            ? 'Windows was told no, so nothing was changed. KOVAX still starts'
            : 'The NVIDIA driver did not take the setting. KOVAX still starts',
        );
      set.runner.heap = 2;
      note =
        c === 3
          ? 'There is nothing to set on this PC'
          : 'Done. KOVAX has its own shader memory and pipeline store from the next start';
    }
    if ('solid' in d) {
      need();
      kovax.solid = !!d.solid;
      note = `Safer colours are ${d.solid ? 'on' : 'off'}. The pipelines have to be prepared once more`;
    }
    if (d.warm) {
      need();
      if (!d.again && kovax.warmNow(found(), (await know()).gpu?.driver))
        return { ...(await runners()), note: 'The pipelines are ready already, nothing to wait for' };
      const w = await nicely(warm);
      note = w.stopped ? 'Stopped. What is done stays done' : `${w.done.toLocaleString('en')} shaders are ready`;
    } else if ((d.profile || turned) && kovax.ready) note = await nicely(() => tuneKovax());
    if (d.reset) {
      Object.assign(set.runner, {
        rate: 'auto',
        by: 'auto',
        reflex: 'auto',
        cap: 'auto',
        cpu: 'auto',
        calm: true,
        own: {},
        engine: {},
      });
      set.runner.profile = kv.best(await know(true));
      if (kovax.ready) note = await nicely(() => tuneKovax(true));
    }
    // the optimiser shows what it would change and why. It changes nothing before you say yes, and Put it back undoes it
    if (d.suggest) {
      need();
      const h = await know(),
        x = kv.suggest(kovax.results().kovax, h),
        name = kv.PROFILES[x.profile]?.name || '';
      if (!x.profile || x.profile === set.runner.profile)
        return {
          ...x,
          profile: '',
          changes: [],
          why: x.profile ? `KOVAX is on ${name} already, which is what it would suggest. ${x.why}` : x.why,
        };
      const o = { rate: 'auto', by: 'auto', reflex: 'auto', cap: 'auto' };
      return { ...x, name, changes: await nicely(() => kovax.preview(() => kovax.tune(x.profile, h, ownFile(o)))) };
    }
    if (d.undo) {
      const c = await nicely(() => kovax.back());
      if (c) Object.assign(set.runner, c);
      note = 'Everything is as it was before';
    }
    if (d.forget) kovax.forget();
    if (d.rollback) {
      const w = await nicely(() => kovax.rollback());
      checked = null;
      note = `Back on engine ${w.engine || 'from before'}`;
    }
    if (d.verify) {
      need();
      if (kovax.warming) throw bye('The shaders are still being prepared. Stop that first');
      const c = await nicely(() => kovax.verify());
      checked = { at: Date.now(), bad: c.bad.length };
      if (c.bad.length) {
        log.info('verify', c.bad.slice(0, 20).join(', '));
        note = await getKovax(true);
        checked = { at: Date.now(), bad: 0 };
      } else note = `All ${c.files} files are as they should be`;
    }
    if (d.remove) {
      await nicely(() => kovax.settle());
      await nicely(() => kovax.remove());
      set.runner.heap = 0;
      note = 'The engine was removed. Your saves are in Documents';
    }
    // one press for more fps: the light profile, everything else on automatic, and textures that step down before the card runs full
    if (d.boost) {
      need();
      kovax.mark_({ ...set.runner, profile: was });
      Object.assign(set.runner, {
        profile: hw.gpu?.vendor === 'amd' ? 'radeon' : 'performance',
        rate: 'auto',
        by: 'auto',
        reflex: 'auto',
        cap: 'auto',
        cpu: 'auto',
        calm: true,
        radeon: 'performance',
      });
      // on every card, strong ones too: these are what the card and the processor spend most of their time on
      Object.assign(set.runner.own, {
        upscaler_mode: 'performance',
        draw_scale: '50%',
        crowd_density: '50%',
        traffic_density: '50%',
        volumetrics_quality: 'low',
        local_shadow_quality: 'low',
        shadow_grass_shadows: 'low',
        grass_lod: '0.5',
        motion_blur: 'off',
      });
      delete set.runner.own.upscaler;
      delete set.runner.own.texture_detail;
      Object.assign(set.vram, { on: true, warn: true, textures: true });
      await nicely(() => tuneKovax());
      note = 'Boosted. Everything that changed is listed under Performance, and Put it back undoes it';
    }
    keepNow();
    return { ...(await runners()), note };
  },
  // every graphics setting. d: { key: value }, and an empty value gives it back to the profile
  graphics: async d => {
    if (d) {
      if (!kovax.ready) throw bye('Set KOVAX up first');
      if (await open()) throw bye('Close the game first, or press F10 in the game');
      const gone = [];
      for (const [k, v] of Object.entries(d)) {
        const x = ALL.get(k);
        if (!x || (v && !x.choices.includes(v))) throw bye('No such setting');
        if (v) set.runner.own[k] = v;
        else {
          delete set.runner.own[k];
          if (k !== 'resolution') gone.push(k);
        }
      }
      if (gone.length) kovax.unset(gone);
      await nicely(() => tuneKovax());
      keepNow();
    }
    return { ready: kovax.ready, groups: GRAPHICS, own: set.runner.own, now: kovax.values(IN_FILE) };
  },
  // how the engine is started. An empty value goes back to what KOVAX picks
  engine: async d => {
    if (d) {
      if (await open()) throw bye('Close the game first');
      for (const [k, v] of Object.entries(d)) {
        const x = OPT.get(k);
        if (!x || (v && !x.choices.some(c => c[0] === v))) throw bye('No such setting');
        if (v) set.runner.engine[k] = v;
        else delete set.runner.engine[k];
      }
      keepNow();
    }
    return { groups: OPTIONS, own: set.runner.engine };
  },
  discord: () => {
    shell.openExternal(DISCORD);
    return true;
  },
  shortcut: () => {
    if (process.platform !== 'win32') throw bye('Only on Windows');
    const f = path.join(app.getPath('desktop'), 'Play GTA VI.lnk');
    if (
      !shell.writeShortcutLink(f, {
        target: process.execPath,
        args: '--play',
        icon: process.execPath,
        iconIndex: 0,
        description: 'Starts GTA VI with KOVAX',
      })
    )
      throw bye('Windows did not take the shortcut');
    return true;
  },
  scan: () => know(true),
  live: async () => {
    looking();
    return {
      on: ['running', 'launching'].includes(launcher.state.step),
      frames: kv.frames(kv.tail(path.join(LOGS, 'game.log'), 4e5)).slice(-60),
      mem: mem.state(),
      now: samples.at(-1) || (await hardware.sample((await know()).gpu.vendor, { last: mem.last, busy: mem.busy ?? -1 })),
      seen: samples.slice(-60),
    };
  },
  vram: d => {
    const v = set.vram;
    for (const k of ['on', 'warn', 'tidy', 'textures', 'drop']) if (typeof d?.[k] === 'boolean') v[k] = d[k];
    if (Number.isFinite(d?.limit)) v.limit = d.limit >= 1 && d.limit <= 64 ? Math.round(d.limit * 2) / 2 : 0;
    if (Number.isFinite(d?.budget)) v.budget = d.budget >= 4 && d.budget <= 64 ? Math.round(d.budget * 2) / 2 : 0;
    if (!v.textures) v.drop = false;
    keepNow();
    if (!v.on) mem.stop();
    else if (launcher.state.step === 'running') {
      mem.failed = 0;
      mem.start();
    }
    if (d && ('textures' in d || 'drop' in d) && kovax.ready && !kovax.inUse) tuneKovax().catch(e => log.error('textures', e));
    return mem.state();
  },

  // saves
  saves: () => ({
    place: path.join(HOME, 'data'),
    list: saves.list(path.join(HOME, 'data')),
    backups: backups.all().map(({ finger, ...i }) => i),
  }),
  backup: d =>
    backups.make(
      root(),
      'manual',
      String(d?.name ?? '')
        .trim()
        .slice(0, 60),
    ).name,
  restore: async d => {
    if (await open()) throw bye('Close the game first. It would write over the restored save');
    return backups.restore(d.id, root());
  },
  rename: d => backups.rename(d.id, d.name).name,
  remove: d => {
    backups.remove(d.id);
    return true;
  },
  take: async () => {
    const f = await pick({
      title: 'Choose a save backup',
      properties: ['openFile'],
      defaultPath: DOCS,
      filters: [{ name: 'Save backups', extensions: ['zip'] }],
    });
    return f ? backups.take(f).name : '';
  },
  give: async d => {
    const { item } = backups.file(d.id),
      r = await dialog.showSaveDialog(win, {
        title: 'Save a copy of this backup',
        defaultPath: path.join(
          DOCS,
          `${item.name.replace(/[^\w .-]/g, '')} ${new Date(item.made).toISOString().slice(0, 10)}.zip`,
        ),
        filters: [{ name: 'Save backup', extensions: ['zip'] }],
      });
    if (r.canceled) return '';
    backups.give(d.id, r.filePath);
    return r.filePath;
  },
  savesFrom: async d => {
    if (d?.choose) {
      const f = await pick({ title: 'Choose a folder with GTA VI saves', properties: ['openDirectory'], defaultPath: DOCS });
      if (!f) return null;
      const l = stories(f, 4);
      if (!l.length) throw bye('There are no GTA VI story saves in that folder');
      chosen = l;
    }
    return { ready: kovax.ready, seeking: !!seekingSaves, looked: lookedAt, list: elsewhere().map(({ dir, ...x }) => x) };
  },
  savesSeek: () => oldSaves(),
  savesBring: async d => {
    if (await open()) throw bye('Close the game first');
    if (!kovax.ready) throw bye('Set KOVAX up first, then bring your saves over');
    const s = elsewhere().find(x => x.id === d.id);
    if (!s) throw bye('Those saves are not there any more. Press Look again');
    try {
      backups.make(root(), 'before restore', 'Before saves were brought over');
    } catch (e) {
      if (!e.told) throw bye(e.message); // told: there was nothing to back up yet
    }
    const n = await nicely(() => kovax.bring(s.dir));
    await tuneKovax(true).catch(e => log.error('tune', e));
    tell('saves');
    return n;
  },

  // the program
  show: w => {
    const p = {
      logs: LOGS,
      backups: backups.dir,
      saves: path.join(HOME, 'data'),
      runner: HOME,
      legal: path.join(__dirname, '../legal'),
    }[w];
    if (!p || !fs.existsSync(p)) throw bye('That folder does not exist yet');
    shell.openPath(p);
    return true;
  },
  logs: () => {
    const r = [];
    for (const f of fs
      .readdirSync(LOGS)
      .filter(f => /^kovax-.*\.log$/.test(f))
      .sort()
      .slice(-2))
      r.push(...fs.readFileSync(path.join(LOGS, f), 'utf8').trim().split('\n').slice(-150));
    return { lines: r.slice(-200), crashes: crashLogs() };
  },
  clear: async () => {
    if (await open()) throw bye('Close the game first');
    await session.defaultSession.clearCache();
    let n = 0;
    for (const f of fs.readdirSync(LOGS))
      try {
        const p = path.join(LOGS, f),
          s = fs.statSync(p).size;
        fs.rmSync(p);
        n += s;
      } catch {
        /* in use */
      }
    return n;
  },
  update: () => updates.check(pkg),
  openUpdate: async () => {
    const u = await updates.check(pkg);
    if (u.page) shell.openExternal(u.page);
    return !!u.page;
  },
  updateNow: () => (updating ||= updateNow().finally(() => (updating = null))),
  uninstall: async () => {
    if (await open()) throw bye('Close the game first');
    const f = path.join(path.dirname(process.execPath), 'Uninstall KOVAX.exe');
    if (!fs.existsSync(f)) throw bye('This copy was not installed with the setup, so there is no uninstaller');
    require('node:child_process').spawn(f, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 300);
    return true;
  },
  size: () => {
    win.isMaximized() ? win.unmaximize() : win.maximize();
    return true;
  },
  small: () => {
    win.minimize();
    return true;
  },
  quit: () => {
    setTimeout(() => app.quit(), 10);
    return true;
  },
  error: d => {
    log.error('page', String(d).slice(0, 2000));
    return true;
  },
};
ipcMain.handle('do', async (e, what, d) => {
  if (!e.senderFrame?.url.startsWith('file:')) return { error: 'No' };
  if (!Object.hasOwn(DO, what)) return { error: `Unknown: ${what}` };
  try {
    return { ok: (await DO[what](d)) ?? null };
  } catch (x) {
    if (!x.told) log.error(what, x);
    if (x.told || (/^[A-Z][^\n]{3,200}$/.test(x.message) && !x.code)) return { error: x.message };
    if (x.code === 'EBUSY' || x.code === 'EPERM')
      return { error: 'Windows says those files are in use. Close the game and try again' };
    return { error: 'That did not work. The details are under Settings, Diagnostics' };
  }
});

// ---- the window
function applyView(v) {
  if (!win) return;
  if ('full' in v) win.setFullScreen(set.view.full);
  if ('size' in v && !set.view.full) {
    const [w, h] = set.view.size.split('x').map(Number);
    if (w >= 1024 && h >= 576) {
      win.unmaximize();
      win.setSize(w, h);
      win.center();
    }
  }
  if ('scale' in v) win.webContents.setZoomFactor(Math.min(1.5, Math.max(0.7, set.view.scale / 100)));
}
function make() {
  const [w, h] = set.view.size.split('x').map(Number);
  win = new BrowserWindow({
    width: w || 1280,
    height: h || 800,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#0b0910',
    fullscreen: set.view.full,
    icon: path.join(__dirname, '../assets/icon.png'),
    title: 'KOVAX',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_w, _p, ok) => ok(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  win.webContents.on('render-process-gone', (_e, d) => {
    log.error('window died', d.reason);
    if (d.reason !== 'clean-exit') win.reload();
  });
  win.once('ready-to-show', () => {
    win.show();
    applyView({ scale: 1 });
  });
  win.loadFile(path.join(__dirname, 'ui/index.html'));
  win.on('closed', () => {
    win = null;
  });
}
// KOVAX.exe --play starts the game straight away, also when KOVAX is open already
const quick = argv => argv.includes('--play') && play().catch(e => tell('told', e.message));
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (quick(argv)) return;
  win.restore();
  win.focus();
});
if (!wipe)
  app.whenReady().then(async () => {
    log.info('start', pkg.version, `build ${pkg.build}`, process.platform, process.getSystemVersion());
    if (process.argv.some(a => /^--update(d|-failed)$/.test(a))) log.info('update', process.argv.at(-1).slice(2));
    line.use(
      (u, o) => net.fetch(u, { ...o, credentials: 'omit', cache: 'no-store' }),
      (u, o) => fetch(u, o),
    );
    fs.rm(NEWER, { recursive: true, force: true }, () => {});
    make();
    timer();
    if (kovax.inUse) playing = true;
    await launcher.resume(place());
    // the PC went off in the middle of a game: the settings are put in order now
    if (launcher.state.step !== 'running') {
      playing = false;
      power.off().catch(e => log.error('power', e));
      try {
        kovax.end();
      } catch (e) {
        log.error('kovax', e);
      }
      if (kovax.ready) {
        await kovax.freshen().catch(e => log.error('kovax', e));
        kovax.renew();
      }
    }
    if (process.argv.includes('--play')) quick(process.argv);
    else if (!found().game) search().catch(e => log.error('search', e));
    if (kovax.ready && !process.argv.includes('--play') && !hasOwn()) oldSaves().catch(e => log.error('saves', e));
    setTimeout(autoBackup, 15000);
    keep();
  });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  if (wipe) return;
  mem.stop();
  kovax.cool();
  keepNow();
  log.info('closed');
});

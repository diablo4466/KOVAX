'use strict';
// What is in this PC, read from Windows once and kept. Nothing of it leaves the PC.
const os = require('node:os'),
  path = require('node:path'),
  { execFile, spawn } = require('node:child_process');
const SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$v=@(Get-CimInstance Win32_VideoController|ForEach-Object{@{name=$_.Name;driver=$_.DriverVersion;w=$_.CurrentHorizontalResolution;h=$_.CurrentVerticalResolution;hz=$_.CurrentRefreshRate}})
$m=@(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*'|ForEach-Object{$b=$_.'HardwareInformation.qwMemorySize';if($b -and $_.DriverDesc){@{name=$_.DriverDesc;bytes=[double]$b}}})
$c=Get-CimInstance Win32_Processor|Select-Object -First 1
$o=Get-CimInstance Win32_OperatingSystem
$s=(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers').HwSchMode
$p=@((Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management').PagingFiles)
@{pages=$p;video=$v;memory=$m;cpu=$c.Name;cores=$c.NumberOfCores;threads=$c.NumberOfLogicalProcessors;windows=$o.Caption+' '+$o.BuildNumber;hags=$s}|ConvertTo-Json -Depth 4 -Compress`;
const tidy = s =>
  String(s || '')
    .replace(/\((R|TM|C)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
// NVIDIA and AMD are different machines, so each card is judged by its own family
function judge(name, gb) {
  const n = tidy(name);
  let m,
    r = { name: n, vendor: 'unknown', family: '', gb, built_in: false, works: 'unknown', note: '', gen: 0 };
  if ((m = /RTX\s*(PRO\s*)?A?(\d)(\d{3})?/i.exec(n)) && /nvidia|geforce|quadro|rtx/i.test(n)) {
    const k = /RTX\s*(\d)0\d0/i.exec(n);
    r = { ...r, vendor: 'nvidia', gen: k ? Number(k[1]) * 10 : 0, family: k ? `RTX ${k[1]}0` : 'RTX', works: 'yes' };
  } else if (/GTX|GeForce|Quadro|NVIDIA/i.test(n))
    r = {
      ...r,
      vendor: 'nvidia',
      family: 'GTX',
      works: 'no',
      note: 'The engine needs an RTX card. On a GTX the game may miss objects or not start, and no setting can change that',
    };
  else if (/Radeon|AMD/i.test(n)) {
    r.vendor = 'amd';
    if ((m = /RX\s*(\d)(\d{2,3})\b/i.exec(n))) {
      const g = m[2].length === 3 ? Number(m[1]) * 1000 : Number(m[1]) * 100;
      r.gen = g;
      r.family = `RX ${g}`;
      if (g >= 6000) {
        r.works = 'test';
        r.arch = `RDNA ${g >= 9000 ? 4 : g >= 7000 ? 3 : 2}`;
        r.note = 'Radeon support in the engine is still experimental. Start with in-between frames off';
      } else {
        r.works = 'no';
        r.note = 'The engine needs an RX 6000 or newer';
      }
    } else {
      r.built_in = true;
      r.family = 'built-in Radeon';
      const k = /(6[68]0M|7[4678]0M|8[4689]0M|8060S|8050S)/i.exec(n);
      r.works = k ? 'test' : 'no';
      r.note = k
        ? 'A graphics chip inside the processor. It may start, but expect low settings and low fps'
        : 'This graphics chip is below what the engine needs';
    }
  } else if (/Intel|Arc/i.test(n)) {
    r = {
      ...r,
      vendor: 'intel',
      built_in: !/Arc/i.test(n) || /Arc Graphics/i.test(n),
      family: 'Intel',
      works: 'no',
      note: 'Intel graphics are not something the engine is tested with',
    };
  }
  if (r.works === 'yes' && gb && gb < 7.5)
    r.note = 'Less than 8 GB of video memory. KOVAX keeps textures one step lower so it does not run full';
  return r;
}
// what the makers of the engine found behind most crashes: too little page file, too little memory, an old driver. Only read, never changed
function warn(raw, gpu, ram) {
  const l = [];
  if ('pages' in raw) {
    const p = [].concat(raw.pages || []).filter(Boolean),
      most = Math.max(0, ...p.map(x => (/\s0\s+0\s*$|^\?:|\.sys\s*$/i.test(x) ? 1e9 : Number(/(\d+)\s*$/.exec(x)?.[1] || 0))));
    if (!p.length)
      l.push(
        'Windows has no page file. The game needs one or it can crash: Windows, View advanced system settings, Performance, Advanced, Virtual memory, let Windows manage it',
      );
    else if (most < 16384)
      l.push(
        'The page file of Windows is small. If the game crashes, let Windows manage its size (Virtual memory in the advanced system settings)',
      );
  }
  if (ram && ram < 15) l.push('Less than 16 GB of memory. Close other programs before you play');
  const v = gpu.vendor === 'nvidia' && gpu.works === 'yes' ? parseFloat(gpu.driver) : 0;
  if (v && v < 572.16) l.push(`The NVIDIA driver ${gpu.driver} is old. Update it before you play`);
  return l;
}
const driver = (v, vendor) => {
  const d = String(v || '');
  if (vendor === 'nvidia') {
    const k = d.replace(/\D/g, '').slice(-5);
    if (k.length === 5) return `${Number(k.slice(0, 3))}.${k.slice(3)}`;
  }
  return d;
};
function shape(raw) {
  const l = [].concat(raw.video || []),
    mem = [].concat(raw.memory || []),
    cards = l
      .filter(v => v?.name && !/Basic Display|Remote|Virtual|Parsec|Meta|DisplayLink/i.test(v.name))
      .map(v => {
        const b = mem.find(x => x.name === v.name)?.bytes || 0,
          c = judge(v.name, Math.round((b / 1073741824) * 10) / 10);
        c.driver = driver(v.driver, c.vendor);
        return { ...c, w: v.w || 0, h: v.h || 0, hz: v.hz || 0 };
      });
  const worth = c => ({ yes: 100, test: 60, no: 20, unknown: 0 })[c.works] + (c.built_in ? 0 : 10) + c.gb,
    gpu = cards.slice().sort((a, b) => worth(b) - worth(a))[0] || judge('Unknown card', 0),
    screen = cards.find(c => c.w) || {};
  return {
    gpu,
    others: cards.filter(c => c !== gpu).map(c => c.name),
    cpu: tidy(raw.cpu) || tidy(os.cpus()[0]?.model),
    cores: raw.cores || 0,
    threads: raw.threads || os.cpus().length,
    ram: Math.round(os.totalmem() / 1073741824),
    windows: tidy(raw.windows).replace('Microsoft ', '') || os.version(),
    screen: { w: screen.w || 0, h: screen.h || 0, hz: screen.hz || 0 },
    hags: raw.hags === 2,
    warn: warn(raw, gpu, Math.round(os.totalmem() / 1073741824)),
    at: Date.now(),
  };
}
function scan() {
  return new Promise(done => {
    if (process.platform !== 'win32') return done(shape(process.env.KX_HW ? JSON.parse(process.env.KX_HW) : {}));
    execFile(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      { windowsHide: true, timeout: 25000, maxBuffer: 1e6 },
      (e, out) => {
        let r = {};
        try {
          r = JSON.parse(out);
        } catch {
          /* shown as unknown */
        }
        done(shape(r));
      },
    );
  });
}
// Load, heat and video memory while the game runs. NVIDIA's own small tool gives them; for Radeon Windows has no simple source, so those stay empty
let last = null;
function busy() {
  const t = os.cpus().reduce(
    (a, c) => {
      const s = Object.values(c.times).reduce((x, y) => x + y, 0);
      return [a[0] + s - c.times.idle, a[1] + s];
    },
    [0, 0],
  );
  // two questions at nearly the same moment: there is nothing new to measure, so the last answer stands
  if (last && t[1] - last.at[1] < 200) return last.load;
  const load = last ? Math.round(((t[0] - last.at[0]) / (t[1] - last.at[1])) * 100) : null;
  last = { at: t, load };
  return load;
}
function sample(vendor, card) {
  if (card?.last)
    return Promise.resolve({
      at: Date.now(),
      cpu: busy(),
      ram: Math.round((1 - os.freemem() / os.totalmem()) * 100),
      ...(card.busy >= 0 ? { gpu: card.busy } : {}),
      vram: card.last.used,
      vramAll: card.last.total,
      vramGame: card.last.game,
    });
  return sample0(vendor);
}
function sample0(vendor) {
  const base = { at: Date.now(), cpu: busy(), ram: Math.round((1 - os.freemem() / os.totalmem()) * 100) };
  return new Promise(done => {
    const f =
      process.env.KX_SMI ||
      (process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe') : '');
    if (vendor !== 'nvidia' || !f) return done(base);
    execFile(
      f,
      ['--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 4000 },
      (e, out) => {
        const n = String(out || '')
          .split('\n')[0]
          .split(',')
          .map(Number);
        done(
          !e && n.length >= 4 && n.slice(0, 4).every(Number.isFinite)
            ? { ...base, gpu: n[0], heat: n[1], vram: n[2], vramAll: n[3] }
            : base,
        );
      },
    );
  });
}
// The same numbers every five seconds for as long as the game runs, from one small program that stays, instead of starting a new one each time
function watch(vendor, tell, meter = () => null) {
  let child = null,
    off = false,
    card = {},
    failed = false;
  busy();
  const begin = () => {
    const f =
      process.env.KX_SMI ||
      (process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe') : '');
    if (!f || failed || child || vendor() !== 'nvidia') return;
    child = spawn(
      f,
      ['--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits', '-l', '5'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let rest = '';
    child.stdout.on('data', d => {
      rest += d;
      const l = rest.split('\n');
      rest = l.pop();
      const n = (l.pop() || '').split(',').map(Number);
      if (n.length >= 4 && n.slice(0, 4).every(Number.isFinite))
        card = { gpu: n[0], heat: n[1], vram: n[2], vramAll: n[3], got: Date.now() };
    });
    child.on('error', () => {
      failed = true;
      child = null;
    });
    child.on('exit', () => {
      child = null;
    });
  };
  const t = setInterval(() => {
    if (off) return;
    begin();
    const { got, ...c } = card;
    tell({
      at: Date.now(),
      cpu: busy(),
      ram: Math.round((1 - os.freemem() / os.totalmem()) * 100),
      ...(got && Date.now() - got < 14000 ? c : {}),
      ...(x =>
        x?.last
          ? {
              vram: x.last.used,
              vramAll: x.last.total,
              vramGame: x.last.game,
              ...(c.gpu == null && x.busy >= 0 ? { gpu: x.busy } : {}),
            }
          : {})(meter()),
    });
  }, 5000);
  begin();
  return () => {
    off = true;
    clearInterval(t);
    try {
      child?.kill();
    } catch {
      /* gone */
    }
  };
}
module.exports = { scan, shape, judge, sample, watch };

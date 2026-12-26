// Makes the Windows release:  node tools/build.mjs
//   dist/KOVAX/                     the finished program
//   dist/KOVAX-Setup-<version>.exe  the setup
//   dist/KOVAX-<version>-source.zip the matching source code
//   dist/SHA256SUMS.txt
// Runs on Linux or Windows. Needs Node 22, makensis (NSIS 3), git, and the two programs that native/build.sh makes.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';
const ROOT = path.resolve(import.meta.dirname, '..'),
  at = (...p) => path.join(ROOT, ...p),
  Zip = createRequire(import.meta.url)('adm-zip');
const pkg = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')),
  V = pkg.version,
  E = pkg.devDependencies.electron,
  DIST = at('dist'),
  APP = path.join(DIST, 'KOVAX'),
  CACHE = process.env.KOVAX_CACHE || at('.cache');
const sha = b => createHash('sha256').update(b).digest('hex'),
  walk = (d, base = d) =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
      const f = path.join(d, e.name);
      return e.isDirectory() ? walk(f, base) : [path.relative(base, f).split(path.sep).join('/')];
    });
const get = async (url, name) => {
  const f = path.join(CACHE, name);
  if (!fs.existsSync(f)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const r = await fetch(url);
    if (!r.ok) throw Error(`${url}: ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  return fs.readFileSync(f);
};

// 1: Electron, checked against the list its makers publish
const base = `https://github.com/electron/electron/releases/download/v${E}/`,
  file = `electron-v${E}-win32-x64.zip`;
const sums = (await get(`${base}SHASUMS256.txt`, 'SHASUMS256.txt')).toString(),
  raw = await get(base + file, file);
if (!sums.includes(`${sha(raw)} *${file}`)) throw Error('Electron does not match its checksum');
fs.rmSync(APP, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
for (const e of new Zip(raw).getEntries()) {
  if (e.isDirectory || e.entryName === 'resources/default_app.asar') continue;
  if (e.entryName.startsWith('locales/') && !/\/en-(GB|US)\.pak$/.test(e.entryName)) continue;
  const to = path.join(APP, ...e.entryName.split('/'));
  if (!to.startsWith(APP + path.sep)) throw Error('a name in the archive points outside');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, e.getData());
}
fs.mkdirSync(path.join(APP, 'legal', 'electron'), { recursive: true });
fs.renameSync(path.join(APP, 'LICENSE'), path.join(APP, 'legal', 'electron', 'LICENSE.txt'));
fs.renameSync(path.join(APP, 'LICENSES.chromium.html'), path.join(APP, 'legal', 'electron', 'LICENSES.chromium.html'));
fs.rmSync(path.join(APP, 'version'), { force: true });

// 2: its name, icon and version
const exe = NtExecutable.from(fs.readFileSync(path.join(APP, 'electron.exe')), { ignoreCert: true }),
  res = NtExecutableResource.from(exe),
  ico = Data.IconFile.from(fs.readFileSync(at('assets', 'kovax.ico')));
for (const g of Resource.IconGroupEntry.fromEntries(res.entries))
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    g.id,
    g.lang,
    ico.icons.map(i => i.data),
  );
const info = Resource.VersionInfo.fromEntries(res.entries)[0],
  n = V.split('.').map(Number);
for (const l of info.getAllLanguagesForStringValues())
  info.setStringValues(l, {
    ProductName: 'KOVAX',
    FileDescription: 'KOVAX',
    InternalName: 'KOVAX',
    OriginalFilename: 'KOVAX.exe',
    CompanyName: 'SunsetX',
    LegalCopyright: 'SunsetX',
    ProductVersion: V,
    FileVersion: V,
  });
info.setFileVersion(n[0], n[1], n[2], 0);
info.setProductVersion(n[0], n[1], n[2], 0);
info.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(path.join(APP, 'KOVAX.exe'), Buffer.from(exe.generate()));
fs.rmSync(path.join(APP, 'electron.exe'));

// 3: KOVAX
const app = path.join(APP, 'resources', 'app'),
  put = (from, to = from) => fs.cpSync(at(...from.split('/')), path.join(app, ...to.split('/')), { recursive: true });
fs.mkdirSync(app, { recursive: true });
for (const f of ['bin/meter.exe', 'assets/panel/kovax-panel.dll'])
  if (!fs.existsSync(at(f))) throw Error(`${f} is missing: run native/build.sh`);
for (const d of ['src', 'assets', 'bin', 'legal']) put(d);

for (const d of ['adm-zip', 'resedit', 'pe-library']) put(`node_modules/${d}`);
const { name, productName, version, build, description, main, author, license, repository } = pkg;
fs.writeFileSync(
  path.join(app, 'package.json'),
  JSON.stringify({ name, productName, version, build, description, main, author, license, repository }, null, 2),
);

// 4: the lists for the setup, then the setup
const all = walk(APP).sort(),
  win = f => f.replaceAll('/', '\\'),
  dirs = [
    ...new Set(
      all.flatMap(f =>
        f
          .split('/')
          .slice(0, -1)
          .map((_, i, a) => a.slice(0, i + 1).join('/')),
      ),
    ),
  ].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
let nsh = '!macro PutFiles\n',
  now = null;
for (const f of all) {
  const d = path.posix.dirname(f);
  if (d !== now) nsh += `  SetOutPath "$INSTDIR${d === '.' ? '' : `\\${win(d)}`}"\n`;
  now = d;
  nsh += `  File "${path.join(APP, ...f.split('/'))}"\n`;
}
nsh += '!macroend\n!macro TakeFiles\n';
for (const f of all) nsh += `  Delete "$INSTDIR\\${win(f)}"\n`;
for (const d of dirs) nsh += `  RMDir "$INSTDIR\\${win(d)}"\n`;
fs.writeFileSync(at('installer', 'files.nsh'), `${nsh}!macroend\n`);
const setup = path.join(DIST, `KOVAX-Setup-${V}.exe`),
  kb = Math.round(all.reduce((t, f) => t + fs.statSync(path.join(APP, ...f.split('/'))).size, 0) / 1024);
execFileSync('makensis', ['-V2', `-DVERSION=${V}`, `-DOUT=${setup}`, `-DSIZE=${kb}`, 'kovax.nsi'], {
  cwd: at('installer'),
  stdio: 'inherit',
});

// 5: the matching source, as it is in git, and the checksums
const src = path.join(DIST, `KOVAX-${V}-source.zip`);
execFileSync('git', ['archive', '--format=zip', `--prefix=KOVAX-${V}/`, '-o', src, 'HEAD'], { cwd: ROOT });
fs.writeFileSync(
  path.join(DIST, 'SHA256SUMS.txt'),
  [setup, src].map(f => `${sha(fs.readFileSync(f))}  ${path.basename(f)}\n`).join(''),
);
console.log(
  `${all.length} files, ${Math.round(kb / 1024)} MB installed\n${fs.readFileSync(path.join(DIST, 'SHA256SUMS.txt'), 'utf8')}`,
);

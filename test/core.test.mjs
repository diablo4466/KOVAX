// npm test. Runs on Windows and Linux, needs no game and no graphics card, and touches nothing outside a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url),
  Zip = require('adm-zip'),
  tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), `kovax-${n}-`)),
  put = (f, t = 'x') => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, t);
    return f;
  };

// a stand-in for the engine's release, served from this PC
const zip = new Zip();
zip.addFile('tequila.exe', Buffer.from('stand-in engine'));
zip.addFile('LICENSE', Buffer.from('GPL'));
zip.addFile('ATTRIBUTION.md', Buffer.from('everybody who worked on it'));
zip.addFile('scripts/get-runtimes.ps1', Buffer.from('#'));
zip.addFile('shader-replace/a.dxil', Buffer.from('a'));
const raw = zip.toBuffer(),
  parts = tmp('parts');
for (const f of ['D3D12/D3D12Core.dll', 'dlss/nvngx_dlss.dll', 'streamline/sl.interposer.dll', 'mfg/MFGUnlocker.dll', 'SDL3.dll'])
  put(path.join(parts, f), f);
let body = raw;
const server = http.createServer((_q, s) => s.end(body)).listen(0, '127.0.0.1');
server.unref();
await new Promise(r => server.on('listening', r));
process.env.KX_ENGINE = JSON.stringify({
  url: `http://127.0.0.1:${server.address().port}/engine.zip`,
  sha: createHash('sha256').update(raw).digest('hex'),
  size: raw.length,
  version: '9.9.9',
  parts,
});
const kv = require('../src/core/kovax.js'),
  engine = require('../src/core/engine.js'),
  game = require('../src/core/game.js'),
  saves = require('../src/core/saves.js'),
  store = require('../src/core/store.js'),
  updates = require('../src/core/updates.js'),
  hardware = require('../src/core/hardware.js'),
  clean = require('../src/core/clean.js'),
  { Vram, START } = require('../src/core/vram.js');
const pc = (name, gb, hz = 144) =>
  hardware.shape({
    video: [{ name, driver: '32.0.15.9186', w: 1920, h: 1080, hz }],
    memory: [{ name, bytes: gb * 2 ** 30 }],
    cpu: 'AMD Ryzen 5 5600X',
    cores: 6,
    threads: 12,
  });
const RTX = pc('NVIDIA GeForce RTX 4070', 12),
  RX = pc('AMD Radeon RX 7900 XTX', 24);
async function made(vendor = 'nvidia') {
  const base = tmp('home'),
    k = new kv.Kovax(path.join(base, 'home'), path.join(base, 'Documents'));
  fs.mkdirSync(k.dir);
  await k.install(await engine.stage(path.join(base, 'stage'), () => {}, vendor));
  k.tune('original', vendor === 'amd' ? RX : RTX, {}, true);
  return { k, base };
}
const story = (at, text) => {
  const b = Buffer.alloc(200);
  b.writeUInt32LE(1.8e9, 16);
  b.write(text, 36, 'utf16le');
  put(path.join(at, 'saves', 'SARC0000~abc', 'v1', '0'), `data of ${text}`);
  put(path.join(at, 'saves', 'SARC0000~abc', 'v1', '1'), b);
};

test('cards are told apart, and only supported ones are accepted', () => {
  assert.equal(RTX.gpu.works, 'yes');
  assert.equal(RTX.gpu.driver, '591.86');
  assert.equal(RX.gpu.works, 'test');
  assert.equal(pc('NVIDIA GeForce GTX 1080', 8).gpu.works, 'no');
  assert.equal(pc('AMD Radeon RX 580', 8).gpu.works, 'no');
});
test('the engine is fetched, checked, installed and verified', async () => {
  const { k } = await made();
  assert.equal(k.ready, true);
  assert.equal(k.version.engine, '9.9.9');
  assert.deepEqual((await k.verify()).bad, []);
  assert.match(fs.readFileSync(path.join(k.dir, 'licenses', 'NOTICE.txt'), 'utf8'), /GNU General Public License/);
  assert.ok(
    fs.existsSync(path.join(k.engine, 'licenses', 'LICENSE.txt')) && fs.existsSync(path.join(k.engine, 'licenses', 'CREDITS.md')),
  );
});
test('a changed download is refused and nothing is installed', async () => {
  body = Buffer.concat([raw.subarray(0, -1), Buffer.from('!')]);
  await assert.rejects(
    engine.stage(path.join(tmp('bad'), 's'), () => {}),
    /damaged/,
  );
  body = raw;
});
test('a damaged file is found', async () => {
  const { k } = await made();
  fs.appendFileSync(path.join(k.engine, 'SDL3.dll'), 'x');
  assert.deepEqual((await k.verify()).bad, ['SDL3.dll']);
});
test('every profile writes settings for NVIDIA and AMD', async () => {
  for (const [v, h] of [
    ['nvidia', RTX],
    ['amd', RX],
  ]) {
    const { k } = await made(v);
    for (const p of Object.keys(kv.PROFILES)) {
      k.tune(p, h, {}, true);
      assert.ok(fs.readFileSync(k.mine, 'utf8').includes('[picture]'), p);
    }
    k.tune('performance', h, {}, true);
    if (v === 'nvidia') assert.equal(k.now().upscaler, 'dlss');
  }
});
test('in-between frames follow what the card and the screen can do', async () => {
  const { k } = await made();
  k.tune('balanced', RTX, { rate: '2x' }, true);
  assert.equal(k.now().frame_generation, '2x');
  k.tune('balanced', pc('NVIDIA GeForce RTX 4070', 12, 60), { rate: 'auto' }, true);
  assert.equal(k.now().frame_generation, 'off');
});
test('a change can be previewed and undone', async () => {
  const { k } = await made(),
    before = fs.readFileSync(k.mine, 'utf8');
  assert.ok(k.preview(() => k.tune('performance', RTX, {})).length > 0);
  assert.equal(fs.readFileSync(k.mine, 'utf8'), before);
  k.mark_({ profile: 'original' });
  k.tune('performance', RTX, {});
  assert.deepEqual(k.back(), { profile: 'original' });
  assert.equal(fs.readFileSync(k.mine, 'utf8'), before);
});
test('what you change inside the game is kept, also when the PC goes off', async () => {
  const { k } = await made(),
    d = k.own({ data: '' });
  k.begin(d);
  const f = k.inUse.file;
  fs.writeFileSync(f, kv.put(fs.readFileSync(f, 'utf8'), { motion_blur: 'off' }));
  const again = new kv.Kovax(k.dir);
  assert.equal(again.end(), true);
  assert.equal(kv.read(fs.readFileSync(again.mine, 'utf8'), 'motion_blur'), 'off');
  assert.equal(again.inUse, null);
});
test('the game is started from its own folder with its own data', async () => {
  const { k, base } = await made(),
    exe = put(path.join(base, 'game', 'game_scarlett_master.exe'), Buffer.concat([Buffer.from('MZ'), Buffer.alloc(1.2e6)])),
    d = game.detect({ home: k.dir, game: exe, console: 'x', extra: '--one "two three"' }),
    w = k.way(k.own(d));
  assert.equal(game.check(d).ready, true);
  assert.deepEqual(game.command(d).args, ['run', exe, '--execute', '--console', 'series-x', '--one', 'two three']);
  assert.equal(w.file, k.exe);
  assert.ok(
    Object.entries(w.env)
      .filter(([, v]) => path.isAbsolute(v))
      .every(([, v]) => v.startsWith(k.dir)),
  );
});
test('saves: back up, restore, refuse a damaged backup', () => {
  const base = tmp('saves'),
    at = path.join(base, 'data', '7952987A'),
    b = new saves.Backups(path.join(base, 'backups'));
  story(at, 'First');
  const root = path.join(at, 'saves'),
    i = b.make(root, 'manual', 'mine');
  story(at, 'Second');
  b.restore(i.id, root);
  assert.equal(fs.readFileSync(path.join(root, 'SARC0000~abc', 'v1', '0'), 'utf8'), 'data of First');
  assert.equal(b.all().length, 2);
  const f = path.join(b.dir, i.file),
    z = new Zip(f);
  z.updateFile('saves/SARC0000~abc/v1/0', Buffer.from('other'));
  z.writeZip(f);
  assert.throws(() => b.restore(i.id, root), /damaged/);
});
test('saves from another folder come in, and the folder is not changed', async () => {
  const { k, base } = await made(),
    from = path.join(base, 'old', '7952987A');
  story(from, 'Mine');
  put(path.join(from, 'settings.ini'), '[picture]\nframe_generation = 3x\nframe_generator = dlss\n');
  assert.equal(k.bring(from), 2);
  assert.equal(saves.list(path.join(k.dir, 'data')).length, 1);
  assert.ok(fs.existsSync(path.join(from, 'saves', 'SARC0000~abc', 'v1', '0')));
  assert.deepEqual(k.exact('original', {}), { rate: '3x', by: 'dlss' });
});
test('removing everything keeps the saves and backups in Documents', async () => {
  const { k, base } = await made(),
    data = path.join(base, 'roaming'),
    docs = path.join(base, 'Documents'),
    other = put(path.join(base, 'not ours.txt'));
  story(path.join(k.dir, 'data', '7952987A'), 'Mine');
  new saves.Backups(path.join(data, 'save-backups')).make(path.join(k.dir, 'data', '7952987A', 'saves'), 'manual');
  assert.equal(clean.run({ data, kovax: k, docs, open: true }).code, 4);
  assert.ok(fs.existsSync(k.dir));
  assert.equal(clean.run({ data, kovax: k, docs, open: false }).code, 0);
  assert.ok(!fs.existsSync(k.dir) && fs.existsSync(other));
  const l = fs.readdirSync(docs, { recursive: true }).join('\n');
  assert.match(l, /GTA VI saves from KOVAX.*SARC0000~abc/);
  assert.match(l, /KOVAX save backups.*\.zip/);
});
test('settings survive a restart, and a broken file does not stop KOVAX', () => {
  const f = path.join(tmp('set'), 'settings.json'),
    start = { a: { x: 1, y: 2 } };
  store.save(f, { a: { x: 5 } });
  assert.deepEqual(store.load(f, start), { a: { x: 5, y: 2 } });
  fs.writeFileSync(f, '{');
  assert.deepEqual(store.load(f, start), start);
  assert.ok(fs.existsSync(`${f}.broken`));
});
test('video memory: warns once when it stays full', () => {
  let n = 0;
  const v = new Vram({ set: () => ({ ...START }), lean() {}, change() {}, warn: () => n++ });
  for (let i = 0; i < 6; i++) v.feed({ used: 7900, total: 8192, game: 6000 });
  assert.equal(v.level, 'full');
  assert.equal(n, 1);
});
test('updates: asks only when there is a release page', async () => {
  const no = () => assert.fail('nothing may be asked');
  assert.equal((await updates.check({ version: '0.1.0' }, no)).state, 'none');
  const say = tag => async () => ({
      ok: true,
      status: 200,
      json: async () => ({ tag_name: tag, body: 'news', html_url: 'https://evil.example' }),
    }),
    p = { version: '0.1.0', repository: 'https://github.com/name/KOVAX' };
  assert.equal((await updates.check(p, say('v0.1.0'))).state, 'latest');
  const u = await updates.check(p, say('v0.2.0'));
  assert.equal(u.state, 'new');
  assert.equal(u.page, 'https://github.com/name/KOVAX/releases/tag/v0.2.0');
  // GitHub is asked too often from this connection: the page still says which one is the newest
  const busy = async url =>
    url.includes('api.github')
      ? { ok: false, status: 403 }
      : { ok: true, status: 200, url: 'https://github.com/name/KOVAX/releases/tag/v0.2.0' };
  const w = await updates.check(p, busy);
  assert.equal(w.state, 'new');
  assert.equal(w.setup.url, 'https://github.com/name/KOVAX/releases/download/v0.2.0/KOVAX-Setup-0.2.0.exe');
});

test('downloads: a line that keeps dropping is picked up where it broke off', async () => {
  const net = require('../src/core/net.js'),
    file = Buffer.from(Array.from({ length: 300000 }, (_, i) => (i * 7) % 251)),
    seen = [];
  for (const ranges of [true, false]) {
    let n = 0;
    const srv = http
      .createServer((q, s) => {
        n++;
        seen.push(q.headers.range);
        if (n === 2) return s.writeHead(503).end();
        const from = ranges ? Number(/=(\d+)/.exec(q.headers.range || '')?.[1] || 0) : 0;
        s.writeHead(from ? 206 : 200, {
          'content-length': file.length - from,
          ...(from ? { 'content-range': `bytes ${from}-${file.length - 1}/${file.length}` } : {}),
        });
        if (n > 4) return s.end(file.subarray(from));
        s.write(file.subarray(from, from + 60000 * n), () => setTimeout(() => s.destroy(), 30));
      })
      .listen(0, '127.0.0.1');
    await new Promise(r => srv.on('listening', r));
    const l = [];
    for await (const { b } of net.pieces(`http://127.0.0.1:${srv.address().port}/`, { wait: 5 })) l.push(b);
    assert.ok(Buffer.concat(l).equals(file));
    srv.close();
  }
  assert.ok(seen.some(Boolean));
  let k = 0;
  net.use(
    () => (k++, Promise.reject(Error('no proxy'))),
    async () => new Response('there'),
  );
  assert.equal(await (await net.ask('http://x/')).text(), 'there');
  net.use((u, o) => fetch(u, o));
});

test('updates: the setup is only kept when every checksum fits', async () => {
  const p = { version: '0.1.0', repository: 'name/KOVAX' },
    file = Buffer.from('MZ the new setup'),
    sha = createHash('sha256').update(file).digest('hex'),
    n = 'KOVAX-Setup-0.2.0.exe',
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kxu-')), 'update'),
    asked = [];
  const world =
    (o = {}) =>
    async url => {
      asked.push(url);
      if (url.includes('api.github.com'))
        return Response.json({
          tag_name: 'v0.2.0',
          body: '',
          assets: [
            ...(o.bare
              ? []
              : [
                  {
                    name: n,
                    size: file.length,
                    digest: o.digest ?? `sha256:${sha}`,
                    browser_download_url: 'https://evil.example',
                  },
                ]),
            ...(o.sums === undefined ? [] : [{ name: 'SHA256SUMS.txt', size: 1 }]),
          ],
        });
      if (url.endsWith('.txt')) return new Response(o.sums);
      return new Response(o.body ?? file);
    };
  const run = async o => updates.fetchSetup(await updates.check(p, world(o)), dir, () => {}, world(o), { wait: 1 });
  const r = await run({ sums: `${sha}  ${n}\n` });
  assert.deepEqual(fs.readFileSync(r.file), file);
  assert.ok(
    asked.every(u => u.startsWith('https://api.github.com/repos/name/KOVAX/') || u.startsWith('https://github.com/name/KOVAX/')),
  );
  asked.length = 0;
  await run({});
  assert.equal(asked.length, 1, 'a finished download is not fetched again');
  fs.rmSync(dir, { recursive: true });
  await assert.rejects(run({ body: 'MZ the bad setup' }), /damaged/);
  await assert.rejects(run({ body: Buffer.alloc(9999) }), /larger/);
  await assert.rejects(run({ digest: '' }), /checksums/);
  await assert.rejects(run({ sums: `${'0'.repeat(64)}  ${n}\n` }), /do not fit/);
  await assert.rejects(run({ sums: 'nothing' }), /does not name/);
  await assert.rejects(run({ bare: true }), /no setup/);
  assert.ok(!fs.existsSync(dir) || !fs.readdirSync(dir).length);
});

test('every graphics setting can be set, wins over the profile, and goes back', async () => {
  const { k } = await made(),
    all = require('../src/core/graphics.json').flatMap(g => g.items),
    own = Object.fromEntries(all.filter(x => x.key !== 'resolution').map(x => [x.key, x.choices.at(-1)]));
  assert.equal(new Set(all.map(x => x.key)).size, all.length);
  k.tune('performance', RTX, { own }, true);
  assert.deepEqual(k.values(Object.keys(own)), own);
  k.tune('quality', RTX, { own });
  assert.deepEqual(k.values(Object.keys(own)), own);
  k.unset(Object.keys(own));
  k.tune('original', RTX, {});
  assert.ok(Object.values(k.values(Object.keys(own))).every(v => v === 'default' || v === 'dlss' || v === 'quality'));
});
test('the game is found by itself, and things that only look like it are not', async () => {
  const { find } = require('../src/core/find.js'),
    r = tmp('disk'),
    mz = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(1.2e6)]),
    right = put(path.join(r, 'stuff', 'My GTA 6', 'game', 'game_scarlett_master.exe'), mz);
  put(path.join(r, 'a', 'game_scarlett_master.exe'), 'empty');
  put(path.join(r, 'b', 'game_scarlett_master.txt'), mz);
  put(path.join(r, 'Windows', 'game_scarlett.exe'), mz);
  for (let i = 0; i < 300; i++) fs.mkdirSync(path.join(r, `folder ${i}`, 'x', 'y'), { recursive: true });
  assert.deepEqual(await find({ roots: [r] }), [right]);
  assert.deepEqual(await find({ roots: [path.join(r, 'a')] }), []);
});

test('old saves are found wherever they are, and folders without a story are left out', async () => {
  const { findSaves } = require('../src/core/find.js'),
    r = tmp('old');
  story(path.join(r, 'AppData', 'Some Runner', 'data', '7952987A'), 'Mine');
  fs.mkdirSync(path.join(r, 'Other game', 'saves', 'slot1'), { recursive: true });
  assert.deepEqual(await findSaves({ roots: [r] }), [path.join(r, 'AppData', 'Some Runner', 'data', '7952987A')]);
  assert.deepEqual(await findSaves({ roots: [r], skip: [path.join(r, 'AppData')] }), []);
});
test('the power plan is put back, also after a crash', async () => {
  const { Power, HIGH } = require('../src/core/power.js'),
    f = path.join(tmp('power'), 'plan.txt'),
    mine = '381b4222-f694-41f0-9685-ff5bb260df2e';
  let now = mine;
  const run = async (a, b) => (a === '/setactive' ? ((now = b), ' ') : `Power Scheme GUID: ${now}  (Balanced)`);
  assert.equal(await new Power(f, run).on(), true);
  assert.equal(now, HIGH);
  assert.equal(await new Power(f, run).off(), true);
  assert.equal(now, mine);
  assert.equal(await new Power(f, run).off(), false);
});
test('skipping the intro reaches the game, and your own options stay in front', () => {
  const base = tmp('skip');
  put(path.join(base, 'version.json'), '{}');
  put(path.join(base, 'engine', 'KOVAX-Engine.exe'));
  const g = put(path.join(base, 'game_scarlett_master.exe')),
    a = game.command(game.detect({ home: base, game: g, skip: true, extra: '--one' })).args;
  assert.deepEqual(a.slice(-3), ['--one', '--', '-skipToIIS']);
  assert.ok(!game.command(game.detect({ home: base, game: g })).args.includes('-skipToIIS'));
});

test('preparing shaders is not taken for the game, the game is', () => {
  const l = '"System","4"\r\n"KOVAX.exe","11","Console","1","9 K"\r\n"KOVAX-Engine.exe","22","Console","1","9 K"\r\n';
  assert.equal(game.pidIn(l, game.ENGINE, new Set()), 22);
  assert.equal(game.pidIn(l, game.ENGINE, new Set([22])), null);
  assert.equal(game.pidIn(`${l}"KOVAX-Engine.exe","33"`, game.ENGINE, new Set([22])), 33);
});

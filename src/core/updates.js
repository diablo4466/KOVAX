'use strict';
// Looks on the project's own release page whether there is a newer KOVAX, and fetches its setup when you press Update. It sends nothing about
// this PC, and nothing is installed before the setup is exactly the file the release names. Without a "repository" in package.json nothing is asked.
const crypto = require('node:crypto'),
  fs = require('node:fs'),
  path = require('node:path'),
  net = require('./net');
const API = 'https://api.github.com',
  WEB = 'https://github.com',
  MOST = 600e6, // no setup is this large
  told = t => Object.assign(Error(t), { told: true }),
  setupName = v => `KOVAX-Setup-${v}.exe`,
  hex = s => /^(?:sha256:)?([0-9a-f]{64})$/i.exec(String(s || '').trim())?.[1].toLowerCase() || '';
const compare = (a, b) => {
  const x = String(a).split('.').map(Number),
    y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return Math.sign((x[i] || 0) - (y[i] || 0));
  return 0;
};
// "https://github.com/name/KOVAX" or "name/KOVAX" -> name/KOVAX
const repoOf = pkg => {
  const s = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || '';
  return /^(?:(?:git\+)?https:\/\/github\.com\/|github:)?([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(s)?.[1] || '';
};
async function check(pkg, get = net.ask, slow = {}) {
  const repo = repoOf(pkg);
  if (!repo) return { state: 'none', text: 'This copy has no release page yet' };
  try {
    const r = await net.again(
      () =>
        get(`${API}/repos/${repo}/releases/latest`, {
          headers: { accept: 'application/vnd.github+json', 'user-agent': `KOVAX/${pkg.version}` },
          signal: AbortSignal.timeout(20000),
        }),
      { tries: 3, ...slow },
    );
    if (r.status === 404) return { state: 'latest', text: 'No release is out yet' };
    let o;
    if (r.ok) o = await r.json();
    else {
      // GitHub answers only so many questions an hour for one connection. The page itself leads to the newest release as well
      const w = await get(`${WEB}/${repo}/releases/latest`, { signal: AbortSignal.timeout(15000), redirect: 'follow' }),
        find = s => /\/releases\/tag\/(v?\d+\.\d+\.\d+)(?![\w.-])/.exec(s || '')?.[1],
        tag = w.ok && (find(w.url) || find(await w.text()));
      if (!tag) return { state: 'failed', text: `The release page answered ${r.status}. Try again later` };
      o = { tag_name: tag, assets: [{ name: setupName(tag.replace(/^v/, '')) }, { name: 'SHA256SUMS.txt' }] };
    }
    const version = String(o.tag_name || '').replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+$/.test(version)) return { state: 'failed', text: 'The release page gave no version' };
    if (compare(version, pkg.version) <= 0) return { state: 'latest', version, text: 'You have the newest version' };
    // the addresses are put together here, not taken from the answer
    const tag = encodeURIComponent(o.tag_name),
      files = Array.isArray(o.assets) ? o.assets : [],
      has = n => files.find(a => a?.name === n && a.state !== 'starter'),
      s = has(setupName(version)),
      at = n => `${WEB}/${repo}/releases/download/${tag}/${n}`;
    return {
      state: 'new',
      version,
      notes: String(o.body || '').slice(0, 4000),
      page: `${WEB}/${repo}/releases/tag/${tag}`,
      setup: s && {
        name: s.name,
        url: at(s.name),
        size: Number(s.size) || 0,
        sha: hex(s.digest),
        sums: has('SHA256SUMS.txt') ? at('SHA256SUMS.txt') : '',
      },
      text: `KOVAX ${version} is out`,
    };
  } catch {
    return { state: 'failed', text: 'The release page could not be reached' };
  }
}
// the setup of that release, into dir. Every checksum the release gives has to fit, and there has to be one
async function fetchSetup(u, dir, tell = () => {}, get = net.ask, slow = {}) {
  const s = u?.setup;
  if (!s || s.name !== setupName(u.version)) throw told('This release has no setup yet. Try again later');
  const to = path.join(dir, s.name),
    part = `${to}.part`;
  let out;
  try {
    const want = new Set(s.sha ? [s.sha] : []);
    if (s.sums) {
      const list = await net.again(async () => {
        const r = await get(s.sums, { signal: AbortSignal.timeout(30000), redirect: 'follow' });
        if (!r.ok)
          throw r.status < 500 ? told(`The release page answered ${r.status}. Try again later`) : Error(String(r.status));
        return r.text();
      }, slow);
      const n = list
        .split('\n')
        .map(x => /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(x))
        .find(x => x?.[2] === s.name);
      if (!n) throw told('The checksum list of this release does not name the setup. Nothing was installed');
      want.add(n[1].toLowerCase());
    }
    if (want.size !== 1) throw told('The checksums of this release do not fit together. Nothing was installed');
    const sha = [...want][0];
    // fetched before, and waiting for the game to close
    if (fs.existsSync(to) && (await shaOf(to)) === sha) return { file: to, sha };
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const h = crypto.createHash('sha256');
    out = await fs.promises.open(part, 'w');
    for await (const { b, have, all } of net.pieces(s.url, { get, ...slow })) {
      if (have > (s.size || MOST)) throw told('The download is larger than the release says. Nothing was installed');
      h.update(b);
      await out.writeFile(b);
      if (s.size || all) tell(have / (s.size || all));
    }
    await out.close();
    out = null;
    if (h.digest('hex') !== sha) throw told('The download is damaged. Nothing was installed, try again');
    fs.renameSync(part, to);
    return { file: to, sha };
  } catch (e) {
    await out?.close().catch(() => {});
    fs.rmSync(part, { force: true });
    if (e.code === 'ENOSPC') throw told('The drive is full. Nothing was installed');
    if (['EPERM', 'EBUSY', 'EACCES'].includes(e.code))
      throw told('Another program is holding the download, maybe a virus scanner. Try again');
    throw e.told ? e : told('The connection broke off. Try again');
  }
}
async function shaOf(f) {
  const h = crypto.createHash('sha256');
  for await (const b of fs.createReadStream(f)) h.update(b);
  return h.digest('hex');
}
module.exports = { check, compare, repoOf, fetchSetup, shaOf };

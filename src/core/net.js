'use strict';
// Every download of KOVAX goes through here. A line that drops is picked up where it broke off, and there are two ways to the internet:
// the one of the window, which knows the proxy and certificates of Windows, and the plain one, for when that does not get through.
const told = t => Object.assign(Error(t), { told: true }),
  nap = ms => new Promise(r => setTimeout(r, ms));
let ways = [(u, o) => fetch(u, o)];
const use = (...l) => {
  ways = l;
};
async function ask(url, o = {}) {
  let last;
  for (const w of ways)
    try {
      return await w(url, o);
    } catch (e) {
      last = e;
      if (o.signal?.aborted) break;
    }
  throw last;
}
// one text or answer, asked again a few times when the line is bad
async function again(f, { tries = 4, wait = 1000 } = {}) {
  for (let i = 1; ; i++)
    try {
      return await f();
    } catch (e) {
      if (e.told || i >= tries) throw e;
      await nap(wait * i);
    }
}
// the bytes of a file, piece by piece. It gives up when nothing at all came through several times in a row
async function* pieces(url, { get = ask, tries = 8, wait = 1500, quiet = 30000 } = {}) {
  let have = 0,
    dry = 0,
    all = 0;
  for (;;) {
    const c = new AbortController(),
      from = have;
    let t;
    const alive = () => {
      clearTimeout(t);
      t = setTimeout(() => c.abort(), quiet);
    };
    try {
      alive();
      const r = await get(url, { signal: c.signal, redirect: 'follow', headers: have ? { range: `bytes=${have}-` } : {} });
      if (!r.ok && !(r.status >= 500 || r.status === 429 || r.status === 408))
        throw Object.assign(told(`The download page answered ${r.status}. Try again later`), { status: r.status });
      if (!r.ok) throw Error(String(r.status));
      // a server that cannot go on from the middle sends it all again: what is here already is passed over
      const goesOn = r.status === 206 && Number(/bytes (\d+)-/.exec(r.headers.get('content-range') || '')?.[1]) === have;
      if (r.status === 206 && !goesOn) throw Error('another piece than asked');
      let skip = goesOn ? 0 : have;
      const long = Number(r.headers?.get('content-length')) || 0;
      if (long && !r.headers.get('content-encoding')) all = long + (goesOn ? have : 0);
      for await (const x of r.body) {
        alive();
        let b = Buffer.from(x);
        if (skip) {
          const n = Math.min(skip, b.length);
          skip -= n;
          b = b.subarray(n);
        }
        if (!b.length) continue;
        have += b.length;
        clearTimeout(t); // writing it down is not the fault of the line
        yield { b, have, all };
        alive();
      }
      if (all && have < all) throw Error('it ended early');
      return;
    } catch (e) {
      if (e.told) throw e;
      dry = have > from ? 1 : dry + 1;
      if (dry >= tries) throw told('The connection keeps breaking off. Try again later');
      await nap(wait * Math.min(dry, 5));
    } finally {
      clearTimeout(t);
      c.abort();
    }
  }
}
module.exports = { ask, again, pieces, use };

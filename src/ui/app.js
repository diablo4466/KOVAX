'use strict';
const $ = s => document.querySelector(s),
  page = $('#page');

// ---- small tools
// a folder on this PC can hold the name of the person. Nobody who watches a stream or a video sees it
const shy = t => (typeof t === 'string' ? t.replace(/([\\/]Users[\\/])[^\\/"']+/gi, '$1you') : t);
// h('div.card', {props}, ...children). Text is always text, never markup
function h(tag, a, ...kids) {
  if (a === null || typeof a !== 'object' || a instanceof Node || Array.isArray(a)) {
    kids.unshift(a);
    a = {};
  }
  const [t, ...c] = tag.split('.'),
    e = document.createElement(t || 'div');
  if (c.length) e.className = c.join(' ');
  for (let [k, v] of Object.entries(a)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'title' || k === 'aria-label') v = shy(v);
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list' && !k.startsWith('aria')) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...some(kids).map(shy));
  return e;
}
const some = l => l.flat(9).filter(x => x !== null && x !== undefined && x !== false);
const put = (e, ...k) => e.replaceChildren(...some(k).map(shy));
const icon = (n, c = '') => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.setAttribute('class', `i ${c}`);
  u.setAttribute('href', `#i-${n}`);
  s.append(u);
  return s;
};
async function ask(what, d) {
  const r = await kx.do(what, d);
  if (r.error) throw Error(r.error);
  return r.ok;
}
function toast(t, bad) {
  const e = h(`div.toast${bad ? '.bad' : ''}`, t);
  $('#toasts').append(e);
  setTimeout(() => e.remove(), bad ? 8000 : 4500);
}
// every button goes through here: it cannot be pressed twice, and it says what went wrong
const run = f => async ev => {
  const b = ev?.currentTarget;
  if (b?.dataset?.busy) return;
  if (b?.dataset) b.dataset.busy = 1;
  document.body.classList.add('busy');
  try {
    await f(ev);
  } catch (e) {
    toast(e.message, true);
  } finally {
    if (b?.dataset) delete b.dataset.busy;
    document.body.classList.remove('busy');
  }
};
const btn = (t, f, c = '', i) => h(`button.btn${c}`, { onclick: run(f), type: 'button' }, i && icon(i), t);
const when = t =>
  t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never';
const size = n => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const card = (title, ...more) => h('section.card.gap', title && h('h2', title), more);
const facts = l =>
  h(
    'table',
    h(
      'tbody',
      l.filter(x => x[1]).map(([a, b]) => h('tr', h('td.soft', a), h('td', b))),
    ),
  );

function modal(title, body, buttons) {
  return new Promise(done => {
    const before = document.activeElement,
      m = $('#modal'),
      end = v => {
        m.hidden = true;
        m.replaceChildren();
        removeEventListener('keydown', key, true);
        before?.focus?.();
        done(v);
      },
      key = e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        end(null);
      };
    addEventListener('keydown', key, true);
    put(
      m,
      h(
        'div.box.gap',
        { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', title),
        body,
        h(
          'div.row.wrap',
          h('span.push'),
          buttons.map(([t, v, c]) =>
            h(
              `button.btn${c || ''}`,
              {
                type: 'button',
                onclick: run(async () => {
                  const r = typeof v === 'function' ? await v() : v;
                  if (r !== undefined) end(r);
                }),
              },
              t,
            ),
          ),
        ),
      ),
    );
    m.hidden = false;
    (m.querySelector('input,select') || m.querySelector('.btn:last-child')).focus();
  });
}
const sure = (t, why, yes, bad) =>
  modal(t, h('p', why), [
    ['Cancel', null],
    [yes, true, bad ? '.bad' : '.go'],
  ]);
function prompt(t, label, value = '', most = 60) {
  const i = h('input.in', {
    type: 'text',
    value,
    maxLength: most,
    onkeydown: e => e.key === 'Enter' && $('#modal .btn:last-child').click(),
  });
  return modal(t, h('label.field', h('span', label), i), [
    ['Cancel', null],
    ['Save', () => i.value.trim() || undefined, '.go'],
  ]);
}

// ---- moving around
const PAGES = [
  ['play', 'Play', 'play'],
  ['performance', 'Performance', 'speed'],
  ['graphics', 'Graphics', 'image'],
  ['monitor', 'Monitor', 'pulse'],
  ['memory', 'Memory', 'chip'],
  ['saves', 'Saves', 'disk'],
  ['settings', 'Settings', 'gear'],
];
let S,
  V,
  view = 'play',
  alive = 0,
  state = { step: 'idle', text: '' },
  tock = null;
const UP = ['checking', 'launching', 'running', 'stopping'];
function nav() {
  put(
    $('#nav'),
    PAGES.map(([id, t, i]) =>
      h('button', { type: 'button', 'aria-current': view === id ? 'page' : undefined, onclick: run(() => go(id)) }, icon(i), t),
    ),
  );
  $('#title').textContent = PAGES.find(p => p[0] === view)[1];
}
async function go(id) {
  view = id;
  nav();
  await draw();
}
async function draw() {
  const n = ++alive,
    top = page.scrollTop,
    same = page.dataset.at === view;
  let d;
  try {
    d = await { play, performance: performancePage, graphics, monitor, memory, saves, settings }[view]();
  } catch (e) {
    d = card('This page could not open', h('p', e.message), btn('Try again', draw));
  }
  if (n !== alive) return;
  put(page, d);
  page.dataset.at = view;
  page.scrollTop = same ? top : 0;
}
// somebody is choosing something: do not pull the page away
const quiet = () => $('#modal').hidden && !/SELECT|INPUT/.test(document.activeElement?.tagName || '');

// ---- the game, and how long it was played. Counted on this PC only
const hrs = s =>
  s < 60
    ? `${s} s`
    : s < 3600
      ? `${Math.floor(s / 60)} min`
      : `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
const clk = s =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60)]
    .map((x, i) => (i ? String(x).padStart(2, '0') : x))
    .join(':');
setInterval(() => {
  if (tock && !document.hidden)
    for (const e of document.querySelectorAll('.tock')) e.textContent = clk(tock.now + (Date.now() - tock.at) / 1000);
}, 1000);
const clock = async () => {
  const p = await ask('played');
  tock = p.on ? { now: p.now, at: Date.now() } : null;
  return p;
};
const stopGame = async () => {
  if (
    await sure(
      'Stop the game?',
      'It closes GTA VI for you. Your saves are copied first, but anything since the last save in the game is lost.',
      'Stop game',
      true,
    )
  )
    await ask('stopGame');
};
function status() {
  const s = state,
    on = UP.includes(s.step);
  put(
    $('#state'),
    s.step === 'running'
      ? [h('b', 'Game running'), h('span.tock', tock ? clk(tock.now + (Date.now() - tock.at) / 1000) : '0:00:00')]
      : on
        ? h('b', s.text)
        : s.step === 'failed'
          ? [h('b.no', 'The game did not start'), s.text]
          : `KOVAX ${V.version}`,
    ['running', 'launching'].includes(s.step) ? btn('Stop game', stopGame, '.bad') : null,
  );
}
const choose = what => async () => {
  if (!(await ask('choose', what))) return;
  toast('Game saved');
  await draw();
};
let searching = false;
const search = async () => {
  const r = await ask('search');
  if (!r.games.length)
    toast('No game was found. Choose game_scarlett_master.exe or its folder yourself. The game files have to be unpacked', true);
  else if (r.games.length === 1) toast('Game found');
  else {
    const f = await modal(
      'More than one game was found',
      h(
        'div.list',
        r.games.map(g =>
          h(
            'div.item',
            h('div.path.grow', g),
            btn(g === r.game ? 'In use' : 'Use this', async () => {
              await ask('useGame', g);
              $('#modal .btn:last-child').click();
            }),
          ),
        ),
      ),
      [['Done', true]],
    );
    void f;
  }
  await draw();
};
const gameButtons = first => [
  btn(searching ? 'Looking for it' : 'Find my game', search, first ? '.go.big' : ''),
  btn('Choose the exe', choose('exe'), first ? '.big' : ''),
  btn('Choose the folder', choose('folder'), first ? '.big' : ''),
];
function playedCard(p) {
  const most = Math.max(1, ...p.days.map(d => d[1]));
  return card(
    'Time played',
    h(
      'div.nums',
      [
        ['Total', hrs(p.all)],
        ['Today', hrs(p.today)],
        ['Last 7 days', hrs(p.week)],
        ['Longest game', hrs(p.longest)],
      ].map(([a, b]) => h('span', h('small', a), h('b', b))),
    ),
    h(
      'div.week',
      {
        role: 'img',
        'aria-label': p.days
          .map(d => `${new Date(d[0]).toLocaleDateString('en-GB', { weekday: 'long' })} ${hrs(d[1])}`)
          .join(', '),
      },
      p.days.map(d =>
        h(
          'span',
          { title: hrs(d[1]) },
          h('i', { style: `height:${d[1] ? Math.max(6, (d[1] / most) * 100) : 0}%` }),
          h('small', new Date(d[0]).toLocaleDateString('en-GB', { weekday: 'short' })),
        ),
      ),
    ),
    h('p.soft.small', 'Counted only on this PC and sent nowhere.'),
  );
}
async function play() {
  const [f, r, p] = await Promise.all([ask('find'), ask('runners'), clock()]),
    up = UP.includes(state.step),
    name = r.profiles.find(x => x.id === r.profile)?.name;
  const next =
    r.copying >= 0
      ? copyingBox(r)
      : !r.ready
        ? [
            h('h2', 'Set KOVAX up'),
            h(
              'p',
              'One press downloads the engine, checks every file and sets it up for your graphics card. About 500 MB, only once.',
            ),
            btn('Set up KOVAX', () => fetchIt(r), '.go.big'),
          ]
        : !f.game
          ? [
              h('h2', searching ? 'Looking for your game' : 'Where is your game?'),
              h(
                'p',
                searching
                  ? 'KOVAX is going through your drives. This takes a few seconds.'
                  : 'KOVAX finds game_scarlett_master.exe on your drives, or you pick it yourself.',
              ),
              h('div.row.wrap', gameButtons(true)),
            ]
          : [
              h('h2', state.step === 'running' ? 'Your game is running' : 'Ready to play'),
              h('p', name, h('span.soft', ` profile on ${r.hw.gpu.name}`)),
              h(
                'div.row.wrap',
                h(
                  'button.btn.go.big',
                  {
                    type: 'button',
                    disabled: up || !f.check.ready,
                    onclick: run(async () => {
                      const q = await ask('runners');
                      if (q.warm) {
                        if (
                          !(await sure(
                            'Play now?',
                            'The shaders are still being prepared. Playing stops that. What is done stays done, and it goes on next time you press Prepare shaders. Until then loading into the game can take very long.',
                            'Stop and play',
                          ))
                        )
                          return;
                      } else if (!q.warmed?.now) {
                        const how = await modal(
                          'Prepare the shaders first?',
                          h(
                            'p',
                            'They are not ready for this game and driver yet. Without them the menu opens, but loading into the city can take very long and the game stutters. Preparing them first is much quicker, and it only has to be done once.',
                          ),
                          [
                            ['Cancel', null],
                            ['Play anyway', 'play'],
                            ['Prepare first', 'warm', '.go'],
                          ],
                        );
                        if (!how) return;
                        if (how === 'warm') {
                          await go('performance');
                          return warm();
                        }
                      }
                      const s = await ask('play');
                      if (s.step === 'failed') throw Error(s.text);
                    }),
                  },
                  icon('play'),
                  up ? { running: 'Running', stopping: 'Closing' }[state.step] || 'Starting' : 'Play',
                ),
                up ? null : btn('Boost FPS', boost, '.big', 'bolt'),
              ),
              r.warmed?.now || r.warm
                ? null
                : h(
                    'div.row.wrap',
                    h(
                      'p.small.soft',
                      'Prepare the shaders before your first game. Without them loading into the city can take very long.',
                    ),
                    btn('Prepare shaders', async () => {
                      await go('performance');
                      await warm();
                    }),
                  ),
            ];
  return h(
    'div.start',
    h(
      'div.stack',
      h(
        'section.card.launch.gap',
        next,
        state.step === 'failed'
          ? [
              h('p.no', state.text),
              state.detail ? h('p.path', state.detail) : null,
              btn('Open the logs', () => ask('show', 'logs'), '', 'folder'),
            ]
          : null,
      ),
      playedCard(p),
    ),
    h(
      'div.stack',
      card(
        'Checks',
        h(
          'div.list',
          f.check.list.map(c =>
            h(
              'div.item',
              icon(c.ok ? 'check' : 'x', c.ok ? 'ok' : 'mid'),
              h('div.grow', h('b', c.name), h('div.path', c.detail)),
            ),
          ),
        ),
        f.notes.map(n => h('p.mid', n)),
        h('div.row.wrap', gameButtons(), btn('Check again', draw)),
        f.command ? h('details', h('summary.soft', 'How it is started'), h('p.path', f.command)) : null,
      ),
      pcCard(r),
    ),
  );
}

// ---- Performance. Every number on these pages was measured on this PC, never promised
const WORDS = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS', default: 'game default', off: 'off' },
  word = x => WORDS[x] || x;
const change = async d => {
  const x = await ask('runner', d);
  if (x.note) toast(x.note);
  await draw();
  return x;
};
const table = l =>
  h(
    'table',
    h(
      'tbody',
      l.map(c =>
        h(
          'tr',
          h('td.soft', c.name),
          h('td', word(c.was)),
          h('td', icon('to', 'soft')),
          h('td', word(c.is)),
          h('td.soft.small', c.picture ? 'changes the picture' : ''),
        ),
      ),
    ),
  );
const copyingBox = r => [
  h('h2', 'Setting KOVAX up'),
  h('p', { id: 'copytext' }, r.copyText || 'One moment'),
  h('div.bar', h('i', { id: 'copying', style: `width:${r.copying}%` })),
];
const warmWord = m =>
  m.step === 'looking'
    ? 'Looking for shaders in your game'
    : `${m.done.toLocaleString('en')} of ${m.all.toLocaleString('en')}${m.left > 90 ? `, about ${Math.round(m.left / 60)} minutes left` : m.left ? ', nearly done' : ''}`;
async function fetchIt(r) {
  if (
    r.hw.gpu.vendor === 'amd' &&
    !(await sure(
      'Radeon support is experimental',
      'On a Radeon KOVAX uses FSR. It may show wrong pictures, run slowly or not start. You can take it away again with one press.',
      'Try it',
    ))
  )
    return;
  const p = ask('runner', { fetch: true });
  setTimeout(() => draw().catch(() => {}), 80);
  try {
    toast((await p).note);
  } finally {
    await draw();
  }
  if ((await ask('runners')).heap === 'need') await heap().catch(e => toast(e.message, true));
  const how = await modal(
    'How should the game run?',
    h(
      'div.gap',
      h(
        'p',
        h('b', 'Boost: '),
        'as many frames as your card and processor can give. Fewer pixels, fewer people and cars, lighter shadows.',
      ),
      h('p', h('b', 'Balanced: '), 'clearly lighter, and still a clean picture.'),
      h('p', h('b', 'Original: '), 'the picture stays as the game makes it.'),
      h('p.soft.small', 'You can change this at any time.'),
    ),
    [
      ['Original', 'original'],
      ['Balanced', 'balanced'],
      ['Boost', 'boost', '.go'],
    ],
  );
  if (how === 'boost') await ask('runner', { boost: true });
  else if (how === 'balanced') await ask('runner', { profile: 'balanced' });
  if (!(await ask('find')).game) await search();
  await ask('savesSeek').catch(() => {});
  if (
    (await ask('find')).game &&
    (await sure(
      'Prepare the shaders now?',
      'The best thing you can do against stutter. It can take a long time and keeps the PC busy. You can stop, play, and go on later.',
      'Prepare them',
    ))
  ) {
    await go('performance');
    await warm();
  } else await go('play');
}
const boost = async () => {
  if (
    !(await sure(
      'Boost FPS?',
      'KOVAX switches to its lightest profile for your card: fewer pixels with DLSS or FSR, less far detail, fewer people and cars, lighter shadows and fog. The picture gets softer. Put it back undoes it.',
      'Boost',
    ))
  )
    return;
  await change({ boost: true });
};
const heap = async () => {
  if (
    await sure(
      'Shader memory and pipeline store',
      'Two settings in the NVIDIA driver, for the KOVAX engine only. 2 GB of shader memory, against crashes. And a pipeline store of its own, up to 16 GB on this drive: without it the driver throws finished pipelines away and builds them again while you play. No other program changes. A window opens and Windows asks you once.',
      'Set it up',
    )
  ) {
    toast((await ask('runner', { heap: true })).note);
    await draw();
  }
};
const warm = async again => {
  const p = ask('runner', { warm: true, again: again === true });
  setTimeout(() => draw().catch(() => {}), 120);
  try {
    toast((await p).note);
  } finally {
    await draw();
  }
};
function pcCard(r) {
  const g = r.hw.gpu,
    works = {
      yes: ['ok', 'Supported'],
      test: ['mid', 'Experimental'],
      no: ['no', 'Not supported'],
      unknown: ['mid', 'Not recognised'],
    }[g.works];
  return card(
    'Your PC',
    facts([
      ['Graphics card', [g.name, ' ', h(`span.${works[0]}`, works[1])]],
      ['Video memory', g.gb ? `${g.gb} GB` : ''],
      ['Driver', g.driver],
      ['Processor', r.hw.cpu],
      ['Memory', `${r.hw.ram} GB`],
      ['Screen', r.hw.screen.w ? `${r.hw.screen.w} x ${r.hw.screen.h}, ${r.hw.screen.hz} Hz` : ''],
      ['Windows', r.hw.windows],
    ]),
    g.note ? h('p.soft.small', g.note) : null,
    (r.hw.warn || []).map(x => h('p.mid.small', x)),
    btn('Scan again', async () => {
      await ask('scan');
      await draw();
    }),
  );
}
// what KOVAX does with your card. Every choice that cannot run here says why
function tuning(r) {
  const o = r.opts,
    m = r.makers,
    most = o.by === 'auto' ? Math.max(...Object.values(m).map(x => x.max)) : m[o.by].max,
    set1 = (k, v) =>
      change({ [k]: v }).catch(x => {
        toast(x.message, true);
        draw();
      }),
    sel = (k, label, list) =>
      h(
        'label.field',
        h('span', label),
        h(
          'select.sel',
          { disabled: r.busy, 'aria-label': label, onchange: e => set1(k, e.target.value) },
          list.map(([v, t, off]) => h('option', { value: v, selected: v === o[k], disabled: !!off }, t)),
        ),
      );
  const none = Object.values(m)
      .filter(x => !x.max)
      .map(x => `${x.name}: ${x.why}`),
    nv = r.hw.gpu.vendor === 'nvidia',
    real = r.results.kovax?.fps,
    cost = Number(o.rate[0]) > (m.dlss.own || 0) && m.dlss.max && ['auto', 'dlss'].includes(o.by);
  return card(
    'Frames and delay',
    h(
      'div.form',
      sel('rate', 'In-between frames', [
        ['auto', `Automatic (${r.auto.rate ? `${r.auto.rate}x` : 'off'})`],
        ['off', 'Off'],
        ['2x', '2x', most < 2],
        ['3x', '3x', most < 3],
        ['4x', '4x', most < 4],
      ]),
      sel('by', 'Made by', [
        ['auto', 'Automatic'],
        ...Object.entries(m).map(([k, x]) => [k, x.max ? x.name : `${x.name} (not possible here)`, !x.max]),
      ]),
      nv
        ? sel('reflex', 'Input delay (NVIDIA Reflex)', [
            ['auto', 'Automatic (on)'],
            ['on', 'On'],
            ['boost', 'On, card at full clock'],
            ['off', 'Off'],
          ])
        : null,
      sel('cap', 'Most real frames a second', [
        ['auto', 'Automatic, 120 or more'],
        ...['30', '40', '60', '90', '120', '144', '165', '180', '240'].map(x => [x, `${x} fps`]),
      ]),
      sel('cpu', 'Processor plan', [
        ['auto', 'Automatic, made for your processor'],
        ['own', 'Standard'],
      ]),
    ),
    h(
      'label.sw',
      'KOVAX steps back while you play, so the game gets the processor first',
      h('input', { type: 'checkbox', checked: o.calm, onchange: e => set1('calm', e.target.checked) }),
    ),
    h(
      'p.soft.small',
      `In-between frames make movement look smoother. The controls still answer at the real speed${real ? `, ${real} fps in your last game` : ''}.`,
    ),
    nv ? null : h('p.soft.small', 'On Radeon the engine makes at most 2x.'),
    cost
      ? h('p.mid.small', '3x and 4x look the smoothest. 2x answers a little quicker to your hands, so Automatic uses that.')
      : null,
    none.length
      ? h(
          'details',
          h('summary.soft.small', 'Not possible on this PC, and why'),
          none.map(x => h('p.soft.small', x)),
        )
      : null,
  );
}
async function optimise() {
  const x = await ask('runner', { suggest: true });
  if (!x.changes.length) return modal('Nothing to change', h('p', x.why), [['Close', null, '.go']]);
  if (
    await modal(
      `KOVAX suggests: ${x.name}`,
      h('div.gap', h('p', x.why), table(x.changes), h('p.soft.small', 'Put it back undoes all of this.')),
      [
        ['Cancel', null],
        ['Use it', true, '.go'],
      ],
    )
  )
    await change({ profile: x.profile, rate: 'auto', by: 'auto', reflex: 'auto', cap: 'auto' });
}
// how the engine is started: each one stays on what KOVAX picks until you choose
async function engineCard(up) {
  const d = await ask('engine'),
    box = h('div.gap'),
    fill = () =>
      put(
        box,
        d.groups.map(g => [
          h('h3', g.name),
          h(
            'div.list',
            g.items.map(x =>
              h(
                `div.set${d.own[x.key] ? '.mine' : ''}`,
                h('b', x.label),
                h(
                  'select.sel',
                  {
                    disabled: up,
                    'aria-label': x.label,
                    onchange: e =>
                      ask('engine', { [x.key]: e.target.value })
                        .then(r => Object.assign(d, r))
                        .catch(er => toast(er.message, true))
                        .finally(fill),
                  },
                  h('option', { value: '', selected: !d.own[x.key] }, `Default: ${x.normal}`),
                  x.choices.map(([v, n]) => h('option', { value: v, selected: d.own[x.key] === v }, n)),
                ),
                h('small', x.about),
              ),
            ),
          ),
        ]),
      );
  fill();
  return card(
    'More performance settings',
    h('p.soft.small', 'KOVAX picks good values for your PC. All of them work from the next start.'),
    box,
  );
}
async function performancePage() {
  const r = await ask('runners'),
    up = r.busy,
    w = r.warmed;
  if (r.copying >= 0) return h('section.card.gap', copyingBox(r));
  if (!r.ready)
    return h(
      'div.cols',
      card(
        'Set KOVAX up',
        h(
          'p',
          'One press downloads the engine, checks every file against its fingerprint and sets it up for your graphics card. About 500 MB.',
        ),
        h(
          'p.soft.small',
          'Windows 10 or 11 with an NVIDIA RTX card. Radeon RX 6000 and newer is experimental. Everything goes into one folder of its own; no file of the game is changed.',
        ),
        btn('Set up KOVAX', () => fetchIt(r), '.go'),
      ),
      pcCard(r),
    );
  return h(
    'div.stack',
    r.heap === 'need'
      ? h(
          'section.card.row.wrap',
          h(
            'p.mid.grow',
            'One step left against stutter and crashes: a pipeline store and shader memory in the NVIDIA driver, for KOVAX only.',
          ),
          btn('Set it up', heap, '.go'),
        )
      : null,
    card(
      'Profile',
      h(
        'div.profiles',
        { role: 'radiogroup', 'aria-label': 'Profile' },
        r.profiles.map(p =>
          h(
            'button.profile',
            {
              type: 'button',
              role: 'radio',
              'aria-checked': p.id === r.profile,
              disabled: up,
              onclick: run(() => change({ profile: p.id })),
            },
            h('b', p.name, p.id === r.profile ? icon('check', 'ok') : null),
            h('small', p.about),
          ),
        ),
      ),
      r.fell
        ? h(
            'p.mid',
            `The game did not start with ${r.fell} in-between frames, so they were switched off again. Everything else is as you had it.`,
          )
        : null,
      r.profile === 'radeon'
        ? h(
            'div.row.wrap',
            { role: 'radiogroup', 'aria-label': 'Radeon mode' },
            Object.entries(r.modes).map(([k, m]) =>
              h(
                `button.btn${k === r.opts.radeon ? '.go' : ''}`,
                {
                  type: 'button',
                  role: 'radio',
                  'aria-checked': k === r.opts.radeon,
                  disabled: up,
                  title: m.about,
                  onclick: run(() => change({ radeon: k })),
                },
                m.name,
              ),
            ),
          )
        : null,
      h(
        'div.row.wrap',
        btn('Boost FPS', boost, '.go', 'bolt'),
        btn('Optimise from my last game', optimise),
        r.undo ? btn('Put it back', () => change({ undo: true })) : null,
        btn('Back to automatic', async () => {
          if (
            await sure(
              'Back to automatic?',
              'The profile and every choice on this page go back to what KOVAX picks by itself.',
              'Go back',
            )
          )
            await change({ reset: true });
        }),
      ),
    ),
    r.profile === 'custom' ? null : tuning(r),
    await engineCard(up),
    h(
      'div.cols',
      card(
        'Shaders',
        r.warm
          ? [
              h('p', { id: 'warmtext' }, warmWord(r.warm)),
              h('div.bar', h('i', { id: 'warmbar', style: `width:${r.warm.all ? (r.warm.done / r.warm.all) * 100 : 0}%` })),
              btn('Stop', () => ask('runnerStop')),
            ]
          : [
              h(
                `p${w?.now ? '.ok' : ''}`,
                !w
                  ? 'Not prepared yet. The game then builds them while you play, which is slow to load and stutters.'
                  : w.now
                    ? `${w.done.toLocaleString('en')} prepared for this engine and driver`
                    : 'The engine or your driver changed, so they should be prepared again.',
              ),
              btn(w ? 'Prepare again' : 'Prepare shaders', () => warm(!!w?.now), w?.now ? '' : '.go'),
              h(
                'p.soft.small',
                'Takes a while and keeps the PC busy. You can stop and go on later. It needs the game and about 8 GB of free space.',
              ),
              h(
                'label.sw',
                'Safer colours: for cars or objects that turn black',
                h('input', {
                  type: 'checkbox',
                  checked: r.solid,
                  disabled: up,
                  onchange: run(async e => {
                    const on = e.target.checked;
                    if (
                      !(await sure(
                        on ? 'Turn safer colours on?' : 'Turn safer colours off?',
                        'The pipelines are prepared once more for this, which takes as long as the first time. With it on, the game can run a few frames slower.',
                        on ? 'Turn on' : 'Turn off',
                      ))
                    )
                      return draw();
                    await change({ solid: on });
                    await warm();
                  }),
                }),
              ),
            ],
      ),
      card(
        'What is different from the first settings',
        r.changes.length ? table(r.changes) : h('p.soft', 'Nothing. Every setting is as it was.'),
      ),
    ),
    card(
      'Engine',
      h('p', `KOVAX ${r.kovax.version}, engine ${r.kovax.engine || 'unknown'}, ${size(r.kovax.size)}`),
      r.plainName
        ? h(
            'p.mid',
            'The engine could not get the look of KOVAX on this PC, so it runs the way it came. Check and repair tries it once more.',
          )
        : null,
      h(
        'div.row.wrap',
        btn('Check and repair', () => change({ verify: true })),
        r.earlier
          ? btn(`Back to engine ${r.earlier}`, async () => {
              if (
                await sure(
                  'Go back to the earlier engine?',
                  'The two change places, so you can come forward again the same way.',
                  'Go back',
                )
              )
                await change({ rollback: true });
            })
          : null,
        btn('Open the folder', () => ask('show', 'runner'), '', 'folder'),
        btn(
          'Remove the engine',
          async () => {
            if (
              await sure(
                'Remove the engine?',
                'The engine, its settings, shaders and measurements go. Your saves are copied to Documents first.',
                'Remove',
                true,
              )
            )
              await change({ remove: true });
          },
          '.bad',
        ),
      ),
      h(
        'p.soft.small',
        r.checked
          ? `Checked ${when(r.checked.at)}. ${r.checked.bad ? `${r.checked.bad} files need mending.` : 'Every file is as it should be.'}`
          : 'Repair compares every file with its fingerprint and replaces what is damaged.',
      ),
    ),
  );
}

// ---- Graphics: everything F10 has, before you start the game
let hunt = '';
const nice = v =>
  ({ default: 'game default', dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS', rcas: 'RCAS', cas: 'CAS' })[v] ||
  v.replace(/^./, c => c.toUpperCase());
async function graphics() {
  const d = await ask('graphics');
  if (!d.ready)
    return card(
      'Graphics settings',
      h('p.soft', 'Set KOVAX up first, then every graphics setting is here.'),
      btn('Set up KOVAX', () => go('performance'), '.go'),
    );
  const body = h('div.stack'),
    set1 = async (k, v) => {
      Object.assign(d, await ask('graphics', { [k]: v }));
      fill();
    },
    row = x => {
      const own = d.own[x.key],
        now = x.key === 'resolution' ? 'default' : d.now[x.key];
      return h(
        `div.set${own ? '.mine' : ''}`,
        h('b', x.label),
        h(
          'select.sel',
          {
            'aria-label': x.label,
            onchange: e =>
              set1(x.key, e.target.value).catch(er => {
                toast(er.message, true);
                fill();
              }),
          },
          h('option', { value: '', selected: !own }, own ? 'Leave it to the profile' : `${nice(now)} (profile)`),
          x.choices.map(c => h('option', { value: c, selected: own === c }, nice(c))),
        ),
        h('small', x.about),
      );
    },
    fill = () => {
      const q = hunt.toLowerCase(),
        l = d.groups
          .map(g => ({ ...g, items: g.items.filter(x => `${x.label} ${x.about} ${g.name}`.toLowerCase().includes(q)) }))
          .filter(g => g.items.length),
        block = g => card(g.name, h('div.list', g.items.map(row))),
        n = Object.keys(d.own).length;
      put(
        body,
        n
          ? h(
              'div.row.wrap',
              h('p.grow', `${n} ${n === 1 ? 'setting is' : 'settings are'} yours. They stay when you change the profile.`),
              btn('Give them all back to the profile', async () => {
                Object.assign(d, await ask('graphics', Object.fromEntries(Object.keys(d.own).map(k => [k, '']))));
                fill();
              }),
            )
          : null,
        l.filter(g => !g.lab).map(block),
        l.some(g => g.lab)
          ? h(
              'details',
              { open: !!q },
              h(
                'summary.card',
                h('b', 'Experimental settings'),
                h('span.soft', '  Not every one of them does something on PC. Change one at a time.'),
              ),
              h('div.stack', { style: 'margin-top:1.2rem' }, l.filter(g => g.lab).map(block)),
            )
          : null,
        l.length ? null : h('p.soft', 'No setting has that in its name.'),
      );
    };
  fill();
  return h(
    'div.stack',
    h(
      'section.card.gap',
      h(
        'p',
        h('kbd', 'F10'),
        ' opens these settings in the game, ',
        h('kbd', 'F9'),
        ' shows FPS, GPU, VRAM, CPU and RAM. What you change with F10 is kept here too.',
      ),
      h(
        'div.row.wrap',
        h('input.in.grow', {
          type: 'text',
          placeholder: 'Search settings',
          value: hunt,
          'aria-label': 'Search settings',
          oninput: e => {
            hunt = e.target.value;
            fill();
          },
        }),
        btn('Frames, delay and boost', () => go('performance')),
      ),
    ),
    body,
  );
}

// ---- Monitor: right now, your last game, and every game before it
function result(x) {
  if (!x) return h('p.soft', 'Play a few minutes in the city. Your real fps shows up here afterwards.');
  const has = (v, text) => (v === null || v === undefined ? '' : text(v)),
    l = [
      ['Real fps, usually', `${x.fps} fps`],
      ['At its lowest', `${x.low} fps`],
      ['Slowest 1% of frames', has(x.worst, v => `${v} fps`)],
      ['On screen with in-between', has(x.shown, v => `${v} fps`)],
      ['Hitches', has(x.hitches, v => `${(v / x.minutes).toFixed(1)} a minute`)],
      ['Processor', has(x.cpu, v => `${v}%`)],
      ['Card in use', has(x.gpu, v => `${v}%`)],
      ['Hottest', has(x.heat, v => `${v} °C`)],
      ['Video memory', has(x.vram, v => `${Math.round(v)}%`)],
    ];
  return h(
    'div.gap',
    h(
      'div.nums',
      l.filter(y => y[1]).map(([a, b]) => h('span', h('small', a), h('b', b))),
    ),
    h(
      'p.soft.small',
      `${x.minutes} min in the city, ${when(x.at)}. ${x.shown ? `In-between frames reached the screen ${x.made}% of the time and are not in the real fps.` : 'Only real frames are counted.'}`,
    ),
  );
}
const INK = { grid: '#2f2541', label: '#b3a6c4', fps: '#ff2e97', low: '#8fb8ff', text: '#f6f0fa' };
function history(r) {
  const l = r.history;
  if (l.length < 2) return null;
  const W = 1200,
    H = 240,
    top = Math.max(60, ...l.map(x => x.fps)) * 1.12,
    c = h('canvas', {
      width: W,
      height: H,
      role: 'img',
      'aria-label': `Real frames a second in your last ${l.length} games: ${l.map(x => x.fps).join(', ')}`,
    }),
    q = c.getContext('2d'),
    w = Math.min(70, (W - 60) / l.length),
    Y = v => H - 12 - (v / top) * (H - 40);
  q.font = '17px Kx';
  for (const v of [30, 60, 90, 120])
    if (v < top) {
      q.fillStyle = INK.grid;
      q.fillRect(44, Y(v), W, 1);
      q.fillStyle = INK.label;
      q.fillText(String(v), 6, Y(v) + 6);
    }
  l.forEach((x, i) => {
    const at = 54 + i * w;
    q.fillStyle = INK.fps;
    q.fillRect(at, Y(x.fps), w * 0.7, H - 12 - Y(x.fps));
    q.fillStyle = INK.low;
    q.fillRect(at, Y(x.low) - 1, w * 0.7, 3);
    q.fillStyle = INK.text;
    q.textAlign = 'center';
    q.fillText(String(x.fps), at + w * 0.35, Y(x.fps) - 6);
    q.textAlign = 'left';
  });
  return card(
    'Your measured games',
    c,
    h(
      'p.soft.small',
      'One bar for each game. The blue line is how low it went. Real frames only; in-between frames are never counted here.',
    ),
    btn('Forget them', async () => {
      if (
        await sure('Forget every measurement?', 'The numbers of your past games go. Nothing else changes.', 'Forget them', true)
      )
        await change({ forget: true });
    }),
  );
}
let liveTimer;
function live(r) {
  const line = h('div.nums'),
    c = h('canvas', { width: 1200, height: 230, role: 'img', 'aria-label': 'Frames a second over the last five minutes' }),
    why = h('p.soft.small'),
    box = card('Right now', line, c, why);
  clearInterval(liveTimer);
  const look = async () => {
    if (!box.isConnected && look.seen) return clearInterval(liveTimer);
    look.seen = box.isConnected;
    if (document.hidden) return;
    const d = await ask('live').catch(() => null);
    if (!d) return;
    const f = d.on ? d.frames : [],
      x = f.at(-1),
      s = d.now,
      none = '–';
    put(
      line,
      [
        ['Real fps', x ? `${Math.round(x.fps)}` : none],
        ['On screen', x ? (x.each > 1 ? `${Math.round(x.shown)} (${x.each}x)` : `${Math.round(x.fps)}`) : none],
        ['Slowest 1%', x?.p99 ? `${Math.round(1000 / x.p99)} fps` : none],
        ['Frame time', x ? `${(1000 / x.fps).toFixed(1)} ms` : none],
        ['Graphics card', s.gpu != null ? `${s.gpu}%` : none],
        ['Card heat', s.heat != null ? `${s.heat} °C` : none],
        ['Video memory', s.vram != null ? `${(s.vram / 1024).toFixed(1)} / ${(s.vramAll / 1024).toFixed(0)} GB` : none],
        ['The game has', s.vramGame > 0 ? `${(s.vramGame / 1024).toFixed(1)} GB` : none],
        ['Processor', s.cpu != null ? `${s.cpu}%` : none],
        ['Memory', `${s.ram}%`],
      ].map(([a, b]) => h('span', h('small', a), h('b', b))),
    );
    why.textContent = `${d.on ? 'New numbers every five seconds. Pink: real fps. Blue: slowest 1% of frames.' : 'Start the game to see the graph.'}${r.hw.gpu.vendor === 'nvidia' ? '' : ' Heat can only be read from NVIDIA cards.'}`;
    const q = c.getContext('2d'),
      W = c.width,
      H = c.height,
      top = Math.max(130, ...f.map(p => p.fps * 1.1)),
      Y = v => H - 8 - (Math.min(v, top) / top) * (H - 16);
    q.clearRect(0, 0, W, H);
    q.font = '17px Kx';
    for (const v of [30, 60, 90, 120]) {
      q.fillStyle = INK.grid;
      q.fillRect(44, Y(v), W, 1);
      q.fillStyle = INK.label;
      q.fillText(String(v), 6, Y(v) + 6);
    }
    const plot = (g, col) => {
      q.beginPath();
      q.lineWidth = 3;
      q.strokeStyle = col;
      let on = false;
      f.forEach((p, i) => {
        const v = g(p);
        if (!v) return;
        const a = 50 + (i * (W - 60)) / 59;
        on ? q.lineTo(a, Y(v)) : q.moveTo(a, Y(v));
        on = true;
      });
      q.stroke();
    };
    plot(p => (p.p99 ? 1000 / p.p99 : 0), INK.low);
    plot(p => p.fps, INK.fps);
  };
  look();
  liveTimer = setInterval(look, 5000);
  return box;
}
async function monitor() {
  const r = await ask('runners');
  return h(
    'div.stack',
    live(r),
    h(
      'div.cols',
      card('Your last game', result(r.results.kovax)),
      card(
        'What would help',
        r.advice.length
          ? r.advice.map(x => h('p', h('b', `${x.title}. `), x.text))
          : h('p.soft', 'Advice shows up here after a measured game.'),
      ),
    ),
    history(r),
  );
}

// ---- Memory: how full the card is, where the line is, and what may be done about it
async function memory() {
  const r = await ask('runners'),
    v = r.vram,
    m = v.last,
    set1 = d =>
      ask('vram', d)
        .then(draw)
        .catch(x => {
          toast(x.message, true);
          draw();
        }),
    sw = (k, t) =>
      h(
        'label.sw',
        t,
        h('input', {
          type: 'checkbox',
          checked: v[k],
          disabled: k !== 'on' && !v.on,
          onchange: e => set1({ [k]: e.target.checked }),
        }),
      ),
    all = r.hw.gpu.gb || (m ? m.total / 1024 : 0),
    gb = x => `${(x / 1024).toFixed(1)} GB`,
    level = { ok: ['ok', 'Enough room'], near: ['mid', 'Getting full'], full: ['no', 'Full'] }[v.level],
    steps = [];
  for (let i = Math.max(3, Math.floor(all / 2)); i <= Math.floor(all); i++) steps.push(i);
  const list = (k, now, first, l) =>
    h(
      'select.sel',
      { 'aria-label': k, disabled: k === 'limit' && !v.on, onchange: e => set1({ [k]: Number(e.target.value) }) },
      [[0, first], ...l.map(x => [x, `${x} GB`])].map(([a, b]) => h('option', { value: a, selected: a === now }, b)),
    );
  return h(
    'div.stack',
    card(
      'Video memory',
      m
        ? [
            h(
              'p',
              `${gb(m.used)} of ${gb(m.total)} in use${m.game > 0 ? `, ${gb(m.game)} of it by the game` : ''}. `,
              h(`b.${level[0]}`, level[1]),
            ),
            h(
              'div.bar',
              h('i', { style: `width:${Math.min(100, (m.used / m.total) * 100)}%` }),
              h('u', { style: `left:${Math.min(100, (v.limitMb / m.total) * 100)}%` }),
            ),
            h('p.soft.small', `The line is at ${gb(v.limitMb)}. Above it KOVAX warns you.`),
          ]
        : h('p.soft', v.on ? 'It is read while the game runs.' : 'Switched off.'),
      h(
        'div.form',
        h('label.field', h('span', 'Warn above'), list('limit', v.limit, 'Automatic', steps)),
        h(
          'label.field',
          h('span', 'Budget for the game'),
          list(
            'budget',
            v.planned,
            'Automatic (what Windows allows)',
            [...new Set([4, 5, ...steps])].filter(x => x >= 4 && x <= all).sort((a, b) => a - b),
          ),
        ),
      ),
      h(
        'p.soft.small',
        'The budget works from the next start. The engine keeps textures inside it. Lower it if the card runs full and stutters; too low makes textures blurry.',
      ),
    ),
    card(
      'When it runs full',
      sw('on', 'Watch the video memory while I play'),
      sw('warn', 'Tell me when it runs full'),
      sw('tidy', "Make KOVAX's own window lighter when it does"),
      sw('textures', 'If it stays full, start one texture step lower next time'),
      v.drop
        ? h(
            'div.row.wrap',
            h('p.mid', 'KOVAX is one texture step lower now.'),
            btn('Back to full textures', () => set1({ drop: false })),
          )
        : null,
      h('p.soft.small', 'No game file is changed by this.'),
    ),
  );
}

// ---- Saves
let find = '',
  order = 'new';
const WHY = { manual: 'Made by you', automatic: 'Automatic', imported: 'Imported', 'before restore': 'Safety copy' };
const slotText = s => `${s.label}: ${s.title || 'no name'}, ${when(s.savedAt)}`;
async function restore(b) {
  const ok = await modal(
    'Restore this save?',
    h(
      'div.gap',
      h('p', h('b', b.name), `, from ${when(b.made)}`),
      b.slots.map(s => h('p.soft', slotText(s))),
      h('p', 'It replaces the story saves you have now. A safety copy of those is made first, so you can always go back.'),
    ),
    [
      ['Cancel', null],
      ['Restore', true, '.go'],
    ],
  );
  if (!ok) return;
  const r = await ask('restore', { id: b.id });
  toast(`Restored and checked, ${r.files} files. Your earlier save is in the list as a safety copy`);
  await draw();
}
async function saves() {
  const [d, x] = await Promise.all([ask('saves'), ask('savesFrom', {})]),
    list = h('div.list'),
    slots = d.list.filter(s => s.type === 'slot');
  const fill = () => {
    const l = d.backups
      .filter(b => `${b.name} ${b.slots.map(s => s.title).join(' ')} ${WHY[b.why]}`.toLowerCase().includes(find.toLowerCase()))
      .sort((a, b) => (order === 'new' ? b.made - a.made : order === 'old' ? a.made - b.made : a.name.localeCompare(b.name)));
    put(
      list,
      l.map(b =>
        h(
          'div.item',
          h(
            'div.grow',
            h('b', b.name),
            h('div.soft.small', `${when(b.made)}, ${WHY[b.why] || b.why}, ${size(b.size)}`),
            h('div.soft.small', b.slots.map(slotText).join('  |  ')),
          ),
          btn('Restore', () => restore(b)),
          btn('Rename', async () => {
            const n = await prompt('Rename backup', 'Name', b.name);
            if (!n) return;
            await ask('rename', { id: b.id, name: n });
            await draw();
          }),
          btn('Export', async () => {
            if (await ask('give', { id: b.id })) toast('Copy saved');
          }),
          btn(
            'Delete',
            async () => {
              if (!(await sure('Delete this backup?', `${b.name}, ${when(b.made)}. This cannot be undone.`, 'Delete', true)))
                return;
              await ask('remove', { id: b.id });
              await draw();
            },
            '.bad',
          ),
        ),
      ),
      l.length
        ? null
        : h('p.soft', d.backups.length ? 'Nothing matches that.' : 'No backups yet. Press Back up now to make the first.'),
    );
  };
  fill();
  return h(
    'div.stack',
    card(
      'Your saves',
      slots.length
        ? h(
            'table',
            h(
              'thead',
              h(
                'tr',
                ['Save', 'Mission', 'Saved', 'Size'].map(t => h('th', t)),
              ),
            ),
            h(
              'tbody',
              slots.map(s =>
                h(
                  'tr',
                  { title: s.place },
                  h('td', h('b', s.label)),
                  h('td', s.title || 'No name'),
                  h('td', when(s.savedAt)),
                  h('td', size(s.size)),
                ),
              ),
            ),
          )
        : h('p.soft', 'No story saves yet. Play once, or bring your saves over below.'),
      h(
        'div.row.wrap',
        btn(
          'Back up now',
          async () => {
            toast(`Backed up: ${await ask('backup')}`);
            await draw();
          },
          '.go',
        ),
        btn('Import a backup', async () => {
          const n = await ask('take');
          if (!n) return;
          toast(`Imported: ${n}`);
          await draw();
        }),
        btn('Open the folder', () => ask('show', 'saves'), '', 'folder'),
      ),
    ),
    card(
      'Your old saves',
      h(
        'p.soft',
        'KOVAX looks for GTA VI saves you already have on this PC. As long as it has none of its own, it puts the newest in by itself. Saves are copied, so the old folder keeps its own, and what KOVAX has now is backed up first.',
      ),
      x.list.length
        ? h(
            'div.list',
            x.list.map((s, i) =>
              h(
                'div.item',
                h(
                  'div.grow',
                  h('b', s.title, i ? null : h('span.ok.small', '  Newest')),
                  h('div.soft.small', `${s.name}, saved ${when(s.at)}`),
                  h('div.soft.small', s.slots.map(slotText).join('  |  ')),
                  h('div.path', s.place),
                ),
                btn(
                  'Use these',
                  async () => {
                    if (
                      !(await sure(
                        'Use these saves?',
                        `${s.title}, saved ${when(s.at)}. They take the place of the saves KOVAX has now. Those are backed up first.`,
                        'Use these saves',
                      ))
                    )
                      return;
                    toast(`Done, ${await ask('savesBring', { id: s.id })} files copied and checked`);
                    await draw();
                  },
                  x.ready ? '.go' : '',
                ),
              ),
            ),
          )
        : null,
      x.list.length
        ? null
        : h(
            'p.soft',
            x.seeking ? 'Looking for them now.' : x.looked ? 'No old saves were found on this PC.' : 'Not looked for yet.',
          ),
      h(
        'div.row.wrap',
        btn(
          'Find my old saves',
          async () => {
            const s = await ask('savesSeek');
            if (!s.took)
              toast(s.found ? `${s.found} found. Press Use these on the one you want` : 'No old saves were found', !s.found);
            await draw();
          },
          x.list.length ? '' : '.go',
        ),
        btn(
          'Choose a folder',
          async () => {
            await ask('savesFrom', { choose: true });
            await draw();
          },
          '',
          'folder',
        ),
      ),
    ),
    card(
      `Backups (${d.backups.length})`,
      h(
        'div.row.wrap',
        h('input.in.grow', {
          type: 'text',
          placeholder: 'Search backups',
          value: find,
          'aria-label': 'Search backups',
          oninput: e => {
            find = e.target.value;
            fill();
          },
        }),
        h(
          'select.sel',
          {
            style: 'width:11rem',
            'aria-label': 'Sort backups',
            onchange: e => {
              order = e.target.value;
              fill();
            },
          },
          [
            ['new', 'Newest first'],
            ['old', 'Oldest first'],
            ['name', 'By name'],
          ].map(([v, t]) => h('option', { value: v, selected: order === v }, t)),
        ),
        btn('Open the folder', () => ask('show', 'backups'), '', 'folder'),
      ),
      list,
    ),
  );
}

// ---- Settings
const set = async (k, v) => {
  S = await ask('settings', { [k]: v });
  dress();
};
const dress = () => document.body.classList.toggle('still', !S.view.motion);
async function settings() {
  const bad = x => toast(x.message, true),
    sw = (k, a, name) =>
      h(
        'label.sw',
        name,
        h('input', { type: 'checkbox', checked: S[k][a], onchange: e => set(k, { [a]: e.target.checked }).catch(bad) }),
      ),
    pick = (name, list, v, f) =>
      h(
        'label.sw',
        name,
        h(
          'select.sel',
          { 'aria-label': name, onchange: e => Promise.resolve(f(e.target.value)).catch(bad) },
          list.map(([a, b]) => h('option', { value: a, selected: String(a) === String(v) }, b)),
        ),
      ),
    log = await ask('logs'),
    f = await ask('find'),
    news = h('p.soft', V.repo ? 'Press Look for an update.' : 'This copy has no release page yet, so it asks nowhere.');
  const lookUp = async () => {
    const u = await ask('update');
    put(news, u.text);
    if (u.state === 'new') {
      newer = u;
      showNew();
      put(news, h('b', u.text));
      await offerNew();
    }
  };
  return h(
    'div.stack',
    h(
      'div.cols',
      card(
        'Game',
        h('p.path', f.game || 'Not chosen yet'),
        h('div.row.wrap', gameButtons()),
        pick(
          'Console mode',
          [
            ['', 'Automatic'],
            ['s', 'Series S'],
            ['x', 'Series X'],
          ],
          S.paths.console,
          async v => {
            await ask('console', v);
            S.paths.console = v;
          },
        ),
        h(
          'label.field',
          h('span', 'Extra start options, for people who know the engine'),
          h('input.in', {
            type: 'text',
            maxLength: 400,
            value: S.paths.extra,
            onchange: e =>
              ask('extra', e.target.value)
                .then(() => {
                  S.paths.extra = e.target.value;
                  toast('Saved');
                })
                .catch(bad),
          }),
        ),
      ),
      card(
        'Save backups',
        sw('backup', 'auto', 'Back up by itself when a save changes'),
        sw('backup', 'before', 'Back up when the game starts'),
        pick(
          'Look for changes every',
          [
            [5, '5 minutes'],
            [10, '10 minutes'],
            [20, '20 minutes'],
            [60, 'hour'],
          ],
          S.backup.minutes,
          v => set('backup', { minutes: Number(v) }),
        ),
        pick(
          'Automatic backups to keep',
          [
            [10, '10'],
            [30, '30'],
            [100, '100'],
          ],
          S.backup.keep,
          v => set('backup', { keep: Number(v) }),
        ),
      ),
      card(
        'Window',
        pick(
          'Size',
          [
            ['1280x720', '1280 x 720'],
            ['1280x800', '1280 x 800'],
            ['1440x810', '1440 x 810'],
            ['1600x900', '1600 x 900'],
            ['1920x1080', '1920 x 1080'],
          ],
          S.view.size,
          v => set('view', { size: v }),
        ),
        pick(
          'Text and buttons',
          [
            [80, '80%'],
            [90, '90%'],
            [100, '100%'],
            [110, '110%'],
            [125, '125%'],
          ],
          S.view.scale,
          v => set('view', { scale: Number(v) }),
        ),
        pick(
          'Open on',
          PAGES.map(([a, b]) => [a, b]),
          S.startup.page,
          v => set('startup', { page: v }),
        ),
        sw('view', 'full', 'Fullscreen'),
        sw('view', 'motion', 'Animations'),
        sw('startup', 'withWindows', 'Start with Windows'),
        btn('Put a Play GTA VI shortcut on the desktop', async () => {
          await ask('shortcut');
          toast('It starts the game straight away, without opening KOVAX first');
        }),
      ),
      card(
        'Notifications and updates',
        sw('notify', 'game', 'When the game closes or fails'),
        sw('notify', 'backup', 'When a save is backed up'),
        V.repo ? sw('updates', 'check', 'Look for a new version when KOVAX opens') : null,
        news,
        V.repo ? btn('Look for an update', lookUp) : null,
      ),
    ),
    card(
      'Diagnostics',
      h('p.soft.small', 'What KOVAX did, step by step. Your Windows name, PC name and internet addresses are left out.'),
      h('div.path', { style: 'max-height:16rem;overflow:auto;white-space:pre-wrap' }, log.lines.join('\n') || 'Empty'),
      h(
        'div.row.wrap',
        btn('Open the log folder', () => ask('show', 'logs'), '', 'folder'),
        btn('Clear logs and cache', async () => {
          toast(`${size(await ask('clear'))} cleared`);
          await draw();
        }),
      ),
    ),
    h(
      'div.cols',
      card(
        'Uninstall',
        h(
          'p.soft',
          'Takes KOVAX off this PC. It asks whether the engine and settings go too. Your saves are copied to Documents first.',
        ),
        btn(
          'Uninstall KOVAX',
          async () => {
            if (await sure('Uninstall KOVAX?', 'The uninstaller opens and does the rest.', 'Uninstall', true))
              await ask('uninstall');
          },
          '.bad',
        ),
      ),
    ),
    h(
      'section.card.diablo',
      h('img', { src: '../../assets/diablo.jpg', alt: 'Diablo, owner of SunsetX' }),
      h(
        'div.gap',
        h('h2', `KOVAX ${V.version}`),
        h('p', 'Made by ', h('b', 'SunsetX'), '. Owner: ', h('b', 'Diablo'), '.'),
        h('p.soft', 'Help, news and new versions are on the SunsetX Discord.'),
        btn('Join the Discord', () => ask('discord'), '.go', 'chat'),
        h('p.soft.small', 'A fan project. Not made or supported by Rockstar Games or Take-Two Interactive.'),
      ),
    ),
  );
}

// ---- news from the program
kx.on('game', async s => {
  state = s;
  status();
  await clock().catch(() => {});
  status();
  if (['play', 'performance'].includes(view) && $('#modal').hidden) draw();
});
kx.on('warm', m => {
  const e = $('#warmbar');
  if (!m || !e) return;
  e.style.width = `${m.all ? (m.done / m.all) * 100 : 0}%`;
  $('#warmtext').textContent = warmWord(m);
});
kx.on('search', async on => {
  searching = on;
  if (view === 'play' && $('#modal').hidden) draw();
});
kx.on('told', t => toast(t, true));
kx.on('good', t => toast(t));
$('#discord').onclick = run(() => ask('discord'));
kx.on('copying', x => {
  const e = $('#copying'),
    t = $('#copytext');
  if (e) e.style.width = `${x?.n ?? x}%`;
  if (t && x?.t) t.textContent = x.t;
});
kx.on('vram', () => view === 'memory' && quiet() && draw());
kx.on('saves', () => view === 'saves' && quiet() && draw());
kx.on('lean', on => document.body.classList.toggle('lean', !!on));

// ---- keys and controller. Stick or D-pad moves to what lies in that direction, A presses, B closes, the shoulder buttons change the page
for (const b of document.querySelectorAll('[data-act]')) b.onclick = run(() => ask(b.dataset.act));
addEventListener('keydown', e => {
  if (e.key === 'F5') {
    e.preventDefault();
    run(draw)({});
  }
});
const targets = () =>
  [...($('#modal').hidden ? document : $('#modal')).querySelectorAll('button,input,select,summary')].filter(
    x => !x.disabled && x.offsetParent && !x.closest('#win'),
  );
function aim(dx, dy) {
  const l = targets(),
    a = document.activeElement,
    land = x => {
      x.focus({ focusVisible: true });
      x.scrollIntoView({ block: 'nearest' });
    };
  if (!l.includes(a)) return l[0] && land(l.find(x => x.closest('#page')) || l[0]);
  const at = a.getBoundingClientRect();
  let best = null,
    much = 1e9;
  for (const x of l) {
    if (x === a) continue;
    const r = x.getBoundingClientRect(),
      along = dx ? (dx > 0 ? r.left - at.right : at.left - r.right) : dy > 0 ? r.top - at.bottom : at.top - r.bottom;
    if (along < -4) continue;
    const side = dx
        ? Math.max(0, r.top - at.bottom, at.top - r.bottom) + Math.abs(r.top + r.bottom - at.top - at.bottom) / 8
        : Math.max(0, r.left - at.right, at.left - r.right) + Math.abs(r.left + r.right - at.left - at.right) / 16,
      n = Math.max(0, along) + side * (dx ? 6 : 2.2);
    if (n < much) {
      much = n;
      best = x;
    }
  }
  if (best) land(best);
}
function nudge(d) {
  const x = document.activeElement;
  if (x?.tagName !== 'SELECT') return false;
  let i = x.selectedIndex;
  do i += d;
  while (x.options[i]?.disabled);
  if (x.options[i]) {
    x.selectedIndex = i;
    x.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}
let held = '',
  heldAt = 0,
  pad = 0;
function padLoop() {
  const p = document.hasFocus() && [...navigator.getGamepads()].find(Boolean);
  if (!p) return void (held = '');
  const b = i => p.buttons[i]?.pressed,
    ax = p.axes,
    now = performance.now();
  if (Math.abs(ax[3] || 0) > 0.25) page.scrollBy(0, ax[3] * 34);
  const k = b(0)
    ? 'a'
    : b(1)
      ? 'b'
      : b(13) || ax[1] > 0.6
        ? 'down'
        : b(12) || ax[1] < -0.6
          ? 'up'
          : b(15) || ax[0] > 0.6
            ? 'right'
            : b(14) || ax[0] < -0.6
              ? 'left'
              : b(5)
                ? 'r'
                : b(4)
                  ? 'l'
                  : '';
  if (!k) return void (held = '');
  const move = ['up', 'down', 'left', 'right'].includes(k);
  if (k === held && !(move && now > heldAt)) return;
  heldAt = now + (k === held ? 95 : 380);
  held = k;
  if (k === 'up') aim(0, -1);
  else if (k === 'down') aim(0, 1);
  else if (k === 'left') nudge(-1) || aim(-1, 0);
  else if (k === 'right') nudge(1) || aim(1, 0);
  else if (k === 'a') document.activeElement?.click();
  else if (k === 'b') dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  else if ($('#modal').hidden) {
    const i = PAGES.findIndex(x => x[0] === view);
    go(PAGES[(i + (k === 'r' ? 1 : PAGES.length - 1)) % PAGES.length][0]);
  }
}
addEventListener('gamepadconnected', () => (pad ||= setInterval(padLoop, 50)));
addEventListener('gamepaddisconnected', () => {
  if ([...navigator.getGamepads()].some(Boolean)) return;
  clearInterval(pad);
  pad = 0;
});
addEventListener('error', e => kx.do('error', `${e.message} ${e.filename}:${e.lineno}`));
addEventListener('unhandledrejection', e => kx.do('error', String(e.reason?.stack || e.reason)));

// ---- a newer KOVAX
let newer = null,
  coming = null;
function showNew() {
  const at = $('#new');
  at.hidden = !newer;
  if (!newer) return;
  if (coming)
    put(
      at,
      h('b', `KOVAX ${newer.version}`),
      h('p.small', coming.n < 100 ? `${coming.t}, ${coming.n}%` : coming.t),
      h('div.bar', h('i', { style: `width:${coming.n}%` })),
    );
  else put(at, h('b', newer.text), btn('Update', offerNew, '.go'));
}
kx.on('updating', x => {
  coming = x;
  showNew();
});
// what the release says is shown as plain text
async function offerNew() {
  const lines = newer.notes
    .split('\n')
    .map(l =>
      l
        .replace(/^#+\s*|\*\*|`/g, '')
        .replace(/^[-*]\s+/, '• ')
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 14);
  const yes = await modal(
    `Update to KOVAX ${newer.version}?`,
    h(
      'div',
      h(
        'div.notes',
        lines.map(l => h('p.small', l)),
      ),
      h('p.soft', 'KOVAX downloads it, closes, and opens again by itself. Your settings, shaders and saves stay.'),
    ),
    [
      ['Later', null],
      ['Release page', 'page'],
      ['Update now', 'go', '.go'],
    ],
  );
  if (yes === 'page') return ask('openUpdate');
  if (yes === 'go') await ask('updateNow');
}

(async () => {
  V = await ask('boot');
  S = V.settings;
  state = V.game;
  searching = V.searching;
  dress();
  if (PAGES.some(p => p[0] === S.startup.page)) view = S.startup.page;
  nav();
  await clock().catch(() => {});
  status();
  await draw();
  if (V.updated === 'yes') toast(`KOVAX is now ${V.version}`);
  if (V.updated === 'failed') toast('The update did not go in, so this is still the version from before. Try again', 'bad');
  if (V.repo && S.updates.check) {
    const u = await ask('update').catch(() => null);
    if (u?.state === 'new') {
      newer = u;
      showNew();
    }
  }
})();

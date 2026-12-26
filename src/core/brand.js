'use strict';
// Gives KOVAX's own copy of the engine KOVAX's name, mark and colours: in the title bar, the taskbar, Task Manager, the F9 numbers and the F10 menu.
// Nothing that makes the game run is touched. The engine is GPL-3.0, which allows this; licenses/NOTICE.txt says what was changed.
const fs = require('node:fs'),
  engine = require('./engine');
const LOOK = 1; // goes up when more is renamed or recoloured, so an older KOVAX is done again by itself
async function brand(file, icon, version) {
  const b = fs.readFileSync(file);
  if (!engine.is(b) && !engine.worn(b)) throw Error('this is not the engine KOVAX knows');
  await finish(file, icon, version, engine.worn(b) ? engine.again : engine.dress, engine.CREDIT);
}
// change: puts its bytes into the copy and says where. Nothing else may differ afterwards
async function finish(file, icon, version, change, credit) {
  const { NtExecutable, NtExecutableResource, Resource, Data } = await import('resedit'),
    was = fs.readFileSync(file),
    b = Buffer.from(was),
    seen = change(b);
  let last = 0;
  for (const [i, l] of seen.sort((x, y) => x[0] - y[0])) {
    if (!was.subarray(last, i).equals(b.subarray(last, i))) throw Error('something else changed');
    last = Math.max(last, i + l);
  }
  if (!was.subarray(last).equals(b.subarray(last))) throw Error('something else changed');
  const exe = NtExecutable.from(b, { ignoreCert: true }),
    res = NtExecutableResource.from(exe),
    ico = Data.IconFile.from(fs.readFileSync(icon)),
    groups = Resource.IconGroupEntry.fromEntries(res.entries);
  if (groups.length)
    for (const g of groups)
      Resource.IconGroupEntry.replaceIconsForResource(
        res.entries,
        g.id,
        g.lang,
        ico.icons.map(i => i.data),
      );
  else
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      1,
      1033,
      ico.icons.map(i => i.data),
    );
  const v = Resource.VersionInfo.fromEntries(res.entries)[0] || Resource.VersionInfo.createEmpty(),
    L = v.getAllLanguagesForStringValues();
  if (!L.length) L.push({ lang: 1033, codepage: 1200 });
  for (const l of L)
    v.setStringValues(l, {
      ProductName: 'KOVAX',
      FileDescription: 'KOVAX Engine',
      InternalName: 'KOVAX Engine',
      ProductVersion: version,
      Comments: credit,
    });
  v.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  check(b, out, NtExecutable);
  fs.writeFileSync(`${file}.new`, out);
  fs.renameSync(`${file}.new`, file);
}
// putting the icon in must not touch any other part of the program
function check(a, b, Exe) {
  const l = Exe.from(a, { ignoreCert: true }).getAllSections(),
    m = Exe.from(b, { ignoreCert: true }).getAllSections();
  for (const x of l) {
    const y = m.find(s => s.info.name === x.info.name);
    if (!y) throw Error('a part is missing');
    if (/^\.(rsrc|reloc)/.test(x.info.name)) continue;
    if (x.info.virtualAddress !== y.info.virtualAddress || x.info.sizeOfRawData !== y.info.sizeOfRawData)
      throw Error(`${x.info.name} moved`);
    if (x.data && !Buffer.from(x.data).equals(Buffer.from(y.data))) throw Error(`${x.info.name} changed`);
  }
}
module.exports = { brand, LOOK };

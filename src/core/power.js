'use strict';
// Windows' own High performance plan while the game runs, and the plan from before afterwards. What was on is written down first, so it is put
// back even when the PC went off in between.
const fs = require('node:fs'),
  path = require('node:path'),
  { execFile } = require('node:child_process'),
  HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
  GUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const tool = (...a) =>
  new Promise(ok =>
    execFile(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'powercfg.exe'),
      a,
      { windowsHide: true, timeout: 8000 },
      (e, out) => ok(e ? '' : String(out) || ' '),
    ),
  );
class Power {
  constructor(file, run = tool) {
    this.file = file;
    this.run = run;
  }
  async on() {
    const now = GUID.exec(await this.run('/getactivescheme'))?.[0].toLowerCase();
    if (!now || now === HIGH) return false;
    fs.writeFileSync(this.file, now);
    if (await this.run('/setactive', HIGH)) return true;
    fs.rmSync(this.file, { force: true }); // this PC does not have that plan
    return false;
  }
  async off() {
    if (!fs.existsSync(this.file)) return false;
    const was = GUID.exec(fs.readFileSync(this.file, 'utf8'))?.[0];
    if (was) await this.run('/setactive', was);
    fs.rmSync(this.file, { force: true });
    return true;
  }
}
module.exports = { Power, HIGH };

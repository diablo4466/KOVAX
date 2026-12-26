# Building KOVAX

You need Node.js 22 or newer, git, NSIS 3 (`makensis`), MinGW-w64, and Python 3 with Pillow and NumPy. Linux and Windows both work.

```sh
npm ci
npm run native     # the F10/F9 panel and the video memory reader
npm test
npm start          # run it from the source
npm run dist       # dist/KOVAX-Setup-<version>.exe, the source zip and SHA256SUMS.txt
```

## Where things are

| | |
| --- | --- |
| `src/main.js` | The program: window, settings, every action the page may ask for |
| `src/core/kovax.js` | The runner: profiles, settings, shaders, measuring |
| `src/core/engine.js`, `brand.js`, `design.js` | Fetching the engine and changing its look |
| `src/core/game.js` | Finding, starting and watching the game |
| `src/core/hardware.js`, `vram.js` | Graphics card, load, heat and memory |
| `src/core/saves.js`, `clean.js` | Save backups, and taking KOVAX away again |
| `src/ui/` | The pages |
| `native/` | Source of `kovax-panel.dll` and `meter.exe` |
| `installer/kovax.nsi` | The setup |

## Publishing a version

1. Raise `version` in `package.json` and write it up in `CHANGELOG.md` and `docs/releases/`.
2. `npm test`, commit, `npm run dist`.
3. Make a release with the tag `v<version>` and upload everything in `dist/` that is a file: the setup, the source zip and `SHA256SUMS.txt`.

KOVAX looks for new versions at the address in `repository` in `package.json`. Without one it does not look.

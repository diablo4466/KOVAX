# Third-party notices

KOVAX is licensed under the GNU General Public License, version 3 or later (`LICENSE.txt`). This file names the work of other people that KOVAX contains, changes or downloads.

## The engine

KOVAX runs the game with a modified copy of **Tequila 0.6.0** by recompdev and others, which is built on **VODKA** by skuza and contributors and on **larp**. GNU General Public License, version 3 or later.

- Source code: <https://github.com/recompdev/tequila>, tag `v0.6.0`
- Everybody who worked on it: `engine\licenses\CREDITS.md` in the KOVAX folder on your PC, and `ATTRIBUTION.md` in its source code
- KOVAX does not contain the engine. It downloads the unchanged release from the project and changes its own copy on your PC, on the day you set it up.

What KOVAX changes: the name, logo, typefaces and colours on the screen, the icon and file details, the list of frame limits, the name of its profile in the NVIDIA driver, and the names in messages and logs. `kovax-panel.dll` draws the F10 menu and the F9 panel over the engine's own.
The source code of these changes is `src/core/engine.js`, `src/core/brand.js`, `src/core/design.js` and `native/panel/`, under the same licence.

The engine contains, among others, D3D12 Memory Allocator by AMD (MIT) and VI-Ultrawide by outcome. Their licences are in `engine\licenses`.

The theme, the profiles for each card and the start options in `src/core/kovax.js` follow the engine's documentation.

## Downloaded from their makers when you set KOVAX up

KOVAX does not contain these files. They keep their own licences.

| | From | Licence |
| --- | --- | --- |
| Direct3D 12 Agility SDK | Microsoft, nuget.org | Microsoft software licence terms |
| DLSS and DLSS Ray Reconstruction | NVIDIA, github.com/NVIDIA/DLSS | NVIDIA RTX SDKs licence |
| Streamline | NVIDIA, github.com/NVIDIA-RTX/Streamline | See the project; its DLSS files are under the NVIDIA licence |
| MFG-Unlocker | dashdogy, github.com/dashdogy/MFG-Unlocker | See the project |
| FidelityFX SDK (FSR) | AMD, github.com/GPUOpen-LibrariesAndSDKs/FidelityFX-SDK | See the project |
| XeSS | Intel, github.com/intel/xess | Intel licence, see the project |
| SDL 3 | github.com/libsdl-org/SDL | zlib |

## Inside KOVAX

| | By | Licence |
| --- | --- | --- |
| Electron | OpenJS Foundation and contributors | MIT, `legal\electron` in the program folder |
| Chromium and what it contains | The Chromium Authors and others | `legal\electron\LICENSES.chromium.html` |
| adm-zip | Another-D-Mention Software and contributors | MIT, `MIT.txt` |
| resedit, pe-library | jet | MIT, `MIT.txt` |
| stb_truetype | Sean Barrett | Public domain |
| Saira Semi Condensed | The Saira Project Authors | SIL Open Font License 1.1, `OFL-Saira.txt` |
| Panel typefaces, made from Saira Semi Condensed and Chakra Petch | The Saira Project Authors, the Chakra Petch Project Authors | SIL Open Font License 1.1, `OFL-panel-fonts.txt` |

GTA and Grand Theft Auto are trademarks of Take-Two Interactive. NVIDIA, GeForce, DLSS and Reflex, AMD, Radeon and FSR, Intel and XeSS, Microsoft, Windows and DirectX belong to their owners. None of them has made, checked or approved KOVAX.

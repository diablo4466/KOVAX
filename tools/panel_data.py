#!/usr/bin/env python3
"""Makes native/panel/data.h: the picture, the logo and the typefaces of the F10 menu and the F9 panel, as plain bytes.

    python3 tools/panel_data.py        (needs Pillow)
"""
import pathlib
from PIL import Image

here = pathlib.Path(__file__).resolve().parent.parent
src = here / "native" / "panel"


def logo(w=420):
    i = Image.open(here / "assets" / "logo.png").convert("RGBA")
    return i.resize((w, int(w * i.height / i.width)), Image.LANCZOS)


def array(name, b):
    rows = (",".join(map(str, b[i : i + 32])) for i in range(0, len(b), 32))
    return f"static const unsigned char {name}[{len(b)}] = {{\n" + ",\n".join(rows) + "};\n"


s, l = Image.open(src / "sky.png").convert("RGB"), logo()
out = "// Made by tools/panel_data.py. Do not edit.\n"
out += f"#define SKY_W {s.width}\n#define SKY_H {s.height}\n#define LOGO_W {l.width}\n#define LOGO_H {l.height}\n"
out += array("LOGO", l.tobytes())
for name, file in (("F_REG", "regular.ttf"), ("F_BOLD", "bold.ttf"), ("F_HEAD", "head.ttf")):
    out += array(name, (src / file).read_bytes())
out += array("SKY", s.tobytes())
(src / "data.h").write_text(out)
print("data.h", len(out) // 1024, "KB")

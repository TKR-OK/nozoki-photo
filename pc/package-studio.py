#!/usr/bin/env python3
"""Build the standalone Windows Nozomi PC Studio ZIP (no models or GPU runtime)."""
import argparse
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent
PREFIX = "Nozomi-PC-Studio-1.7.1/"
FILES = """
pc/Start-Nozomi.cmd
pc/Install-Nozomi-Models.cmd
pc/install-models.py
pc/model_fetch.py
pc/model_location.py
pc/workflows/model-manifest.json
pc/run-studio.py
pc/comfy_bridge.py
pc/COMFY-STUDIO.md
pc/README.md
pc/export-character.py
pc/studio/index.html
pc/studio/app.js
pc/studio/style.css
pc/workflows/hunyuan-shape.json
pc/workflows/pixal3d.json
pc/workflows/HUNYUAN.md
pc/workflows/PIXAL3D.md
characters/index.html
characters/style.css
characters/viewer.mjs
characters/weights.mjs
characters/field-suit.glb
characters/FIELD-SUIT-LICENSE.md
characters/vendor/runtime.mjs
characters/vendor/THREE-LICENSE.txt
characters/vendor/BUILD.md
studio/character-glb.mjs
""".split()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    root_cmd = b'@echo off\r\ncall "%~dp0pc\\Start-Nozomi.cmd" %*\r\n'
    locations = [("Start-Nozomi.cmd", root_cmd)]
    default_install = b'@echo off\r\ncall "%~dp0pc\\Install-Nozomi-Models.cmd" %*\r\n'
    pixal_install = b'@echo off\r\ncall "%~dp0pc\\Install-Nozomi-Models.cmd" --mode pixal %*\r\n'
    locations.extend((("Install-Nozomi-Models.cmd",default_install),("Install-Nozomi-Pixal3D.cmd",pixal_install)))
    for name in FILES:
        data = (ROOT / name).read_bytes()
        if name.endswith(".cmd"):
            data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        locations.append((name, data))
    with zipfile.ZipFile(a.output, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=7) as z:
        for name, data in locations:
            i = zipfile.ZipInfo(PREFIX + name, date_time=(2026, 12, 16, 0, 0, 0))
            i.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(i, data, compresslevel=7)
    print(a.output, a.output.stat().st_size, "bytes")


if __name__ == "__main__":
    main()


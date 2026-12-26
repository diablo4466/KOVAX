#!/usr/bin/env bash
# Builds the two small Windows programs of KOVAX with MinGW-w64:
#   assets/panel/kovax-panel.dll   draws the F10 menu and the F9 panel
#   bin/meter.exe                  reads how full the video memory is
set -euo pipefail
cd "$(dirname "$0")/.."
export SOURCE_DATE_EPOCH=1766707200
CC=x86_64-w64-mingw32
[ -f native/panel/data.h ] || python3 tools/panel_data.py
mkdir -p bin
$CC-gcc -O2 -shared -s -Wl,--no-insert-timestamp -o assets/panel/kovax-panel.dll native/panel/panel.c
$CC-g++ -std=c++17 -O2 -s -municode -static -Wl,--no-insert-timestamp -o bin/meter.exe native/meter/meter.cpp -ldxgi -lpdh
sha256sum assets/panel/kovax-panel.dll bin/meter.exe

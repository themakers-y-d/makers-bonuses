#!/bin/bash
# The tools ears needs, in the same folder as the MAKERS video editor (~/reel-studio), so nothing downloads twice.
# base:   uv and Python, about a minute (skipped when the editor already put them there)
# libs:   the libraries (the long part, run it in the background)
# launch: writes ~/reel-studio/ears, the one command every step runs
# wait LOG MARK: returns within about 90 seconds with READY, STILL RUNNING, STUCK or FAILED.
HERE="$(cd "$(dirname "$0")" && pwd)"
STUDIO="${REEL_STUDIO:-$HOME/reel-studio}"
mkdir -p "$STUDIO/tools" "$STUDIO/models" && cd "$STUDIO" || exit 1
export UV_PYTHON_INSTALL_DIR="$STUDIO/tools/python" UV_CACHE_DIR="$STUDIO/tools/cache" VIRTUAL_ENV="$STUDIO/.venv"
PY="$STUDIO/.venv/bin/python"; [ -x "$PY" ] || PY="$STUDIO/.venv/Scripts/python.exe"
UV="$STUDIO/tools/uv/uv"; [ -x "$UV" ] || UV="$STUDIO/tools/uv/uv.exe"
if [ "$1" = "base" ]; then
  if [ ! -x tools/uv/uv ] && [ ! -x tools/uv/uv.exe ]; then
    case "$(uname -sm)" in
      "Darwin arm64")  UVPKG=uv-aarch64-apple-darwin.tar.gz ;;
      "Darwin x86_64") UVPKG=uv-x86_64-apple-darwin.tar.gz ;;
      MINGW*|MSYS*|CYGWIN*) UVPKG=uv-x86_64-pc-windows-msvc.zip ;;
      *) echo "PROBLEM unsupported computer $(uname -sm)"; exit 1 ;;
    esac
    case "$UVPKG" in
      uv-aarch64-apple-darwin.tar.gz) UVSHA=a9a8df1eedeb192f2e47e40e2faabfb387db4b850209118786d42f89dde3e0ba
        UVURL=https://github.com/astral-sh/uv/releases/download/0.12.19/uv-aarch64-apple-darwin.tar.gz ;;
      uv-x86_64-apple-darwin.tar.gz)  UVSHA=cb5fa57bafe68fc0fb94b17f06bee0b0b9a7feb94ccbd110445afa0696e39273
        UVURL=https://github.com/astral-sh/uv/releases/download/0.12.19/uv-x86_64-apple-darwin.tar.gz ;;
      uv-x86_64-pc-windows-msvc.zip)  UVSHA=6dbb02d79e419522f1c500f0adb1cddcff0cda7d59b0d66ea7f5e3b4a1b2f5f0
        UVURL=https://github.com/astral-sh/uv/releases/download/0.12.19/uv-x86_64-pc-windows-msvc.zip ;;
    esac
    curl -fsSL "$UVURL" > "tools/$UVPKG" || { echo "PROBLEM no internet connection, or GitHub is blocked"; exit 1; }
    GOT=$( (shasum -a 256 "tools/$UVPKG" 2>/dev/null || sha256sum "tools/$UVPKG") | cut -d' ' -f1 )
    [ "$GOT" = "$UVSHA" ] || { echo "PROBLEM the downloaded file does not match its checksum, stopping"; rm -f "tools/$UVPKG"; exit 1; }
    mkdir -p tools/uv
    case "$UVPKG" in
      *.zip) if command -v unzip >/dev/null 2>&1; then unzip -oq "tools/$UVPKG" -d tools/uv; else powershell -NoProfile -Command "Expand-Archive -Force 'tools/$UVPKG' 'tools/uv'"; fi ;;
      *) tar -xzf "tools/$UVPKG" -C tools/uv --strip-components 1 ;;
    esac
    UV="$STUDIO/tools/uv/uv"; [ -x "$UV" ] || UV="$STUDIO/tools/uv/uv.exe"
  fi
  if [ -x "$PY" ]; then echo "the Python environment is already here, kept as it is"; else "$UV" venv --python "${PYVER:-3.12}" "$STUDIO/.venv" || exit 1; fi
  echo "BASE READY"
fi
if [ "$1" = "libs" ]; then
  # the video editor's pins, plus yt-dlp and websocket-client, and ctranslate2 4.9.2 (the first with the Apple
  # graphics backend; the editor, which leaves it unpinned, runs on it too). --exclude-newer resolves every
  # library underneath to what existed on the day this was tested, so a later release never arrives unseen.
  "$UV" pip install --exclude-newer 2026-12-13 faster-whisper==1.2.1 ctranslate2==4.9.2 imageio-ffmpeg==0.6.0 numpy==2.5.3 certifi==2026.7.22 \
    yt-dlp==2026.12.6 websocket-client==1.9.2 > "$STUDIO/ears-pip.log" 2>&1 &
  PIP=$!
  while kill -0 $PIP 2>/dev/null; do echo "installing libraries, $(du -sm "$STUDIO/.venv" 2>/dev/null | cut -f1) MB so far"; sleep 15; done
  wait $PIP || { tail -5 "$STUDIO/ears-pip.log"; echo "PROBLEM the libraries did not install"; exit 1; }
  "$UV" cache clean >/dev/null 2>&1
  echo "INSTALLED $(du -sh "$STUDIO" | cut -f1) in $STUDIO"
fi
if [ "$1" = "launch" ]; then
  [ -f "$HERE/ears.py" ] || { echo "PROBLEM ears.py is not next to this script"; exit 1; }
  printf '#!/bin/bash\nS=%q\nPY="$S/.venv/bin/python"; [ -x "$PY" ] || PY="$S/.venv/Scripts/python.exe"\nexport PYTHONIOENCODING=utf-8 PYTHONUTF8=1 REEL_STUDIO="$S"\nexec "$PY" %q "$@"\n' \
    "$STUDIO" "$HERE/ears.py" > "$STUDIO/ears" && chmod +x "$STUDIO/ears" && echo "LAUNCHER $STUDIO/ears"
fi
if [ "$1" = "wait" ]; then
  LOG="$2"; MARK="$3"; T=0
  while [ $T -lt 90 ]; do
    if [ -f "$LOG" ]; then
      grep -q "$MARK" "$LOG" && { tail -1 "$LOG"; echo "READY"; exit 0; }
      grep -q -e "PROBLEM" -e "Traceback" "$LOG" && { tail -5 "$LOG"; echo "FAILED"; exit 2; }
      [ -n "$(find "$LOG" -mmin +5 2>/dev/null)" ] && { tail -1 "$LOG"; echo "STUCK nothing new in the log for 5 minutes"; exit 3; }
    fi
    sleep 5; T=$((T + 5))
  done
  tail -1 "$LOG" 2>/dev/null; echo "STILL RUNNING (run the same wait command again)"
fi

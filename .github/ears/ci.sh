#!/bin/bash
# The ears gift, installed from its runbook's own blocks and run on real files, under a home folder with Hebrew
# letters and a space, on Windows (Git Bash, the way Claude Code runs commands there) and on Mac.
#   bash .github/ears/ci.sh <repo root> <empty run folder>
# MODEL_CACHE (optional): a folder kept between runs for the two transcription models.
set -u
REPO="$(cd "$1" && pwd)"; RUN="$(mkdir -p "$2" && cd "$2" && pwd)"
export HOME="$RUN/בית עם רווח"; mkdir -p "$HOME"
RB="$REPO/ears/INSTALL-claude-code.md"; OUT="$RUN/result.txt"; : > "$OUT"
pass=0; fail=0
ok()  { echo "PASS $*" | tee -a "$OUT"; pass=$((pass+1)); }
bad() { echo "FAIL $*" | tee -a "$OUT"; fail=$((fail+1)); }
# the n-th ```bash block of the runbook, verbatim
block() { awk -v n="$1" '/^```bash$/{c++; if(c==n){on=1; next}} /^```$/{if(on){exit}} on' "$RB"; }
mkdir -p "$RUN/blocks"; for i in 1 2 3; do block $i > "$RUN/blocks/$i.sh"; done

# step 0: the self-check, verbatim
r="$(bash "$RUN/blocks/1.sh" 2>&1)"; echo "$r" > "$RUN/step0.txt"
echo "$r" | grep -q "בדיקה עצמית: 4 מתוך 4" && ok "step 0 self-check" || bad "step 0 self-check: $r"

# step 2: the skill files from the pinned commit, checked by their fingerprints, verbatim
r="$(bash "$RUN/blocks/2.sh" 2>&1)"; echo "$r" > "$RUN/step2.txt"
[ "$(echo "$r" | grep -c ': OK$')" = 3 ] && ok "step 2 three files OK" || bad "step 2: $r"
SK="$HOME/.claude/skills/ears"
for f in SKILL.md ears.py install-ears.sh; do cmp -s "$SK/$f" "$REPO/skills/ears/$f" || bad "step 2 $f differs from this commit"; done

# step 3: what is missing (a fresh computer prints nothing), then the tools
r="$(bash "$RUN/blocks/3.sh" 2>&1)"; echo "[$r]" > "$RUN/step3-probe.txt"
[ -z "$r" ] && ok "step 3 probe prints nothing on a fresh computer" || bad "step 3 probe printed: $r"
bash "$SK/install-ears.sh" base > "$RUN/base.txt" 2>&1; grep -q "BASE READY" "$RUN/base.txt" && ok "base" || bad "base: $(tail -3 "$RUN/base.txt")"
nohup bash "$SK/install-ears.sh" libs > "$HOME/reel-studio/ears-install.log" 2>&1 &
for i in $(seq 1 40); do r="$(bash "$SK/install-ears.sh" wait "$HOME/reel-studio/ears-install.log" INSTALLED)"; echo "$r" | grep -q -e READY -e FAILED -e STUCK && break; done
echo "$r" | grep -q READY && ok "libs" || bad "libs: $r"
bash "$SK/install-ears.sh" launch | grep -q LAUNCHER && ok "launcher" || bad "launcher"
if [ -n "${MODEL_CACHE:-}" ] && [ -d "$MODEL_CACHE" ]; then mkdir -p "$HOME/reel-studio/models" && cp -R "$MODEL_CACHE/." "$HOME/reel-studio/models/"; fi
HF_HUB_DISABLE_XET=1 nohup bash "$HOME/reel-studio/ears" model > "$HOME/reel-studio/ears-model.log" 2>&1 &
for i in $(seq 1 40); do r="$(bash "$HOME/reel-studio/ears" wait "$HOME/reel-studio/ears-model.log" "MODEL READY")"; echo "$r" | grep -q -e READY -e FAILED -e STUCK && break; done
echo "$r" | grep -q READY && ok "models" || bad "models: $r"
# fill the cache once (an empty cache folder only): the model files are read-only, so copying over them fails
if [ -n "${MODEL_CACHE:-}" ] && [ -z "$(ls -A "$MODEL_CACHE" 2>/dev/null)" ]; then mkdir -p "$MODEL_CACHE" && cp -R "$HOME/reel-studio/models/." "$MODEL_CACHE/"; fi
bash "$HOME/reel-studio/ears" doctor > "$RUN/doctor.txt" 2>&1; tail -1 "$RUN/doctor.txt" | grep -q "EARS READY" && ok "doctor EARS READY" || bad "doctor: $(cat "$RUN/doctor.txt")"

# a spoken file made on this computer: English speech, heard back
case "$(uname -s)" in
  Darwin) say -o "$RUN/speech.aiff" "Hello, this is a test of the ears gift from makers. The elephants have long trunks." ; SPEECH="$RUN/speech.aiff" ;;
  *) W="$(cygpath -w "$RUN/speech.wav")"
     powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech; \$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \$s.SetOutputToWaveFile('$W'); \$s.Speak('Hello, this is a test of the ears gift from makers. The elephants have long trunks.'); \$s.Dispose()"
     SPEECH="$RUN/speech.wav" ;;
esac
bash "$HOME/reel-studio/ears" "$SPEECH" --frames 0 > "$RUN/speech.txt" 2>&1; code=$?
[ $code = 0 ] && grep -qi "elephant" "$RUN/speech.txt" && grep -q "· en" "$RUN/speech.txt" && ok "a file, heard in English" || bad "speech file (exit $code): $(tail -5 "$RUN/speech.txt")"

# a video file by its link (yt-dlp's plain download), with a frame sheet
bash "$HOME/reel-studio/ears" "https://www.w3schools.com/html/mov_bbb.mp4" --no-transcript --frames 4 > "$RUN/link.txt" 2>&1; code=$?
SHEET="$(grep -o 'frames: .*sheet.jpg' "$RUN/link.txt" | head -1 | sed 's/^frames: //')"
[ $code = 0 ] && grep -q "1 item(s) via yt-dlp" "$RUN/link.txt" && [ -s "$SHEET" ] && ok "a link, downloaded, with a frame sheet" || bad "link (exit $code): $(tail -5 "$RUN/link.txt")"

# the ears browser: is any of it still running? (it must never stay open after a run)
ears_browser_running() {
  case "$(uname -s)" in
    Darwin) pgrep -f "reel-studio/ears-browser" > /dev/null ;;
    # only browser processes: the PowerShell that asks has the folder name in its own command line
    *) powershell -NoProfile -Command "if (Get-CimInstance Win32_Process | Where-Object { (\$_.Name -eq 'chrome.exe' -or \$_.Name -eq 'msedge.exe') -and \$_.CommandLine -like '*ears-browser*' }) { exit 0 } else { exit 1 }" ;;
  esac
}
# a Mac runner where Chrome never ran has a locked keychain, and a new Chrome profile waits on it forever; a person's
# Mac is signed in and has no such wait. This flag is for the runner only, and the result says so.
if [ "$(uname -s)" = Darwin ]; then export EARS_CHROME_EXTRA="--use-mock-keychain --password-store=basic"; echo "INFO the Mac runner's Chrome uses a stand-in keychain" | tee -a "$OUT"; fi
# a story link before the owner ever signed in: the need-login line, exit 1, and no window opened unasked
bash "$HOME/reel-studio/ears" 'https://www.instagram.com/stories/instagram/' > "$RUN/story-nologin.txt" 2>&1; code=$?
[ $code = 1 ] && grep -q "ears login" "$RUN/story-nologin.txt" && [ ! -d "$HOME/reel-studio/ears-browser/Default" ] && ! ears_browser_running \
  && ok "a story before sign-in: asks for the sign-in, opens no window" || bad "story before sign-in (exit $code): $(tail -3 "$RUN/story-nologin.txt")"

# a page with a player, through the ears browser (headless), and the browser closed afterwards
bash "$HOME/reel-studio/ears" 'https://www.w3schools.com/html/html5_video.asp' --via browser --no-transcript --frames 2 > "$RUN/page.txt" 2>&1; code=$?
[ $code = 0 ] && grep -q "via page-player" "$RUN/page.txt" && ok "a page with a player, through the ears browser" || bad "page player (exit $code): $(tail -5 "$RUN/page.txt")"
sleep 2; ears_browser_running && bad "the ears browser stayed open after the page run" || ok "the ears browser closed after the run"

# the sign-in check on a browser nobody signed in to: NOT LOGGED IN, and the browser it started is closed again
bash "$HOME/reel-studio/ears" login --check > "$RUN/login-check.txt" 2>&1
grep -q "^NOT LOGGED IN" "$RUN/login-check.txt" && ok "login --check says NOT LOGGED IN" || bad "login --check: $(cat "$RUN/login-check.txt")"
sleep 2; ears_browser_running && bad "the ears browser stayed open after login --check" || ok "the ears browser closed after login --check"

# the runbook's own sample on YouTube: often blocked for cloud machines, so reported, not counted
bash "$HOME/reel-studio/ears" "https://www.youtube.com/watch?v=jNQXAC9IVRw" --frames 0 > "$RUN/youtube.txt" 2>&1
grep -qi elephants "$RUN/youtube.txt" && echo "INFO youtube sample heard" | tee -a "$OUT" || echo "INFO youtube sample not reachable from this machine (not counted): $(grep -m1 PROBLEM "$RUN/youtube.txt")" | tee -a "$OUT"

echo "NOT TESTED HERE: Instagram stories and profiles signed in (they need a real Instagram account), the visible login window, Apple graphics on a person's Mac, and a person's own Windows computer" | tee -a "$OUT"
echo "RESULT $pass passed, $fail failed" | tee -a "$OUT"
[ $fail = 0 ]

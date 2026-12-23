#!/bin/bash
# The avatar gift, installed from its runbook's own blocks and run on made files, under a home folder with Hebrew
# letters and a space, on Windows (Git Bash, the way Claude Code runs commands there) and on Mac.
#   bash .github/avatar/ci.sh <repo root> <empty run folder>
# No account is used: what needs Cartesia or HeyGen is listed at the end as not tested here.
set -u
REPO="$(cd "$1" && pwd)"; RUN="$(mkdir -p "$2" && cd "$2" && pwd)"
export HOME="$RUN/בית עם רווח" AVATAR_QUIET=1; SYS="$HOME/המערכת שלי"; mkdir -p "$SYS/.claude/skills" "$SYS/1-me" "$SYS/2-makers"
RB="$REPO/avatar/INSTALL-makers.md"; OUT="$RUN/result.txt"; : > "$OUT"; pass=0; fail=0
ok()  { echo "PASS $*" | tee -a "$OUT"; pass=$((pass+1)); }
bad() { echo "FAIL $*" | tee -a "$OUT"; fail=$((fail+1)); }
want() { case "$3" in *"$2"*) ok "$1" ;; *) bad "$1: $3" ;; esac; }
# Claude Code runs commands in the computer's own shell: zsh on a Mac, bash on Windows
SH=bash; [ "$(uname -s)" = Darwin ] && SH=zsh
for i in 1 2 3 4; do awk -v n=$i '/^```bash$/{c++; if(c==n){on=1; next}} /^```$/{if(on){exit}} on' "$RB" > "$RUN/block-$i.sh"; done
cd "$SYS"; A=.claude/skills/avatar-video/avatar.sh; ST="$HOME/avatar-studio"
r="$($SH "$RUN/block-1.sh" 2>&1)"; want "the system folder is recognised" "1-me" "$r"
r="$($SH "$RUN/block-2.sh" 2>&1)"; [ "$(echo "$r" | grep -c ': OK$')" = 3 ] && ok "three skill files, fingerprints OK" || bad "download: $r"
for f in SKILL.md setup.md avatar.sh; do cmp -s "$REPO/skills/avatar-video/$f" ".claude/skills/avatar-video/$f" || bad "$f is not the version in this commit, run avatar/build-pins.sh"; done
sed 's/^C=.*/C=0000000000000000000000000000000000000000/' "$RUN/block-2.sh" > "$RUN/block-2-bad.sh"; r="$($SH "$RUN/block-2-bad.sh" 2>&1)"
case "$r" in *"SKILL IN PLACE"*) bad "a failed download was put in place" ;; *) ok "a failed download is not put in place" ;; esac
for f in SKILL.md setup.md avatar.sh; do cmp -s "$REPO/skills/avatar-video/$f" ".claude/skills/avatar-video/$f" || bad "a failed update harmed $f"; done
want "the tool installs" "SETUP READY" "$($SH "$RUN/block-3.sh" 2>&1)"
want "the tool is not downloaded twice" "already here" "$(bash $A setup 2>&1)"
r="$(PATH=/usr/bin:/bin $SH "$RUN/block-4.sh" 2>&1)"; want "HeyGen registered without the claude command" "HEYGEN REGISTERED IN THE FOLDER" "$r"
want "a folder that has its own connections is left alone" "HEYGEN LATER" "$(PATH=/usr/bin:/bin $SH "$RUN/block-4.sh" 2>&1)"
FF="$ST/tools/ffmpeg"; [ -f "$FF" ] || FF="$ST/tools/ffmpeg.exe"; mk() { "$FF" -nostdin -loglevel error -y "$@"; }
mkdir -p "$HOME/סרטונים שלי" && cd "$HOME/סרטונים שלי"
mk -f lavfi -i testsrc2=s=1920x1080:r=60 -f lavfi -i "sine=f=300" -t 24 -vf transpose=1 -c:v libx264 -preset ultrafast -c:a aac "קליפ.mp4"
mk -f lavfi -i testsrc2=s=1280x720:r=30 -f lavfi -i "sine=f=300" -t 16 -vf format=yuv420p10le -c:v libx265 -preset ultrafast -x265-params "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc" -color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc -tag:v hvc1 -c:a aac hdr.mov
mk -f lavfi -i testsrc2=s=640x360:r=30 -f lavfi -i anullsrc -t 16 -c:v libx264 -preset ultrafast -c:a aac silent.mp4
mk -f lavfi -i testsrc2=s=640x360:r=30 -t 16 -c:v libx264 -preset ultrafast mute.mp4
mk -f lavfi -i testsrc2=s=640x360:r=30 -f lavfi -i sine -t 6 -c:v libx264 -preset ultrafast -c:a aac short.mp4
mk -f lavfi -i "sine=f=300" -t 20 -c:a aac voice.m4a
V="$PWD"; [ "$(uname -s)" = Darwin ] || V="$(cygpath -w "$PWD")"; S=/; [ "$V" = "$PWD" ] || S='\'; cd "$SYS"
r="$(bash $A footage "$V${S}קליפ.mp4" 2>&1)"; echo "$r" > "$RUN/footage.txt"; want "a standing clip, by its computer path" "FOOTAGE READY 24 seconds, 1080x1920" "$r"
[ -s "$ST/sheet.jpg" ] && [ -s "$ST/voice-sample.wav" ] && ok "a picture sheet and a voice sample" || bad "sheet or sample missing"
r="$(bash $A footage "$V${S}hdr.mov" 2>&1)"; want "an HDR phone clip" "HDR" "$r"; want "an HDR phone clip is ready" "FOOTAGE READY" "$r"
"$FF" -hide_banner -i "$ST/footage.mp4" 2>&1 | grep -q 'h264.*bt709' && ok "HDR became ordinary colour" || bad "HDR colours: $("$FF" -hide_banner -i "$ST/footage.mp4" 2>&1 | grep Video)"
want "a clip that does not look right is forgotten" "CLIP REJECTED" "$(bash $A reject 2>&1)"
want "silence is refused" "NO VOICE" "$(bash $A footage "$V${S}silent.mp4" 2>&1)"
want "no sound is refused" "NO SOUND" "$(bash $A footage "$V${S}mute.mp4" 2>&1)"
want "a short clip is refused" "TOO SHORT" "$(bash $A footage "$V${S}short.mp4" 2>&1)"
want "a refused clip leaves nothing behind" "footage: no" "$(bash $A status 2>&1)"
want "a missing file is said" "NO FILE" "$(bash $A footage "$V${S}nope.mp4" 2>&1)"
want "a phone voice memo" "SAMPLE READY" "$(bash $A sample "$V${S}voice.m4a" 2>&1)"
rm -f "$ST/voice-sample.wav"; mkdir "$ST/voice-sample.wav"; want "a file that cannot be replaced is said" "could not be replaced" "$(bash $A footage "$V${S}hdr.mov" 2>&1)"; mv "$ST/voice-sample.wav" "$RUN/locked"
bash $A footage "$V${S}hdr.mov" > /dev/null 2>&1; cp "$ST/voice-sample.wav" "$RUN/keep.wav"; want "a short recording is refused" "TOO SHORT" "$(bash $A sample "$V${S}short.mp4" 2>&1)"
cmp -s "$RUN/keep.wav" "$ST/voice-sample.wav" && ok "and the good sample is kept" || bad "the good sample was replaced"
r="$(bash $A key 2>&1)"; want "the key file" "KEY FILE OPEN" "$r"; K="$HOME/MAKERS-private/cartesia-key.txt"; [ -f "$K" ] && ok "the key file is beside the system" || bad "no key file at $K"
want "an empty key file is said" "NO KEY" "$(bash $A check 2>&1)"
printf 'Paste here:\r\n\r\nsk_car_notARealKey123\r\n' > "$K"; r="$(bash $A check 2>&1)"; want "a wrong key is refused by Cartesia" "KEY REFUSED" "$r"
grep -q sk_car_ "$K" && bad "the refused key stayed in the file" || ok "a refused key is taken out of the file"
case "$r" in *notARealKey*) bad "the key was printed" ;; *) ok "the key is never printed" ;; esac
want "no voice yet is said" "NO VOICE" "$(printf 'שלום' > "$ST/t.txt"; bash $A say "$ST/t.txt" one 2>&1)"
bash $A set LOOK_ID look_1 > /dev/null; bash $A set LOOK_ID look_2 > /dev/null; want "what was built is remembered" "LOOK_ID: look_2" "$(bash $A status 2>&1)"
want "the size of a file" "SIZE " "$(bash $A size footage.mp4 2>&1)"
echo 'content-type: video/mp4' > "$ST/headers.txt"; want "footage goes only to a storage host" "UNKNOWN ADDRESS" "$(bash $A put footage.mp4 'https://example.com/x?a=.amazonaws.com' headers.txt 2>&1)"
for u in 'https://example.com#.amazonaws.com/x' 'https://a.amazonaws.com@example.com/x'; do want "a disguised address is refused" "UNKNOWN ADDRESS" "$(bash $A put footage.mp4 "$u" headers.txt 2>&1)"; done
want "a refused upload is said" "refused" "$(bash $A put footage.mp4 'https://makers-no-such-bucket-23122026.s3.amazonaws.com/x' headers.txt 2>&1)"
PY="$(command -v python3 || command -v python)"; ( cd "$ST" && exec "$PY" -m http.server 8931 --bind 127.0.0.1 > /dev/null 2>&1 ) & SRV=$!; sleep 3; U=http://127.0.0.1:8931/footage.mp4
want "a finished video is downloaded and checked" "VIDEO READY 16 seconds" "$(bash $A fetch $U 2026-12-23-first voice-sample.wav 2>&1)"
want "a finished video is never overwritten" "ALREADY THERE" "$(bash $A fetch $U 2026-12-23-first voice-sample.wav 2>&1)"
want "a sound file is not a video" "not a video" "$(bash $A fetch http://127.0.0.1:8931/voice-sample.wav sound voice-sample.wav 2>&1)"
want "a finished video is remembered" "finished video: yes" "$(bash $A status 2>&1)"
want "the figure can be built again" "AVATAR FORGOTTEN" "$(bash $A forget-avatar 2>&1)"; bash $A status | grep -q 'LOOK_ID: $' && ok "its id is gone" || bad "its id stayed"
bash $A set VOICE_ID v_test > /dev/null; want "a voice that cannot be deleted is said" "NO KEY" "$(bash $A remove-voice 2>&1)"; want "and it is not forgotten" "VOICE_ID: v_test" "$(bash $A status 2>&1)"; bash $A set VOICE_ID "" > /dev/null
want "the key is removed at the end" "VOICE AND KEY REMOVED" "$(bash $A remove-voice 2>&1)"; [ -e "$K" ] && bad "the key file stayed" || ok "the key file is gone"
want "an expired video address is said" "did not download" "$(bash $A fetch http://127.0.0.1:8931/gone.mp4 other voice-sample.wav 2>&1)"
kill $SRV 2>/dev/null
want "a take opens" "OPENED" "$(bash $A play voice-sample.wav 2>&1)"
echo "NOT TESTED HERE: a real Cartesia voice, everything inside HeyGen, the windows that open for the owner, and a person's own Windows computer" | tee -a "$OUT"
echo "RESULT $pass passed, $fail failed" | tee -a "$OUT"; [ $fail = 0 ]

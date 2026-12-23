#!/bin/bash
# The avatar studio: one filmed clip becomes a voice (Cartesia) and footage for a HeyGen avatar,
# and every new script becomes a spoken take. Bash and curl only, plus one ffmpeg file, on Mac and in
# Git Bash on Windows. Every command ends with one plain result line the agent reads.
#   setup                    the studio folder and ffmpeg
#   key                      creates the private key file and opens it for the owner to paste into
#   check                    does the key work
#   footage FILE             checks the clip, makes footage.mp4, voice-sample.wav and sheet.jpg
#   reject                   the clip did not look right: forgets it, so it is not used later
#   sample FILE              a separate voice recording becomes voice-sample.wav
#   clone NAME [LANG]        builds the voice from voice-sample.wav (LANG is he unless given)
#   say SCRIPT NAME [LANG]   two spoken takes of a script file
#   size FILE                exact size in bytes of a studio file, HeyGen asks for it
#   put FILE URL HEADERS     uploads a studio file to the address HeyGen gave
#   fetch URL NAME TAKE      downloads the finished video into videos/ and checks it against the take
#   play FILE                opens a file for the owner
#   set KEY VALUE / status   what is already built
#   forget-avatar            before building the figure again
#   remove-voice             deletes the voice at Cartesia, and then the key file
# Files are given with their full path, or by their name inside the studio folder.
set -u
STUDIO="${AVATAR_STUDIO:-$HOME/avatar-studio}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SYSTEM="$(cd "$HERE/../../.." && pwd)"
PRIVATE="${AVATAR_PRIVATE:-$(dirname "$SYSTEM")/MAKERS-private}"
KEYFILE="$PRIVATE/cartesia-key.txt"; KEYTEXT="Paste the Cartesia key on the next line, save, and close:"; STATE="$STUDIO/avatar.txt"
API=https://api.cartesia.ai; VER="Cartesia-Version: 2026-08-14"; MODEL="${CARTESIA_MODEL:-sonic-3.6}"
mkdir -p "$STUDIO/tools" "$STUDIO/takes" "$STUDIO/videos" && cd "$STUDIO" || { echo "PROBLEM cannot create $STUDIO"; exit 1; }
WIN=no; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=yes ;; esac
stop() { echo "PROBLEM $*"; exit 1; }
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | cut -d' ' -f1; }
bytes() { wc -c < "$1" | tr -d ' '; }

find_ffmpeg() {
  FF=""; local f
  for f in "$STUDIO/tools/ffmpeg" "$STUDIO/tools/ffmpeg.exe" \
    "$HOME"/reel-studio/.venv/lib/python*/site-packages/imageio_ffmpeg/binaries/ffmpeg-* \
    "$HOME"/reel-studio/.venv/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-*; do
    [ -f "$f" ] && "$f" -version >/dev/null 2>&1 && { FF="$f"; return 0; }
  done
  return 1
}
keep() { mv "$1" "$2" && [ -f "$2" ] || stop "$2 could not be replaced, close it if it is open and run again"; }
good_name() { case "$1" in *[!A-Za-z0-9_-]*) stop "the name takes English letters, digits and hyphens only" ;; esac; }
need_ffmpeg() { find_ffmpeg || stop "ffmpeg is missing, run setup first"; }
info() { "$FF" -hide_banner -i "$1" 2>&1 < /dev/null; }
seconds() { info "$1" | sed -n 's/.*Duration: \([0-9]*\):\([0-9]*\):\([0-9]*\).*/\1 \2 \3/p' | head -1 | awk '{print $1*3600+$2*60+$3}'; }
shape() { info "$1" | grep 'Video:' | grep -oE '[0-9]{3,4}x[0-9]{3,4}' | head -1; }
sheet() { "$FF" -nostdin -loglevel error -y -i "$1" -vf "fps=8/$2,scale=270:-2,tile=4x2" -frames:v 1 "$3"; }
# the owner may hand over C:\... on Windows
real() { if [ $WIN = yes ]; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
load_key() {
  KEY="$(tr -d '\r\000' < "$KEYFILE" 2>/dev/null | grep -oE 'sk_car_[A-Za-z0-9_-]+' | tail -1)"
  [ -n "$KEY" ] || stop "NO KEY in the private file"
}
# the key travels in a config on stdin, so it never shows in the list of running programs
call() { printf 'header = "Authorization: Bearer %s"\nheader = "%s"\n' "$KEY" "$VER" | curl -sS -K - "$@"; }
# leaves the answer in $code. A voice that is already gone counts as deleted
del_voice() { code="$(call -m 60 -X DELETE -o reply.txt -w '%{http_code}' "$API/voices/$1")"; case "$code" in 200|204|404) return 0 ;; esac; return 1; }
why() {
  case "$1" in
    ""|000) echo "PROBLEM no internet connection, or Cartesia cannot be reached" ;;
    401|403) echo "PROBLEM KEY REFUSED ($1): $(head -c 300 "$2" 2>/dev/null)" ;;
    402|429) echo "PROBLEM PLAN OR CREDITS ($1): $(head -c 300 "$2" 2>/dev/null)" ;;
    *) echo "PROBLEM Cartesia answered $1: $(head -c 300 "$2" 2>/dev/null)" ;;
  esac
}
put_state() { # an empty value forgets it
  touch "$STATE" && { grep -v "^$1=" "$STATE"; [ -z "$2" ] || printf '%s=%s\n' "$1" "$2"; } > "$STATE.new"; mv "$STATE.new" "$STATE" && [ "$(get_state "$1")" = "$2" ] || stop "$1 could not be saved in $STATE"
}
get_state() { sed -n "s/^$1=//p" "$STATE" 2>/dev/null | tail -1; }

make_sample() { # the input, the second to start from. It leaves sample.part.wav, and the caller keeps it once all is well
  "$FF" -nostdin -loglevel error -y -ss "$2" -i "$1" -t 58 -vn -ac 1 -ar 44100 -c:a pcm_s16le sample.part.wav || stop "the sound could not be read from this file"
  local s v; s="$(seconds sample.part.wav)"; [ "${s:-0}" -ge 10 ] || stop "TOO SHORT only ${s:-0} seconds of sound, at least 10 are needed"
  v="$("$FF" -nostdin -hide_banner -i sample.part.wav -af volumedetect -f null - 2>&1 | sed -n 's/.*mean_volume: \(-*[0-9]*\).*/\1/p')"
  [ "${v:--99}" -ge -45 ] || stop "NO VOICE the sound is almost silent (${v:-?} dB)"
  echo "voice sample: $s seconds, average level $v dB"; [ "$v" -ge -33 ] || echo "NOTE the voice is quiet, the microphone was probably far away"
}

cmd="${1:-status}"; [ $# -gt 0 ] && shift
case "$cmd" in
setup)
  if find_ffmpeg; then echo "SETUP READY, ffmpeg was already here"; exit 0; fi
  case "$(uname -s) $(uname -m)" in
    "Darwin arm64") U="https://files.pythonhosted.org/packages/40/5c/f3d8a657d362cc93b81aab8feda487317da5b5d31c0e1fdfd5e986e55d17/imageio_ffmpeg-0.6.0-py3-none-macosx_11_0_arm64.whl"; S=b1ae3173414b5fc5f538a726c4e48ea97edc0d2cdc11f103afee655c463fa742; O=tools/ffmpeg ;;
    "Darwin x86_64") U="https://files.pythonhosted.org/packages/da/58/87ef68ac83f4c7690961bce288fd8e382bc5f1513860fc7f90a9c1c1c6bf/imageio_ffmpeg-0.6.0-py3-none-macosx_10_9_intel.macosx_10_9_x86_64.whl"; S=9d2baaf867088508d4a3458e61eeb30e945c4ad8016025545f66c4b5aaef0a61; O=tools/ffmpeg ;;
    MINGW*|MSYS*|CYGWIN*) U="https://files.pythonhosted.org/packages/2c/c6/fa760e12a2483469e2bf5058c5faff664acf66cadb4df2ad6205b016a73d/imageio_ffmpeg-0.6.0-py3-none-win_amd64.whl"; S=02fa47c83703c37df6bfe4896aab339013f62bf02c5ebf2dce6da56af04ffc0a; O=tools/ffmpeg.exe ;;
    *) stop "this computer is not a Mac or Windows" ;;
  esac
  curl -fsSL "$U" > tools/ff.zip || stop "the download did not go through"
  [ "$(sha tools/ff.zip)" = "$S" ] || { rm -f tools/ff.zip; stop "the downloaded file does not match its fingerprint"; }
  mkdir -p tools/ff
  if command -v unzip >/dev/null 2>&1; then unzip -oq tools/ff.zip -d tools/ff
  else powershell -NoProfile -Command "Expand-Archive -Force tools/ff.zip tools/ff"; fi || stop "the file could not be opened"
  mv tools/ff/imageio_ffmpeg/binaries/ffmpeg-* "$O" && chmod +x "$O"; rm -rf "$STUDIO/tools/ff" "$STUDIO/tools/ff.zip"
  find_ffmpeg && echo "SETUP READY" || stop "ffmpeg does not run on this computer" ;;
key)
  mkdir -p "$PRIVATE"
  [ -s "$KEYFILE" ] || printf '%s\n\n' "$KEYTEXT" > "$KEYFILE"
  chmod 600 "$KEYFILE" 2>/dev/null
  if [ -z "${AVATAR_QUIET:-}" ]; then if [ $WIN = yes ]; then notepad.exe "$(cygpath -w "$KEYFILE")" > /dev/null 2>&1 & else open -e "$KEYFILE"; fi; fi
  echo "KEY FILE OPEN $KEYFILE" ;;
check)
  load_key; code="$(call -m 30 -o reply.txt -w '%{http_code}' "$API/voices?limit=1")"
  [ "$code" = 200 ] && { echo "KEY WORKS"; exit 0; }
  # a refused key is taken out, so the next one is pasted into a clean file
  case "$code" in 401|403) true ;; *) false ;; esac && printf '%s\n\n' "$KEYTEXT" > "$KEYFILE"
  why "$code" reply.txt; exit 1 ;;
footage)
  need_ffmpeg; IN="$(real "${1:?file}")"; [ -f "$IN" ] || stop "NO FILE at $IN"
  I="$(info "$IN")"; D="$(seconds "$IN")"; [ "${D:-0}" -gt 0 ] || stop "NOT A VIDEO this file could not be read"
  echo "$I" | grep -q 'Video:' || stop "NOT A VIDEO there is only sound in this file"
  echo "$I" | grep -q 'Audio:' || stop "NO SOUND there is no sound in this file"
  [ "$D" -ge 15 ] || stop "TOO SHORT $D seconds, HeyGen needs at least 15 and asks for about 2 minutes"
  [ "$D" -le 600 ] || stop "TOO LONG $D seconds, HeyGen takes up to 600"
  [ "$D" -ge 90 ] || echo "NOTE only $D seconds, about 2 minutes gives a better avatar"
  RATE=$((1450000 / D)); [ $RATE -gt 10000 ] && RATE=10000
  VF="fps=30,scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"
  # phones film in HDR, which looks washed out elsewhere: bring it to ordinary colour first
  if echo "$I" | grep 'Video:' | grep -qE 'arib-std-b67|smpte2084'; then
    echo "NOTE the clip was filmed in HDR, its colours are being converted"
    VF="$VF,zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv"
  fi
  "$FF" -nostdin -loglevel error -y -hwaccel auto -i "$IN" -map 0:v:0 -map 0:a:0 -vf "$VF,format=yuv420p" -c:v libx264 -preset veryfast -crf 19 \
    -maxrate ${RATE}k -bufsize $((RATE*2))k -c:a aac -b:a 160k -ac 1 -map_metadata -1 -movflags +faststart footage.part.mp4 || stop "the clip could not be converted"
  [ "$(bytes footage.part.mp4)" -le 209715200 ] || stop "TOO BIG the clip is over 200 MB also after converting"
  START=3; [ "$D" -lt 30 ] && START=0
  make_sample "$IN" $START
  sheet footage.part.mp4 "$D" sheet.jpg || stop "the picture sheet was not made"
  keep sample.part.wav voice-sample.wav; keep footage.part.mp4 footage.mp4; put_state FOOTAGE_ASSET ""
  echo "FOOTAGE READY $D seconds, $(shape footage.mp4), $(bytes footage.mp4) bytes, look at $STUDIO/sheet.jpg" ;;
sample)
  need_ffmpeg; IN="$(real "${1:?file}")"; [ -f "$IN" ] || stop "NO FILE at $IN"; make_sample "$IN" 0; keep sample.part.wav voice-sample.wav; echo "SAMPLE READY" ;;
clone)
  NAME="${1:?name}"; L="${2:-he}"; [ -f voice-sample.wav ] || stop "NO SAMPLE yet, run footage or sample first"
  OLD="$(get_state VOICE_ID)"; [ -z "$OLD" ] || [ "${AGAIN:-}" = yes ] || { echo "VOICE READY $OLD, already built"; exit 0; }
  load_key; printf '%s' "$NAME" > name.txt; code="$(call -m 120 -o reply.txt -w '%{http_code}' "$API/voices/clone" -F "clip=@voice-sample.wav;type=audio/wav" -F "name=<name.txt" --form-string "language=$L")"
  [ "$code" = 200 ] || { why "$code" reply.txt; exit 1; }
  ID="$(grep -oE '"id": *"[^"]+"' reply.txt | head -1 | sed 's/.*"\([^"]*\)"$/\1/')"; [ -n "$ID" ] || stop "no voice came back"
  put_state VOICE_ID "$ID"; put_state LANG "$L"
  [ -z "$OLD" ] || [ "$OLD" = "$ID" ] || del_voice "$OLD" || echo "NOTE the earlier voice is still at Cartesia, the owner can delete it there"
  echo "VOICE READY $ID" ;;
say)
  SC="$(real "${1:?script}")"; N="${2:?name}"; [ -f "$SC" ] || stop "NO FILE at $SC"
  good_name "$N"
  ID="$(get_state VOICE_ID)"; [ -n "$ID" ] || stop "NO VOICE yet, run clone first"; L="${3:-$(get_state LANG)}"; load_key; need_ffmpeg
  # one paragraph: a new line would break the melody. Quotes and backslashes are escaped for JSON.
  T="$(tr '\r\n\t' '   ' < "$SC" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/   */ /g' -e 's/^ *//' -e 's/ *$//')"
  T="${T#$'\xEF\xBB\xBF'}"; [ -n "$T" ] || stop "the script file is empty"
  printf '{"model_id":"%s","transcript":"%s","voice":{"mode":"id","id":"%s"},"language":"%s","output_format":{"container":"wav","encoding":"pcm_s16le","sample_rate":44100},"generation_config":{"speed":%s}}' \
    "$MODEL" "$T" "$ID" "${L:-he}" "${SPEED:-1.0}" > say.json
  # the same words again: a take that came out is kept, and only the missing one is made
  cmp -s say.json "takes/$N.json" || { rm -f "takes/$N-1.wav" "takes/$N-2.wav"; cp say.json "takes/$N.json"; }
  one() { [ -s "takes/$N-$1.wav" ] && { cp "takes/$N-$1.wav" "takes/$N-$1.part"; printf 200 > "takes/$N-$1.code"; return; }; call -m 180 -o "takes/$N-$1.part" -w '%{http_code}' "$API/tts/bytes" -H "Content-Type: application/json" --data-binary @say.json > "takes/$N-$1.code"; }
  one 1 & one 2 & wait
  good=0
  for i in 1 2; do code="$(cat "takes/$N-$i.code")"; rm -f "takes/$N-$i.code"
    if [ "$code" = 200 ] && [ "$(head -c 4 "takes/$N-$i.part" | tr -d '\000')" = RIFF ]; then mv "takes/$N-$i.part" "takes/$N-$i.wav"; good=$((good+1)); s="$(seconds "takes/$N-$i.wav")"
      echo "take $i: $s seconds, $STUDIO/takes/$N-$i.wav"; [ "$s" -lt 58 ] || echo "NOTE take $i is about a minute or more, the free HeyGen plan stops at one minute"
    else why "$code" "takes/$N-$i.part"; rm -f "takes/$N-$i.part"; fi; done
  [ $good -gt 0 ] && echo "TAKES READY $good" || exit 1 ;;
size) [ -f "${1:?file}" ] || stop "NO FILE $1 in the studio"; echo "SIZE $(bytes "$1")" ;;
put)
  F="${1:?file}"; URL="${2:?url}"; H="${3:?headers file}"; [ -f "$F" ] || stop "NO FILE $F in the studio"; [ -f "$H" ] || stop "NO HEADERS file $H in the studio"
  case "$URL" in https://*) ;; *) stop "the upload address must start with https" ;; esac
  HOST="${URL#https://}"; HOST="${HOST%%[/?#]*}"; case "$HOST" in *[!A-Za-z0-9.-]*) stop "UNKNOWN ADDRESS $HOST" ;; esac
  case "$HOST" in *.amazonaws.com|*.heygen.com|*.heygen.ai|*.googleapis.com|*.cloudflarestorage.com) ;; *) stop "UNKNOWN ADDRESS $HOST is not where HeyGen stores uploads" ;; esac
  A=(-X PUT); while IFS= read -r l || [ -n "$l" ]; do l="${l%$'\r'}"; [ -n "$l" ] && A+=(-H "$l"); done < "$H"
  code="$(curl -sS -m 900 -o reply.txt -w '%{http_code}' "${A[@]}" --upload-file "$F" "$URL")"
  case "$code" in 200|201|204) echo "UPLOADED $F $(bytes "$F") bytes" ;; *) stop "the upload was refused ($code): $(head -c 300 reply.txt)" ;; esac ;;
fetch)
  need_ffmpeg; URL="${1:?url}"; N="${2:?name}"; TAKE="$(real "${3:?take}")"; good_name "$N"; OUT="$STUDIO/videos/$N.mp4"
  [ -f "$TAKE" ] || stop "NO FILE at $TAKE"; [ -e "$OUT" ] && stop "ALREADY THERE $OUT, choose another name"
  rm -f result-sheet.jpg; curl -fsSL -m 900 "$URL" > check.mp4 || stop "the video did not download"
  I="$(info check.mp4)"; V="$(seconds check.mp4)"; W="$(seconds "$TAKE")"
  [ "${V:-0}" -gt 0 ] && echo "$I" | grep -q 'Video:' || stop "the downloaded file is not a video"
  echo "$I" | grep -q 'Audio:' || stop "NO SOUND in the finished video"
  sheet check.mp4 "$V" result-sheet.jpg && [ -s result-sheet.jpg ] || stop "the finished video could not be opened"; S="$(shape check.mp4)"
  mv check.mp4 "$OUT" || stop "the video could not be saved at $OUT"
  put_state VIDEO_ID ""
  X=$((V-W)); [ ${X#-} -le 2 ] || echo "NOTE the video is $V seconds and the voice is $W"
  echo "VIDEO READY $V seconds, $S, $OUT, look at $STUDIO/result-sheet.jpg" ;;
play)
  F="$(real "${1:?file}")"; case "$F" in /*) ;; *) F="$STUDIO/$F" ;; esac; [ -f "$F" ] || stop "NO FILE $F"
  # QuickTime and not the default player, which would copy every take into the owner's music library
  if [ -z "${AVATAR_QUIET:-}" ]; then if [ $WIN = yes ]; then explorer.exe "$(cygpath -w "$F")"; else open -a "QuickTime Player" "$F"; fi; fi; echo "OPENED $F" ;;
set) case "${1:-}" in GROUP_ID|LOOK_ID|VOICE_ID|CONSENT|FOOTAGE_ASSET|ORIENTATION|ENGINE|VIDEO_ID) put_state "$1" "${2-}" && echo "SAVED $1" ;; *) stop "unknown name ${1:-}" ;; esac ;;
reject) rm -f footage.mp4 voice-sample.wav sheet.jpg; put_state FOOTAGE_ASSET ""; echo "CLIP REJECTED, waiting for a new one" ;;
forget-avatar) for k in GROUP_ID LOOK_ID CONSENT ENGINE FOOTAGE_ASSET; do put_state $k ""; done; echo "AVATAR FORGOTTEN, the voice and the clip are kept" ;;
remove-voice)
  ID="$(get_state VOICE_ID)"
  if [ -n "$ID" ]; then load_key; del_voice "$ID" || { why "$code" reply.txt; exit 1; }; put_state VOICE_ID ""; fi
  rm -f "$KEYFILE"; [ ! -e "$KEYFILE" ] || stop "the key file could not be deleted: $KEYFILE"; echo "VOICE AND KEY REMOVED" ;;
status)
  find_ffmpeg && echo "tools: yes" || echo "tools: no"
  grep -q sk_car_ "$KEYFILE" 2>/dev/null && echo "key: yes" || echo "key: no"
  [ -f footage.mp4 ] && echo "footage: yes" || echo "footage: no"
  ls videos/*.mp4 >/dev/null 2>&1 && echo "finished video: yes" || echo "finished video: no"
  for k in VOICE_ID LANG FOOTAGE_ASSET GROUP_ID LOOK_ID CONSENT ENGINE ORIENTATION VIDEO_ID; do echo "$k: $(get_state $k)"; done; echo "STATUS DONE" ;;
*) stop "unknown command $cmd" ;;
esac

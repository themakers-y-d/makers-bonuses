#!/usr/bin/env bash
# The training gift, from the database step to the phone step, end to end. EDITION=makers (the default) is
# training/INSTALL-makers.md, EDITION=open is training/INSTALL.md, which has no second-look step, so its numbers from
# Vercel on are one lower; the step names printed here are the ones of the makers edition. It runs against a REAL Supabase stack started
# inside the CI runner (supabase start, on Docker), with the app built and served the way Vercel would. Free, gone when
# the job ends, and nothing of the owner's: no account, no real key.
# Same rule as ci.sh: the guide's own ```bash blocks run verbatim, only their <placeholders> are filled. What the runner
# does not have is stood in, never the block: the Mac clipboard by a file, and the Vercel CLI by a recorder that keeps
# what `env add` was given and runs `next build` for `deploy`. The dashboard clicks are done through the same admin API.
# Linux runner only (Docker, sudo). Usage: bash .github/training/e2e.sh <repo checkout> "<empty folder>"
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "runs only on a GitHub runner: it changes /etc/hosts and sysctl"; exit 2; }
REPO="$(cd "${1:?repo checkout}" && pwd)"; BASE="${2:?empty folder}"; mkdir -p "$BASE"; BASE="$(cd "$BASE" && pwd)"
HERE="$REPO/.github/training"
REAL_HOME="$HOME"; export HOME="$BASE/בית עם רווח"; EDITION="${EDITION:-makers}"
case "$EDITION" in
  makers) GUIDE=INSTALL-makers.md; V="$HOME/Documents/MAKERS"; T="$V/3-work/now/training"; APP="$HOME/Documents/MAKERS-code/training"; START=makers-training-install; S7=7; S8=8 ;;
  open) GUIDE=INSTALL.md; V="$HOME/Documents/עבודה"; T="$HOME/makers-training"; APP="$T/app"; START="בדיקה עצמית"; S7=6; S8=7 ;;
  *) echo "EDITION is makers or open"; exit 2 ;;
esac
export LANG=C.UTF-8 LC_ALL=C.UTF-8 PGCLIENTENCODING=UTF8
REF=e2elocaltrainingstack; SB_HOST="$REF.supabase.co"          # a made-up project id; resolves to this runner only
OWNER_EMAIL=owner@example.com; OWNER_PW="e2e-$(openssl rand -hex 12)"
OTHER_EMAIL=other@example.com; OTHER_PW="e2e-$(openssl rand -hex 12)"
APP_URL=http://localhost:3000; LOG="$BASE/log.txt"; : > "$LOG"; PASSED=0; SERVER=""; PROXY=""; SBDIR=""
UNCOVERED="לא נבדק כאן: מסכי Supabase ו-Vercel עצמם, מפתח של פרויקט אמיתי, ההעתקה ללוח בפועל, טלפון אמיתי, הגונג, קוד מהמייל"
redact() { sed -E 's#sb_(publishable|secret)_[A-Za-z0-9_-]+#sb_\1_<key>#g; s#eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+#<jwt>#g'; }
cleanup() {
  [ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null; [ -n "$PROXY" ] && kill "$PROXY" 2>/dev/null
  [ -n "$SBDIR" ] && HOME="$REAL_HOME" supabase stop --no-backup --workdir "$SBDIR" >/dev/null 2>&1
}
trap cleanup EXIT
fail() { echo "e2e FAIL: $*" | redact; echo "--- last log lines"; tail -40 "$LOG" | redact; echo "$UNCOVERED"; exit 1; }
ok() { PASSED=$((PASSED+1)); echo "ok $PASSED: $*" | redact | tee -a "$LOG"; }

# ── in the background: the local Supabase stack, and Chromium for the owner's hands ──
SBDIR="$(mktemp -d /tmp/training-e2e-sb.XXXXXX)"
(
  cd "$SBDIR" && HOME="$REAL_HOME" supabase init </dev/null || exit 1
  C=supabase/config.toml
  # Step 5.3, "Allow new users to sign up" off: in a local stack that switch is [auth] enable_signup.
  awk '/^\[/ { sec = $0 }
    sec ~ /^\[(realtime|studio|inbucket|local_smtp|edge_runtime|analytics)\]$/ && /^enabled = true/ { sub(/true/, "false") }
    sec == "[auth]" && /^enable_signup = true/ { sub(/true/, "false") } { print }' "$C" > "$C.new" && mv "$C.new" "$C"
  HOME="$REAL_HOME" supabase start
) > "$BASE/supabase.log" 2>&1 & SBJOB=$!
PW="$BASE/playwright"; export PLAYWRIGHT_BROWSERS_PATH="$PW/browsers"
( mkdir -p "$PW" && cd "$PW" && npm init -y >/dev/null && npm i -s --no-audit --no-fund playwright@1.65.2 \
  && ./node_modules/.bin/playwright install --with-deps chromium ) > "$BASE/playwright.log" 2>&1 & PWJOB=$!

# ── steps 0 to 3, the parts this needs: the copy of the code, the packages, the program ──
mkdir -p "$V"
if [ "$EDITION" = makers ]; then
  mkdir -p "$V/2-makers/morty" "$V/4-learned" "$V/1-me" "$V/3-work/now"
  for f in CLAUDE.md 2-makers/morty/morty.md 4-learned/state.md tools.md; do echo "# seed" > "$V/$f"; done
fi
git -C "$REPO" branch -f ci-under-test HEAD >/dev/null && git clone -q --bare "$REPO" "$BASE/kit.git" && git -C "$BASE/kit.git" symbolic-ref HEAD refs/heads/ci-under-test
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$BASE/kit.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/themakers-y-d/makers-bonuses.git"
B="$BASE/blocks"; mkdir -p "$B"
awk -v out="$B" '
  /^## שלב [0-9]+\./ { split($0, a, " "); step = a[3]; sub(/\./, "", step); next }
  step != "" && /^```bash/ { n++; f = sprintf("%s/%02d-step%s.sh", out, n, step); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$REPO/training/$GUIDE"
block() { local f; f="$(grep -l -- "$2" "$B"/*-step"$1".sh | head -1)"; [ -n "$f" ] || fail "step $1 has no block with: $2"; echo "$f"; }
fill() {
  local f="$1"; shift
  while [ $# -gt 1 ]; do sed -i "s|$1|$2|g" "$f"; shift 2; done
  grep -qP '<[^>]*\p{Hebrew}[^>]*>' "$f" && fail "$(basename "$f"): a placeholder was left: $(grep -oP '<[^>]*\p{Hebrew}[^>]*>' "$f" | head -1)"
  return 0
}
run() { echo "=== $(basename "$1")" >> "$LOG"; ( cd "$V" && PATH="${2:+$2:}$PATH" bash "$1" ) 2>&1 | tee "$1.out" | redact >> "$LOG"; }
run "$(block 0 "$START")"
run "$(block 1 'cp -R')"
run "$(block 1 'npm ci')"
grep -q "^types ok" "$LOG" && ! grep -q "^FAIL " "$LOG" || fail "step 1: the tests did not pass"
cp "$HERE/profile.json" "$HERE/recipe.json" "$T/"
build() { node "$APP/scripts/build-plan.mjs" --profile "$T/profile.json" --recipe "$T/recipe.json" 2>&1 | tee -a "$LOG" | grep -q "^PLAN OK" || fail "the program was not built"; }
build; run "$(block 3 'program: first one')"
ok "steps 0-3: a tested copy of the app, and the owner's program in it"

# ── the stack, under the kind of name the owner's project has (the app's CSP allows https://*.supabase.co only) ──
wait "$SBJOB" || { tail -40 "$BASE/supabase.log" | redact; fail "supabase start"; }
eval "$(HOME="$REAL_HOME" supabase status -o env --workdir "$SBDIR" 2>/dev/null | grep -E '^[A-Z_]+=')"
SERVICE="${SERVICE_ROLE_KEY:-${SECRET_KEY:-}}"; PK="${PUBLISHABLE_KEY:-}"
[ -n "${API_URL:-}" ] && [ -n "$SERVICE" ] && [ -n "${DB_URL:-}" ] && [[ "$PK" == sb_publishable_* ]] || fail "supabase status did not print what is needed"
command -v psql >/dev/null && command -v jq >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq postgresql-client jq; } >/dev/null
sql() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 "$@"; }
val() { psql "$DB_URL" -X -A -t -v ON_ERROR_STOP=1 -c "$1"; }
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$SB_HOST" -addext "subjectAltName=DNS:$SB_HOST" -keyout "$BASE/tls.key" -out "$BASE/tls.crt" 2>/dev/null || fail "certificate"
echo "127.0.0.1 $SB_HOST" | sudo tee -a /etc/hosts >/dev/null && sudo sysctl -q -w net.ipv4.ip_unprivileged_port_start=443 || fail "local name for the stack"
node -e '
const [cert, key, up] = process.argv.slice(1); const fs = require("fs"), http = require("http"), u = new URL(up);
require("https").createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, (req, res) => {
  const p = http.request({ host: u.hostname, port: u.port, method: req.method, path: req.url,
    headers: { ...req.headers, host: u.host, "x-forwarded-proto": "https" } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on("error", (e) => { res.writeHead(502); res.end(String(e)); }); req.pipe(p);
}).listen(443, "127.0.0.1");' "$BASE/tls.crt" "$BASE/tls.key" "$API_URL" > "$BASE/proxy.log" 2>&1 & PROXY=$!
[ "$(curl -s --retry 10 --retry-delay 1 --retry-connrefused --cacert "$BASE/tls.crt" -o /dev/null -w '%{http_code}' "https://$SB_HOST/auth/v1/health" -H "apikey: $PK")" = 200 ] || fail "https://$SB_HOST does not reach the stack"

# ── step 5: the user, then the one paste ──
admin_user() {
  curl -s -X POST "$API_URL/auth/v1/admin/users" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" -H 'content-type: application/json' \
    -d "$(jq -n --arg e "$1" --arg p "$2" '{email: $e, password: $p, email_confirm: true}')" | jq -r '.id // empty'
}
[ -n "$(admin_user "$OWNER_EMAIL" "$OWNER_PW")" ] || fail "step 5.2: the owner's user"
CODE="$(curl -s -o "$BASE/signup.json" -w '%{http_code}' -X POST "$API_URL/auth/v1/signup" -H "apikey: $PK" -H 'content-type: application/json' -d '{"email":"stranger@example.com","password":"stranger-e2e-123456"}')"
[ "${CODE:0:1}" = 4 ] || fail "step 5.3: a sign-up was not refused (HTTP $CODE)"
SH5="$BASE/standin-clipboard"; CLIP="$BASE/clipboard.txt"; mkdir -p "$SH5"
printf '#!/bin/sh\n[ "$1" = -s ] && [ $# = 1 ] && { echo Darwin; exit 0; }\nexec /usr/bin/uname "$@"\n' > "$SH5/uname"
printf '#!/bin/sh\ncat > "%s"\n' "$CLIP" > "$SH5/pbcopy"; printf '#!/bin/sh\ncat "%s"\n' "$CLIP" > "$SH5/pbpaste"; chmod +x "$SH5"/*
F="$(block 5 0001_training.sql)"
# first with an address nobody has: the guide promises a plain sentence, and that running again does no harm
cp "$F" "$BASE/wrong.sh"; fill "$BASE/wrong.sh" '<המייל לכניסה>' nobody@example.com; run "$BASE/wrong.sh" "$SH5"
sql -c "$(cat "$CLIP")" > "$BASE/wrong.out" 2>&1 && fail "step 5: an unknown email was accepted"
grep -q "לא נמצא משתמש עם המייל" "$BASE/wrong.out" || fail "step 5: an unknown email gives no plain sentence: $(head -c 300 "$BASE/wrong.out")"
fill "$F" '<המייל לכניסה>' "$OWNER_EMAIL"; run "$F" "$SH5"
grep -qx "בהעתקה" "$F.out" || fail "step 5: the paste did not reach the clipboard"
for n in first second; do
  sql -c "$(cat "$CLIP")" > "$BASE/paste.out" 2>&1 || { tail -20 "$BASE/paste.out"; fail "step 5: the $n run of the paste"; }
  grep -q "$OWNER_EMAIL" "$BASE/paste.out" || fail "step 5: the $n run does not end with the owner's email"
done
ok "step 5: the paste runs as one query, ends with the owner's email, runs again safely, and an unknown email is said plainly"

# ── step 7: Vercel stood in, the three settings, the build ──
SH7="$BASE/standin-vercel"; VENV="$BASE/vercel.env"; REAL_NPX="$(command -v npx)"; mkdir -p "$SH7"; : > "$VENV"
cat > "$SH7/npx" <<EOF
#!/usr/bin/env bash
[ "\${1:-}" = vercel ] || exec "$REAL_NPX" "\$@"
shift
case "\$1 \${2:-}" in
  "link "*) mkdir -p .vercel && printf '{"projectId":"prj_1","orgId":"team_1","projectName":"%s"}' "\$4" > .vercel/project.json; echo "Linked" ;;
  "env add") v="\$(cat)"; printf '%s=%q\n' "\$3" "\$v" >> "$VENV" ;;
  "env ls") cut -d= -f1 "$VENV" | sed 's/\$/   Encrypted   Production/' ;;
  "deploy --prod") ( set -a; . "$VENV"; set +a; "$REAL_NPX" next build ) > "$BASE/build.log" 2>&1 && { tail -5 "$BASE/build.log"; echo "Aliased: $APP_URL"; } || { tail -30 "$BASE/build.log"; exit 1; } ;;
  *) echo "Vercel stand-in: not covered: \$*" >&2; exit 1 ;;
esac
EOF
chmod +x "$SH7/npx"
F="$(block "$S7" 'vercel link')"; fill "$F" '<השם שלו>' "דן" '<המייל של Vercel>' ci@example.com; run "$F" "$SH7"; [ -f "$APP/.vercel/project.json" ] && grep -Eq '^שם הפרויקט: training-app-[0-9a-f]{6}$' "$F.out" || fail "step 7: the app folder is not the one that was linked"
F="$(block "$S7" 'env add')"; fill "$F" '<מזהה הפרויקט>' "$REF" '<המייל לכניסה>' "$OWNER_EMAIL"; run "$F" "$SH7"
printf '%s=%q\n' NEXT_PUBLIC_SUPABASE_ANON_KEY "$PK" >> "$VENV"
F="$(block "$S7" 'env ls')"; run "$F" "$SH7"; [ "$(grep -c . "$F.out")" = 3 ] || fail "step 7: the check does not print three lines: $(cat "$F.out")"
serve() {
  [ -n "$SERVER" ] && { kill "$SERVER"; wait "$SERVER" 2>/dev/null; }
  F="$(block "$S7" 'deploy --prod')"; run "$F" "$SH7"; grep -q "^Aliased: $APP_URL" "$F.out" || fail "step 7: next build failed"
  ( cd "$APP" && set -a && . "$VENV" && set +a && NODE_EXTRA_CA_CERTS="$BASE/tls.crt" exec ./node_modules/.bin/next start -p 3000 ) >> "$BASE/server.log" 2>&1 & SERVER=$!
  [ "$(curl -s --retry 30 --retry-delay 1 --retry-connrefused -o /dev/null -w '%{http_code}' "$APP_URL/login")" = 200 ] || { tail -30 "$BASE/server.log" | redact; fail "next start"; }
}
serve
ok "step 7: exactly the three settings, and the app builds and answers"
F="$(block "$S8" 'locked:')"; fill "$F" 'https://<הכתובת הקבועה>' "$APP_URL" '<מזהה הפרויקט>' "$REF"; run "$F"
grep -qx "login: 200" "$F.out" && grep -Eqx "locked: 30[27]" "$F.out" && grep -qx "preview: 404" "$F.out" && grep -qx "project: מחובר ל-$REF" "$F.out" || fail "step 8 prints: $(tr '\n' ' ' < "$F.out")"
ok "step 8: login 200, locked, no preview, connected to the project"

# ── step 9, the owner's hands, in Chromium with no sound ──
wait "$PWJOB" || { tail -30 "$BASE/playwright.log"; fail "playwright install"; }
hands() {
  PW_DIR="$PW" APP_URL="$APP_URL" SB_HOST="$SB_HOST" EMAIL="$2" PASSWORD="$3" PLAN="$APP/plan/plan.json" STATE="$BASE/state.json" PHASE="$1" \
    node "$HERE/e2e-browser.mjs" 2>&1 | redact | tee "$BASE/browser-$1.out" | tee -a "$LOG" | grep -v '^E2E-PASS' 
  while read -r line; do ok "${line#E2E-PASS }"; done < <(grep '^E2E-PASS ' "$BASE/browser-$1.out")
  grep -q "^E2E-DONE" "$BASE/browser-$1.out" || { tail -20 "$BASE/server.log" | redact; fail "$(grep -m1 '^E2E-FAIL' "$BASE/browser-$1.out")"; }
}
hands first "$OWNER_EMAIL" "$OWNER_PW"
[ "$(val "select count(*) from public.training_sets where done")" = 2 ] || fail "the database holds $(val "select count(*) from public.training_sets where done") done sets, not the 2 on the screen"
ok "the database holds the two sets that were marked"

# ── a change by Tamir: the program is built again and deployed, the marked sets stay ──
node -e 'const fs = require("fs"), f = process.argv[1], r = JSON.parse(fs.readFileSync(f)); r.days.forEach((d) => { d.name = d.name + " חדש"; }); fs.writeFileSync(f, JSON.stringify(r));' "$T/recipe.json"
build; ( cd "$APP" && git add plan/plan.json && git commit -qm "program: names" ); serve
hands second "$OWNER_EMAIL" "$OWNER_PW"
[ "$(val "select count(*) from public.training_sets where done")" = 2 ] || fail "a change in the program lost marked sets"
ok "after the change the two sets are still in the database"

# ── somebody else, with a user of the same project ──
[ -n "$(admin_user "$OTHER_EMAIL" "$OTHER_PW")" ] || fail "the second user"
hands other "$OTHER_EMAIL" "$OTHER_PW"
token() { curl -s -X POST "$API_URL/auth/v1/token?grant_type=password" -H "apikey: $PK" -H 'content-type: application/json' -d "$(jq -n --arg e "$1" --arg p "$2" '{email: $e, password: $p}')" | jq -r '.access_token // empty'; }
rest() { curl -s -o "$BASE/rest.json" -w '%{http_code}' "$API_URL/rest/v1/$1?select=*" -H "apikey: $PK" ${2:+-H "Authorization: Bearer $2"}; }
OT="$(token "$OWNER_EMAIL" "$OWNER_PW")"; IT="$(token "$OTHER_EMAIL" "$OTHER_PW")"; [ -n "$OT" ] && [ -n "$IT" ] || fail "could not sign in both users"
[ "$(rest training_sets "$OT")" = 200 ] && [ "$(jq length "$BASE/rest.json")" -ge 2 ] || fail "control: the owner does not see their own sets"
TABLES="$(val "select tablename from pg_tables where schemaname = 'public' and tablename like 'training\_%'")"; [ "$(printf '%s\n' "$TABLES" | grep -c .)" -ge 11 ] || fail "tables: $TABLES"
for t in $TABLES; do for who in "$IT" ""; do
  C="$(rest "$t" "$who")"; [ "$C" != 200 ] || [ "$(jq length "$BASE/rest.json")" = 0 ] || fail "$t is readable by somebody else (HTTP $C)"
done; done
clip() { curl -s -o /dev/null -w '%{http_code}' -X "$1" "$API_URL/storage/v1/object/$2" -H "apikey: $PK" -H "Authorization: Bearer $3" ${4:+-H "content-type: video/mp4" --data-binary "$4"}; }
[ "$(clip POST training-clips/e2e.mp4 "$OT" fake)" = 200 ] && [ "$(clip GET authenticated/training-clips/e2e.mp4 "$OT")" = 200 ] || fail "the owner cannot keep a clip"
[ "$(clip GET authenticated/training-clips/e2e.mp4 "$IT")" != 200 ] && [ "$(clip POST training-clips/other.mp4 "$IT" fake)" != 200 ] || fail "somebody else reaches the clips"
ok "another user of the same project, and nobody at all, read 0 of the rows this run wrote and no clip; the owner does (writes by a stranger are not tried here)"
echo "$UNCOVERED"; echo "e2e OK ($GUIDE): $PASSED checks"

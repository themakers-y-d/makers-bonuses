#!/usr/bin/env bash
# The open edition of the expenses gift (expenses/INSTALL.md, the /hotzaot page), steps 5 to 8, end to end, against a
# REAL Supabase stack started inside the CI runner (supabase start, on Docker), and the app built and served the way
# Vercel would. Free, deleted when the job ends, and nothing of the owner's: no Supabase or Vercel account, no real key
# (the local stack's keys are the fixed demo keys that `supabase status` prints).
#
# Same rule as ci.sh: the guide's own ```bash blocks run verbatim, each in a fresh shell, with only their <placeholders>
# filled in. Where a block calls something the runner does not have, only that thing is stood in, never the block:
#   the Mac clipboard (pbcopy / pbpaste, with `uname -s` answering Darwin) by a file, and the Vercel CLI (npx vercel)
#   by a recorder that keeps what `env add` was given, lists it for `env ls`, and runs `next build` for `deploy`.
# Where the guide hands the owner a dashboard, this script does that action the way the dashboard would, and the
# comment names the guide's sub-step. Steps 0, 2 and 3 run first, verbatim, so the app is where the guide puts it.
#
# Linux runner only (Docker, sudo). Usage: bash .github/expenses/e2e.sh <repo checkout> "<empty folder>"
# Ends with one line, "e2e: N מתוך N"; any failure exits 1 with the reason.
set -uo pipefail
REPO="$(cd "${1:?repo checkout}" && pwd)"; BASE="${2:?empty folder}"; mkdir -p "$BASE"; BASE="$(cd "$BASE" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
REAL_HOME="$HOME"; export HOME="$BASE/בית עם רווח"; mkdir -p "$HOME"
export LANG=C.UTF-8 LC_ALL=C.UTF-8 PGCLIENTENCODING=UTF8
PW_VERSION=1.65.2
REF=e2elocalhotzaotstack; SB_HOST="$REF.supabase.co"          # a made-up project id; resolves to this runner only
OWNER_EMAIL=owner@example.com; OWNER_PW="e2e-$(openssl rand -hex 12)"
INTRUDER_EMAIL=intruder@example.com; INTRUDER_PW="e2e-$(openssl rand -hex 12)"
APP_URL=http://localhost:3000
LOG="$BASE/log.txt"; : > "$LOG"; RESULT="$BASE/e2e-result.txt"; : > "$RESULT"
# What this job does not prove; printed at the end, pass or fail, so the output never reads as the whole install.
UNCOVERED="לא נבדק כאן: 5.1-5.3 (מסכי Supabase, אזור, Data API, Max rows), 5.5 בדשבורד עצמו (כאן רק ההגדרה המקבילה), 6.8-6.9 ו-6.11 (חשבון Vercel, התחברות, כתובות חזרה), אזור fra1, ההעתקה ללוח בפועל וענף הווינדוס של ההדבקות, 8.1 ו-8.3 (מסך הבית באייפון ותשלום Apple Pay אמיתי), פורמט הסכום שהאייפון שולח, אנדרואיד, אימות getClaims מול מפתחות חתימה אסימטריים של פרויקט חדש (הסטאק המקומי חותם אחרת)"
# Links with their key, and keys of any kind, never reach the printed output or the uploaded files.
redact() { sed -E 's#/api/capture/[A-Za-z0-9_-]{20,}#/api/capture/<key>#g; s#sb_(publishable|secret)_[A-Za-z0-9_-]+#sb_\1_<key>#g; s#eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+#<jwt>#g'; }
TOTAL=22; PASSED=0; SERVER=""; PROXY=""; SBDIR=""

cleanup() {
  for f in "$LOG" "$RESULT"; do redact < "$f" > "$f.r" && mv "$f.r" "$f"; done
  [ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null; [ -n "$PROXY" ] && kill "$PROXY" 2>/dev/null
  [ -n "$SBDIR" ] && HOME="$REAL_HOME" supabase stop --no-backup --workdir "$SBDIR" >/dev/null 2>&1
}
trap cleanup EXIT
fail() {
  echo "e2e FAIL: $*" | redact | tee -a "$RESULT"; echo "--- last log lines"; tail -40 "$LOG" | redact
  echo "$UNCOVERED" | tee -a "$RESULT"; echo "e2e: $PASSED מתוך $TOTAL" | tee -a "$RESULT"; exit 1
}
ok() { PASSED=$((PASSED+1)); echo "ok $PASSED/$TOTAL: $*" | redact | tee -a "$LOG" "$RESULT"; }
info() { echo "info: $*" | redact | tee -a "$LOG" "$RESULT"; }

# ── in the background while steps 0-3 run: the local Supabase stack, and Chromium for the owner's hands ─────────────
# A new, empty project, like the one the owner opens in step 5.1. Only the services the app uses run (Postgres, Auth,
# the Data API, and the gateway in front of them), so the job stays short.
SBDIR="$(mktemp -d /tmp/hotzaot-e2e-sb.XXXXXX)"
(
  cd "$SBDIR" && HOME="$REAL_HOME" supabase init </dev/null || exit 1
  C=supabase/config.toml
  # Step 5.5, the dashboard's Authentication, Sign In / Providers, "Allow new users to sign up" off: in a local
  # stack that switch is [auth] enable_signup (GOTRUE_DISABLE_SIGNUP).
  awk '
    /^\[/ { sec = $0 }
    sec ~ /^\[(realtime|studio|inbucket|local_smtp|storage|edge_runtime|analytics)\]$/ && /^enabled = true/ { sub(/true/, "false") }
    sec == "[auth]" && /^enable_signup = true/ { sub(/true/, "false") }
    { print }
  ' "$C" > "$C.new" && mv "$C.new" "$C"
  awk '/^\[/ { s = $0 } s == "[auth]" && /^enable_signup = false/ { f = 1 } END { exit !f }' "$C" || { echo "config: [auth] enable_signup not found"; exit 1; }
  HOME="$REAL_HOME" supabase start
) > "$BASE/supabase.log" 2>&1 & SBJOB=$!
PW="$BASE/playwright"; export PLAYWRIGHT_BROWSERS_PATH="$PW/browsers"
( mkdir -p "$PW" && cd "$PW" && npm init -y >/dev/null && npm i -s --no-audit --no-fund "playwright@$PW_VERSION" \
  && ./node_modules/.bin/playwright install --with-deps chromium ) > "$BASE/playwright.log" 2>&1 & PWJOB=$!

# ── the guide's blocks of steps 0, 2, 3, 5, 6 and 7, verbatim ───────────────────────────────────────────────────────
B="$BASE/blocks"; mkdir -p "$B"
awk -v out="$B" '
  /^## שלב [0-9]+\./ { split($0, a, " "); step = a[3]; sub(/\./, "", step); step += 0; on = 1; next }
  on && (step <= 3 || (step >= 5 && step <= 7)) && /^```bash/ { n++; f = sprintf("%s/%02d-step%s.sh", out, n, step); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$REPO/expenses/INSTALL.md"
ls "$B" | tee -a "$LOG"
for s in 5:2 6:3 7:1; do
  [ "$(ls "$B" | grep -c "step${s%%:*}\.sh$")" = "${s##*:}" ] || fail "INSTALL.md step ${s%%:*} no longer has ${s##*:} bash blocks; this script reads them by content, update it"
done
block() { grep -l -- "$2" "$B"/*-step"$1".sh | head -1; }    # the block of step $1 that contains $2
# Fills the owner's answers into the <placeholders>, the way Claude does; any <Hebrew placeholder> left = failure.
fill() {
  local f="$1"; shift
  while [ $# -gt 1 ]; do sed -i "s|$1|$2|g" "$f"; shift 2; done
  grep -q '<[^>]*[א-ת][^>]*>' "$f" && fail "$(basename "$f"): a placeholder was left unfilled: $(grep -o '<[^>]*[א-ת][^>]*>' "$f" | head -1)"
  return 0
}
run() { # run <block file> [stand-in dir]: a fresh shell in the owner's home, as Claude Code runs each block
  echo "=== $(basename "$1")" | tee -a "$LOG"
  ( cd "$HOME" && PATH="${2:+$2:}$PATH" bash "$1" ) 2>&1 | tee "$1.out" | redact | tee -a "$LOG"
}

# ── steps 0, 2, 3: the code folder, the kit, the owner's copy of the code, the tests ───────────────────────────────
# Step 2 clones from GitHub; here the clone comes from this checkout, through git's environment only, as in ci.sh.
git -C "$REPO" branch -f ci-under-test HEAD >/dev/null && git clone -q --bare "$REPO" "$BASE/kit.git" && git -C "$BASE/kit.git" symbolic-ref HEAD refs/heads/ci-under-test
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$BASE/kit.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/themakers-y-d/makers-bonuses.git"
run "$(block 0 my-expenses-app)"
for f in "$B"/*-step2.sh; do fill "$f" '<המייל של Vercel>' ci@example.com; run "$f"; done
# Step 3: node comes from setup-node (24), so the private-Node download blocks (Mac / Windows archives only) are skipped.
for f in "$B"/*-step3.sh; do grep -q 'expenses-node-dl' "$f" || run "$f"; done
APP="$(cat "$HOME/.expenses-install")"
grep -q "^התקנה חדשה" "$LOG" && grep -q "הועתק אל: $APP" "$LOG" && grep -q "^node ok" "$LOG" \
  && [ "$(grep -c '^PASS ' "$LOG")" -eq 8 ] && ! grep -q '^FAIL ' "$LOG" && grep -q "^types ok" "$LOG" \
  || fail "steps 0-3 did not leave a tested copy of the app (folder, copy, node ok, 8 PASS, types ok)"
ok "steps 0, 2, 3 verbatim: the owner's copy is at $APP, 8 PASS, types ok"

# ── the local stack is up: its URL, the demo keys, the database ────────────────────────────────────────────────────
wait "$SBJOB" || { tail -40 "$BASE/supabase.log" | redact; fail "supabase start"; }
eval "$(HOME="$REAL_HOME" supabase status -o env --workdir "$SBDIR" 2>/dev/null | grep -E '^[A-Z_]+=')"
SERVICE="${SERVICE_ROLE_KEY:-${SECRET_KEY:-}}"
# The key the owner copies in step 6.10 is the Publishable key (sb_publishable_...); this stack has one too, and the
# app and every Data API call below use it, never the legacy anon JWT.
PK="${PUBLISHABLE_KEY:-}"
[ -n "${API_URL:-}" ] && [ -n "$SERVICE" ] && [ -n "${DB_URL:-}" ] || fail "supabase status did not print API_URL, SERVICE_ROLE_KEY and DB_URL"
[[ "$PK" == sb_publishable_* ]] || fail "this local stack offers no sb_publishable_ key (supabase status printed: $(HOME="$REAL_HOME" supabase status -o env --workdir "$SBDIR" 2>/dev/null | cut -d= -f1 | tr '\n' ' '))"
info "NEXT_PUBLIC_SUPABASE_ANON_KEY = the stack's Publishable key (sb_publishable_...), as the owner pastes it in step 6.10"
command -v psql >/dev/null && command -v jq >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq postgresql-client jq; } >/dev/null
sql() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 "$@"; }
val() { psql "$DB_URL" -X -A -t -v ON_ERROR_STOP=1 -c "$1"; }

# The project address the owner's app gets is https://<project id>.supabase.co, and the app's own Content-Security-Policy
# allows exactly https://*.supabase.co. So the local stack is served under such a name, on this runner only: the name
# points at 127.0.0.1, and a small TLS proxy with a throwaway certificate forwards it to the stack's API port.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$SB_HOST" -addext "subjectAltName=DNS:$SB_HOST" \
  -keyout "$BASE/tls.key" -out "$BASE/tls.crt" 2>/dev/null || fail "throwaway certificate"
echo "127.0.0.1 $SB_HOST" | sudo tee -a /etc/hosts >/dev/null && sudo sysctl -q -w net.ipv4.ip_unprivileged_port_start=443 || fail "local name for the stack"
node -e '
const [cert, key, up] = process.argv.slice(1); const fs = require("fs"), http = require("http"), u = new URL(up);
require("https").createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, (req, res) => {
  const p = http.request({ host: u.hostname, port: u.port, method: req.method, path: req.url,
    headers: { ...req.headers, host: u.host, "x-forwarded-proto": "https" } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on("error", (e) => { res.writeHead(502); res.end(String(e)); }); req.pipe(p);
}).listen(443, "127.0.0.1");' "$BASE/tls.crt" "$BASE/tls.key" "$API_URL" > "$BASE/proxy.log" 2>&1 & PROXY=$!
[ "$(curl -s --retry 10 --retry-delay 1 --retry-connrefused --cacert "$BASE/tls.crt" -o /dev/null -w '%{http_code}' "https://$SB_HOST/auth/v1/health" -H "apikey: $PK")" = 200 ] \
  || fail "https://$SB_HOST does not reach the local stack"

# ── step 5.4, the first paste ──────────────────────────────────────────────────────────────────────────────────────
# The block runs verbatim on its Mac branch; the clipboard is a file. "He pastes in the SQL Editor and clicks Run" =
# the clipboard's text sent to the database as one query, as the postgres role, which is what the SQL Editor does.
SH5="$BASE/standin-clipboard"; CLIP="$BASE/clipboard.txt"; mkdir -p "$SH5"
printf '#!/bin/sh\n[ "$1" = -s ] && [ $# = 1 ] && { echo Darwin; exit 0; }\nexec /usr/bin/uname "$@"\n' > "$SH5/uname"
printf '#!/bin/sh\ncat > "%s"\n' "$CLIP" > "$SH5/pbcopy"; printf '#!/bin/sh\ncat "%s"\n' "$CLIP" > "$SH5/pbpaste"; chmod +x "$SH5"/*
F="$(block 5 0001_hotzaot_schema.sql)"; run "$F" "$SH5"
grep -qx "בהעתקה, והעברית שלמה" "$F.out" || fail "step 5.4: the paste block did not print that the Hebrew is intact"
cp "$CLIP" "$BASE/paste-1.sql"
sql -c "$(cat "$CLIP")" > "$BASE/paste-1.out" 2>&1; cat "$BASE/paste-1.out" | tee -a "$LOG"
grep -Eq '^ *20 *\| *אוכל בחוץ / קפה *$' "$BASE/paste-1.out" || fail "step 5.4: the result is not 20 and אוכל בחוץ / קפה"
ok "step 5.4: the first paste ran as one query: 20 categories, sample אוכל בחוץ / קפה"

# ── step 5.5, STAND-IN: the dashboard switch is the owner's; here only its config equivalent, set by this script ────
# This shows the stack honors enable_signup=false (a sign-up through the Auth API is refused). It cannot fail on the
# owner's side and is not proof that the owner turned the switch off in his dashboard.
CODE="$(curl -s -o "$BASE/signup.json" -w '%{http_code}' -X POST "$API_URL/auth/v1/signup" -H "apikey: $PK" \
  -H 'content-type: application/json' -d '{"email":"stranger@example.com","password":"stranger-e2e-123456"}')"
cat "$BASE/signup.json" >> "$LOG"; echo >> "$LOG"
[ "${CODE:0:1}" = 4 ] && grep -qi 'signup' "$BASE/signup.json" && [ "$(val "select count(*) from auth.users where email = 'stranger@example.com'")" = 0 ] \
  || fail "step 5.5: a sign-up was not refused (HTTP $CODE: $(head -c 200 "$BASE/signup.json"))"
ok "step 5.5 STAND-IN (config honored, not the dashboard step): with enable_signup=false a sign-up is refused, HTTP $CODE, $(jq -r '.msg // .error_description // .message // empty' "$BASE/signup.json")"

# ── step 5.6: Add user, Create new user, email + password, Auto Confirm User on; copy the UID ───────────────────────
# The dashboard does this through the Auth admin API with the project's service key; so does this stand-in (local key).
admin_user() {
  curl -s -X POST "$API_URL/auth/v1/admin/users" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" -H 'content-type: application/json' \
    -d "$(jq -n --arg e "$1" --arg p "$2" '{email: $e, password: $p, email_confirm: true}')"
}
admin_user "$OWNER_EMAIL" "$OWNER_PW" > "$BASE/owner.json"
OWNER_UID="$(jq -r '.id // empty' "$BASE/owner.json")"
[[ "$OWNER_UID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] && [ "$(jq -r '.email_confirmed_at // empty' "$BASE/owner.json")" != "" ] \
  || fail "step 5.6: the owner user was not created confirmed: $(head -c 300 "$BASE/owner.json")"
ok "step 5.6: the owner user exists, confirmed, UID $OWNER_UID"

# ── step 5.7, the second paste, built by the guide's own block from 0002_set_owner.sql ─────────────────────────────
F="$(block 5 0002_set_owner.sql)"; fill "$F" '<ה-UID שהדביק>' "$OWNER_UID"; : > "$CLIP"; run "$F" "$SH5"
grep -qx "בהעתקה" "$F.out" && [ ! -e "$HOME/.expenses-paste.sql" ] || fail "step 5.7: the block did not put the paste in the clipboard and remove its file"
sql -c "$(cat "$CLIP")" > "$BASE/paste-2.out" 2>&1; cat "$BASE/paste-2.out" | tee -a "$LOG"
grep -Eq "^ *owner_uid *$" "$BASE/paste-2.out" && grep -Eq "^ *$OWNER_UID *$" "$BASE/paste-2.out" || fail "step 5.7: the select did not return the UID"
ok "step 5.7: the second paste ran, and the select returns the owner's UID"

# ── step 6: the Vercel project's five variables, and the build ─────────────────────────────────────────────────────
SH6="$BASE/standin-vercel"; VENV="$BASE/vercel-production.env"; REAL_NPX="$(command -v npx)"; mkdir -p "$SH6"; : > "$VENV"
cat > "$SH6/npx" <<EOF
#!/usr/bin/env bash
# Stands in for the Vercel CLI only (npx vercel ...). Every other npx call goes to the real npx.
[ "\${1:-}" = vercel ] || exec "$REAL_NPX" "\$@"
shift
case "\$1 \${2:-}" in
  "link "*) mkdir -p .vercel; printf '{"projectName":"%s"}' "\$4" > .vercel/project.json; echo "Linked to \$4 (Vercel stand-in)" ;;
  "env add") v="\$(cat)"; printf '%s=%q\n' "\$3" "\$v" >> "$VENV"; echo "Added Environment Variable \$3 to Project hotzaot [\$4]" ;;
  "env ls") echo " name   value   environments"; cut -d= -f1 "$VENV" | sed 's/\$/   Encrypted   Production/' ;;
  "deploy --prod") ( set -a; . "$VENV"; set +a; "$REAL_NPX" next build ) > "$BASE/build.log" 2>&1 \\
      && { tail -5 "$BASE/build.log"; echo "Production: $APP_URL"; echo "Aliased: $APP_URL"; } || { tail -30 "$BASE/build.log"; exit 1; } ;;
  *) echo "Vercel stand-in: not covered: \$*" >&2; exit 1 ;;
esac
EOF
chmod +x "$SH6/npx"
F="$(block 6 'vercel link')"; run "$F" "$SH6"; grep -Eq '^שם הפרויקט: hotzaot-[0-9a-f]{6}$' "$F.out" || fail "step 6: the project did not get a name of its own"
F="$(block 6 'env add')"; fill "$F" '<מזהה הפרויקט>' "$REF" '<ה-UID>' "$OWNER_UID" '<המייל מהשאלה השלישית>' "$OWNER_EMAIL"; run "$F" "$SH6"
# Step 6.10: the owner types the fifth variable into Vercel's Environment Variables screen himself. Its value is the
# project's Publishable key from Supabase's API keys screen; here, the local stack's Publishable key.
printf '%s=%q\n' NEXT_PUBLIC_SUPABASE_ANON_KEY "$PK" >> "$VENV"
F="$(block 6 'env ls')"; run "$F" "$SH6"
WANT="$(grep -rhoE 'process\.env\.[A-Z_]+' "$APP/src" | sed 's/process\.env\.//' | grep -vx NODE_ENV | sort -u)"
GOT="$(sort -u "$F.out")"
[ "$(printf '%s\n' "$GOT" | grep -c .)" = 5 ] && [ "$GOT" = "$WANT" ] \
  || fail "step 6: the guide's check prints [$(echo $GOT)], the app reads [$(echo $WANT)]"
[ "$(cut -d= -f1 "$VENV" | sort)" = "$WANT" ] || fail "step 6: the project holds other variables than the five: $(cut -d= -f1 "$VENV" | tr '\n' ' ')"
grep -qx "NEXT_PUBLIC_BOOKS_START=$(date +%Y-%m-01)" "$VENV" && grep -qx "NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_[A-Za-z0-9_-]*" "$VENV" && grep -qx "NEXT_PUBLIC_SUPABASE_URL=https://$SB_HOST" "$VENV" || fail "step 6: a variable's value is not what the guide sets"
ok "step 6: exactly the five variables the app reads: $(echo $GOT)"
F="$(block 6 'deploy --prod')"; run "$F" "$SH6"
[ -f "$APP/.next/BUILD_ID" ] && grep -q "^Aliased: $APP_URL" "$F.out" || fail "step 6: next build failed"
# The served app: Vercel runs it with the same variables. NODE_EXTRA_CA_CERTS = the throwaway certificate above.
( cd "$APP" && set -a && . "$VENV" && set +a && NODE_EXTRA_CA_CERTS="$BASE/tls.crt" exec ./node_modules/.bin/next start -p 3000 ) > "$BASE/server.log" 2>&1 & SERVER=$!
[ "$(curl -s --retry 30 --retry-delay 1 --retry-connrefused -o /dev/null -w '%{http_code}' "$APP_URL/login")" = 200 ] || { tail -30 "$BASE/server.log" | redact; fail "step 6: next start"; }
ok "step 6: next build with those variables, next start answers on $APP_URL"

# ── step 7: the guide's checks of the live address, on the local server ────────────────────────────────────────────
# "https://<the permanent address>" is this runner's http://localhost:3000, so the scheme is part of what is filled in.
F="$(block 7 'region:')"; fill "$F" 'https://<הכתובת הקבועה>' "$APP_URL" '<מזהה הפרויקט>' "$REF"; run "$F"
grep -qx "login: 200" "$F.out" || fail "step 7: login is not 200"
ok "step 7: login: 200"
grep -qx "project: מחובר ל-$REF" "$F.out" || fail "step 7: the built chunks do not carry https://$SB_HOST"
ok "step 7: the built chunks carry the project address (project: מחובר ל-$REF)"
info "step 7 region line: '$(grep '^region:' "$F.out")' (x-vercel-id exists on Vercel only; not checked here)"

# ── step 7 (the owner's test) and step 8.2 (the Apple Pay screen), in Chromium ─────────────────────────────────────
wait "$PWJOB" || { tail -30 "$BASE/playwright.log" | redact; fail "playwright $PW_VERSION install"; }
PW_DIR="$PW" APP_URL="$APP_URL" SB_HOST="$SB_HOST" OWNER_EMAIL="$OWNER_EMAIL" OWNER_PW="$OWNER_PW" LINK_FILE="$BASE/link.txt" \
  FAIL_SHOT="$BASE/fail.png" node "$HERE/e2e-browser.mjs" 2>&1 | redact | tee "$BASE/browser.out" | tee -a "$LOG"
while read -r line; do ok "${line#E2E-PASS }"; done < <(grep '^E2E-PASS ' "$BASE/browser.out")
grep -q '^E2E-FAIL ' "$BASE/browser.out" && fail "$(grep -m1 '^E2E-FAIL ' "$BASE/browser.out" | cut -c10-)"
[ "$PASSED" = 17 ] || fail "the browser part did not finish (passed so far: $PASSED)"
[ "$(val "select count(*) from public.transactions")" = 0 ] \
  && [ "$(val "select status || ':' || amount_gross from public.expense_inbox where merchant = 'בדיקת חיבור'")" = "dismissed:100" ] \
  || fail "the database does not match the screen: transactions $(val 'select count(*) from public.transactions'), test row $(val "select status from public.expense_inbox where merchant = 'בדיקת חיבור'")"
ok "the database matches the screen: the ₪1 expense is deleted, the בדיקת חיבור row is dismissed"

# ── step 8.2: the payment the iPhone sends, exactly as the Apple Pay screen tells the owner to set it up ───────────
# ApplePaySetup.tsx, "שלב 2: אוטומציה באייפון": Get Contents of URL, method POST, request body JSON, two text fields,
# amount = the Wallet transaction's Amount, merchant = its Merchant. The field names are read from the screen's code.
LINK="$(cat "$BASE/link.txt")"
SEC="$(awk '/שלב 2: אוטומציה באייפון/ { s = 1 } /באנדרואיד: Google Wallet/ { s = 0 } s' "$APP/src/app/(app)/applepay/ApplePaySetup.tsx")"
CODES="$(printf '%s\n' "$SEC" | grep -o '<code>[^<]*</code>' | sed 's/<[^>]*>//g')"
FIELDS="$(printf '%s\n' "$CODES" | grep -E '^[a-z_]+$' | tr '\n' ' ')"
printf '%s\n' "$CODES" | grep -qx POST && printf '%s\n' "$CODES" | grep -qx JSON && [ "$FIELDS" = "amount merchant " ] \
  || fail "step 8.2: the Shortcuts steps on the Apple Pay screen changed (codes: $(echo $CODES))"
inbox_n() { val "select count(*) from public.expense_inbox"; }
# The amount's text is ASSUMED: what iOS puts in the Wallet transaction's Amount cannot be seen from CI. Two shapes the
# app's parser (src/lib/capture.ts, anyAmountToAgorot) is written to take: with the shekel sign, and a bare number.
# Different merchants, so the app's "same tap twice within a minute" filter does not merge them.
capture() { # capture <amount text> <merchant>: the Shortcuts POST, then the row it must leave
  local n0 code; n0="$(inbox_n)"
  code="$(curl -s -o "$BASE/capture.txt" -w '%{http_code}' -X POST "$LINK" -H 'content-type: application/json' \
    --data-raw "$(jq -cn --arg a "$1" --arg m "$2" '{amount: $a, merchant: $m}')")"
  [ "$code" = 200 ] && grep -q '^נרשם\.' "$BASE/capture.txt" \
    && [ "$(val "select status || ':' || amount_gross from public.expense_inbox where merchant = '$2'")" = "pending:730" ] \
    && [ "$(inbox_n)" = $((n0+1)) ] || fail "step 8.2: amount \"$1\" did not arrive as a pending ₪7.30 row (HTTP $code: $(cat "$BASE/capture.txt"))"
  ok "step 8.2: POST {amount: \"$1\", merchant} as JSON to the personal link: HTTP 200, \"$(cat "$BASE/capture.txt")\", a pending ₪7.30 row"
}
capture "₪7.30" "קפה מהאייפון"
capture "7.30" "מכולת מהאייפון"
N1="$(inbox_n)"; U1="$(val "select coalesce(max(last_used_at)::text, '-') from public.expense_capture_keys")"
RK="$(openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | cut -c1-43)"
CODE="$(curl -s -o "$BASE/capture-bad.txt" -w '%{http_code}' -X POST "$APP_URL/api/capture/$RK" -H 'content-type: application/json' \
  --data-raw '{"amount":"₪9.90","merchant":"מפתח אקראי"}')"
[ "$CODE" = 401 ] && [ "$(inbox_n)" = "$N1" ] && [ "$(val "select coalesce(max(last_used_at)::text, '-') from public.expense_capture_keys")" = "$U1" ] \
  || fail "step 8.2: a random key got HTTP $CODE ($(cat "$BASE/capture-bad.txt")), or something was written"
ok "step 8.2: a random key gets 401 (\"$(cat "$BASE/capture-bad.txt")\") and nothing is written"

# ── RLS: "every other account that tries to read a row gets zero rows" (step 5.7) ──────────────────────────────────
admin_user "$INTRUDER_EMAIL" "$INTRUDER_PW" > "$BASE/intruder.json"; [ -n "$(jq -r '.id // empty' "$BASE/intruder.json")" ] || fail "RLS: second user"
token() {
  curl -s -X POST "$API_URL/auth/v1/token?grant_type=password" -H "apikey: $PK" -H 'content-type: application/json' \
    -d "$(jq -n --arg e "$1" --arg p "$2" '{email: $e, password: $p}')" | jq -r '.access_token // empty'
}
rest() { curl -s -o "$BASE/rest.json" -w '%{http_code}' "$API_URL/rest/v1/$1?select=*" -H "apikey: $PK" ${2:+-H "Authorization: Bearer $2"}; }
IT="$(token "$INTRUDER_EMAIL" "$INTRUDER_PW")"; OT="$(token "$OWNER_EMAIL" "$OWNER_PW")"
[ -n "$IT" ] && [ -n "$OT" ] || fail "RLS: could not sign in the two users"
# The control first: the same query with the owner's session does see rows, so zero below means the rules.
[ "$(rest categories "$OT")" = 200 ] && [ "$(jq length "$BASE/rest.json")" = 20 ] && [ "$(rest expense_inbox "$OT")" = 200 ] && [ "$(jq length "$BASE/rest.json")" -ge 2 ] \
  || fail "RLS control: the owner does not see his 20 categories and his inbox"
for t in transactions expense_inbox expense_capture_keys categories budgets vendor_memory cpa_packages fin_category_merges; do
  C="$(rest "$t" "$IT")"; [ "$C" = 200 ] && [ "$(jq length "$BASE/rest.json")" = 0 ] || fail "RLS: the second user on $t: HTTP $C, $(head -c 200 "$BASE/rest.json")"
  C="$(rest "$t")"; [ "$C" != 200 ] || [ "$(jq length "$BASE/rest.json")" = 0 ] || fail "RLS: no session at all reads rows of $t"
done
C="$(rest app_config "$IT")"; { [ "$C" != 200 ] || [ "$(jq length "$BASE/rest.json")" = 0 ]; } || fail "RLS: the second user reads app_config"
ok "RLS: a second user's session reads 0 rows from all 8 tables (the owner's reads 20 categories), and app_config is closed"

[ "$PASSED" = "$TOTAL" ] || fail "only $PASSED checks ran"

# Not counted, and only after every check above, which all ran on the state one successful Run leaves: what a second
# Run of the same first paste does (the guide's step 5.4 tells the owner a failed paste can simply be run again).
R2="$(sql -c "$(cat "$BASE/paste-1.sql")" 2>&1 | grep -m1 -E 'ERROR|^ *[0-9]+ *\|')"
info "after all checks: the first paste Run a second time: ${R2:-no output}; categories now $(val 'select count(*) from public.categories')"
echo "$UNCOVERED" | tee -a "$RESULT"
echo "e2e: $PASSED מתוך $TOTAL" | tee -a "$RESULT"

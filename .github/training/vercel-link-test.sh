#!/usr/bin/env bash
# The owner may already have a Vercel project called training-app, with a live site in it. `vercel link --yes --project X`
# connects to an existing X without asking, and the next steps replace its settings and its live site (read in the CLI's
# own code, 60.1.3: inputProject returns the existing project when autoConfirm is on). This runs the guide's own Vercel
# blocks, verbatim, against a stand-in account that behaves the same way, and checks that such a project is not touched.
# It is a stand-in: it proves what our commands ask for, not what Vercel's servers do.
# No network, no account, any system. Usage: bash vercel-link-test.sh <guide.md> "<empty folder>"
set -uo pipefail
GUIDE="${1:?guide}"; BASE="${2:?empty folder}"; mkdir -p "$BASE"; BASE="$(cd "$BASE" && pwd)"; N=0
fail() { echo "link test FAIL: $*"; exit 1; }
ok() { N=$((N+1)); echo "ok $N: $*"; }
B="$BASE/blocks"; mkdir -p "$B" "$BASE/bin"
awk -v out="$B" '/^```bash/ { n++; f = sprintf("%s/%02d.sh", out, n); inb = 1; next } inb && /^```/ { inb = 0; close(f); next } inb { print > f }' "$GUIDE"
block() { local f; f="$(grep -l -- "$1" "$B"/*.sh | head -1)"; [ -n "$f" ] || fail "no block with: $1"; echo "$f"; }

# the account: one folder for each project, holding its settings and what is live
cat > "$BASE/bin/npx" <<'NPX'
#!/usr/bin/env bash
[ "${1:-}" = vercel ] || { echo "stand-in: only vercel"; exit 1; }; shift
linked() { sed -n 's/.*"projectName":"\([^"]*\)".*/\1/p' .vercel/project.json 2>/dev/null; }
case "$1 ${2:-}" in
  "link --yes")
    [ "${3:-}" = --project ] && [ -n "${4:-}" ] || { echo "stand-in: no project name"; exit 1; }
    [ -z "${TEAMS:-}" ] || [ "${5:-}" = --scope ] || { echo '{"status":"error","reason":"missing_scope","choices":[{"name":"dan"},{"name":"work"}]}'; exit 1; }
    [ -d "$ACCOUNT/$4" ] && echo "Linked to the existing $4" || { mkdir -p "$ACCOUNT/$4"; echo "Created $4"; }
    mkdir -p .vercel; printf '{"projectId":"prj_%s","orgId":"team_1","projectName":"%s"}' "$4" "$4" > .vercel/project.json ;;
  "env add") P="$(linked)"; [ -n "$P" ] || exit 1; printf '%s=%s\n' "$3" "$(cat)" >> "$ACCOUNT/$P/env" ;;
  "env ls") cat "$ACCOUNT/$(linked)/env" ;;
  "deploy --prod") P="$(linked)"; [ -n "$P" ] || exit 1; echo "the training app" > "$ACCOUNT/$P/live"; echo "Aliased: https://$P.vercel.app" ;;
  *) echo "stand-in: not covered: $*"; exit 1 ;;
esac
NPX
chmod +x "$BASE/bin/npx"

LINK="$(block 'vercel link')"; ENVADD="$(block 'vercel env add')"; DEPLOY="$(block 'vercel deploy --prod')"
fresh() { # a new home, with the app copied, and an account that already has somebody else's training-app
  W="$BASE/$1"; export HOME="$W/בית עם רווח" ACCOUNT="$W/account"; mkdir -p "$ACCOUNT/training-app"
  echo "SECRET=of the other site" > "$ACCOUNT/training-app/env"; echo "the owner's other site" > "$ACCOUNT/training-app/live"
  mkdir -p "$HOME/Documents/MAKERS"; printf %s "$HOME/Documents/MAKERS" > "$HOME/.makers-training-install"
  if grep -q 'makers-training-install' "$LINK"; then APP="$HOME/Documents/MAKERS-code/training"; else APP="$HOME/makers-training/app"; fi
  mkdir -p "$APP"; ( cd "$APP" && git init -q && git config user.name x && git config user.email x@example.com && git commit -q --allow-empty -m app )
}
run() { ( cd "$HOME" && PATH="$BASE/bin:$PATH" bash "$1" ) 2>&1; }
name() { sed -n 's/.*"projectName":"\([^"]*\)".*/\1/p' "$APP/.vercel/project.json" 2>/dev/null; }
untouched() { [ "$(cat "$ACCOUNT/training-app/env")" = "SECRET=of the other site" ] && [ "$(cat "$ACCOUNT/training-app/live")" = "the owner's other site" ]; }

fresh foreign; OUT="$(run "$LINK")"; run "$ENVADD" >/dev/null; LIVE="$(run "$DEPLOY")"; FIRST="$(name)"
untouched || fail "the owner's existing training-app was changed: $(tail -2 "$ACCOUNT/training-app/env" | tr '\n' ' ') / $(cat "$ACCOUNT/training-app/live")"
ok "an existing project called training-app keeps its settings and its live site"
printf %s "$FIRST" | grep -Eq '^training-app-[0-9a-f]{6}$' && printf %s "$OUT" | grep -q "שם הפרויקט: $FIRST" || fail "the new project's name: '$FIRST', printed: $OUT"
[ "$(cat "$ACCOUNT/$FIRST/live")" = "the training app" ] && [ "$(grep -c . "$ACCOUNT/$FIRST/env")" = 2 ] && printf %s "$LIVE" | grep -q "Aliased: https://$FIRST" || fail "the app did not go to $FIRST"
ok "the app went to a project of its own, and its name is printed"
run "$LINK" >/dev/null; [ "$(name)" = "$FIRST" ] && [ "$(ls "$ACCOUNT" | grep -c .)" = 2 ] || fail "running the block again moved to $(name)"
ok "running the block again stays on the same project"

fresh stale; mkdir -p "$APP/.vercel"; printf '{"projectId":"prj_x","orgId":"team_1","projectName":"training-app"}' > "$APP/.vercel/project.json"
run "$LINK" >/dev/null; run "$DEPLOY" >/dev/null; untouched && [ "$(name)" != training-app ] || fail "a link left by the older guide was kept"
ok "a link that the older guide made to training-app is replaced, not used"

fresh teams; export TEAMS=2; mkdir -p "$APP/.vercel"; printf '{"projectId":"prj_x","orgId":"team_1","projectName":"training-app"}' > "$APP/.vercel/project.json"
OUT="$(run "$LINK")"; printf %s "$OUT" | grep -q missing_scope && ! printf %s "$OUT" | grep -q "שם הפרויקט" || fail "several teams: $OUT"
sed '/vercel link --yes/s/$/ --scope dan/' "$LINK" > "$BASE/scoped.sh"; OUT="$(run "$BASE/scoped.sh")"; unset TEAMS
printf %s "$OUT" | grep -q "שם הפרויקט: training-app-" && untouched || fail "several teams, with --scope: $OUT"
ok "several teams: no name is printed until --scope is added at the end of the link line"

fresh moved; mv "$APP" "$W/gone"; mkdir -p "$HOME/.vercel" "$ACCOUNT/other"; printf '{"projectId":"prj_o","orgId":"team_1","projectName":"other"}' > "$HOME/.vercel/project.json"
grep -l 'npx vercel' "$B"/*.sh > "$BASE/vblocks"; while IFS= read -r f; do run "$f" >/dev/null </dev/null; done < "$BASE/vblocks"
[ -z "$(ls "$ACCOUNT/other")" ] && untouched && [ "$(ls "$ACCOUNT" | grep -c .)" = 2 ] && grep -q '"other"' "$HOME/.vercel/project.json" || fail "the app folder is gone and a Vercel command ran in another site's folder: $(ls "$ACCOUNT" "$ACCOUNT/other" | tr '\n' ' ')"
ok "the app folder is not there: every Vercel block stops, and the other site in the current folder stays as it was"

# the control: with the line as it was until 28.12.2026 the same checks must see the damage
fresh control; { head -2 "$LINK"; echo 'npx vercel link --yes --project training-app'; } > "$BASE/old.sh"
run "$BASE/old.sh" >/dev/null; run "$ENVADD" >/dev/null; run "$DEPLOY" >/dev/null; untouched && fail "the control did not catch the old line, so this test proves nothing"
ok "control: the old line does replace the other site, and this test sees it"
grep -q 'training-app%2F\|--project training-app$' "$GUIDE" && fail "the guide still names training-app itself"
ok "nothing in the guide points at training-app itself"
echo "LINK OK ($(basename "$GUIDE")): $N checks, $(uname -s)"

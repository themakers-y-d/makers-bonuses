#!/usr/bin/env bash
# `vercel link --yes --project X` connects to an existing project X without asking, and the next deploy replaces its live
# site. So a kit never links to a fixed name. This runs the link block of each guide, verbatim, against a stand-in account
# that behaves the same way and already holds another site under the kit's plain name. Proves what our commands ask for,
# not what Vercel's servers do. No network, no account. Usage: bash vercel-own-project-test.sh <repo> "<empty folder>"
set -uo pipefail
REPO="$(cd "${1:?repo}" && pwd)"; BASE="${2:?empty folder}"; mkdir -p "$BASE/bin"; BASE="$(cd "$BASE" && pwd)"; N=0
fail() { echo "own project FAIL: $*"; exit 1; }
ok() { N=$((N+1)); echo "ok $N: $*"; }
cat > "$BASE/bin/npx" <<'NPX'
#!/usr/bin/env bash
echo "$*" >> "$ACCOUNT/calls"
[ "${1:-} ${2:-} ${3:-} ${4:-}" = "vercel link --yes --project" ] && [ -n "${5:-}" ] || { echo "stand-in: not covered: $*"; exit 1; }
[ -z "${TEAMS:-}" ] || [ "${6:-}" = --scope ] || { echo '{"status":"error","reason":"missing_scope"}'; exit 1; }
echo "$5" >> "$ACCOUNT/linked"; mkdir -p .vercel "$ACCOUNT/$5"; printf '{"projectId":"prj_1","orgId":"team_1","projectName":"%s"}' "$5" > .vercel/project.json
NPX
chmod +x "$BASE/bin/npx"

check() { # check <guide> <plain name> <marker file in the home> <what it holds> <app folder>, folders relative to the home
  local g="$1" plain="$2" w="$BASE/$N-$2" b out first; b="$w/link.sh"; mkdir -p "$w"
  awk -v out="$b" '/^```bash/ { inb = 1; buf = ""; next } inb && /^```/ { if (buf ~ /vercel link/) { printf "%s", buf > out; exit } inb = 0; next } inb { buf = buf $0 "\n" }' "$REPO/$g"
  [ -s "$b" ] || fail "$g: no link block"
  export HOME="$w/בית עם רווח" ACCOUNT="$w/account"; local app="$HOME/$5"
  mkdir -p "$app" "$HOME/$4" "$ACCOUNT/$plain"; printf %s "$HOME/$4" > "$HOME/$3"; echo x > "$app/file"
  run() { ( cd "$HOME" && PATH="$BASE/bin:$PATH" bash "$1" ) 2>&1; }
  out="$(run "$b")"; first="$(cat "$ACCOUNT/linked")"
  [[ "$first" =~ ^$plain-[0-9a-f]{6}$ ]] && printf %s "$out" | grep -q "שם הפרויקט: $first" || fail "$g: linked to '$first': $out"
  ok "$g: a project of its own, $first"
  out="$(run "$b")"; [ "$(cat "$ACCOUNT/linked")" = "$first" ] && printf %s "$out" | grep -q "שם הפרויקט: $first" || fail "$g: a second run did not keep the link: $out"
  ok "$g: a second run keeps the same project"
  rm -rf "$app/.vercel"; out="$(TEAMS=2 run "$b")"
  printf %s "$out" | grep -q missing_scope && printf %s "$out" | grep -q "עוד לא מחובר" && ! printf %s "$out" | grep -q "שם הפרויקט" || fail "$g: several teams: $out"
  sed '/vercel link --yes/s/$/ --scope dan/' "$b" > "$w/scoped.sh"; out="$(TEAMS=2 run "$w/scoped.sh")"
  printf %s "$out" | grep -q "שם הפרויקט: $plain-" || fail "$g: several teams, with --scope: $out"
  ok "$g: several teams, no name until --scope is added"
  # the app folder was moved and the chat sits in another site of the owner: no Vercel command may run there
  rm -f "$ACCOUNT/calls"; mv "$app" "$w/gone"; mkdir -p "$w/all"
  awk -v d="$w/all" '/^```bash/ { inb = 1; buf = ""; next } inb && /^```/ { if (buf ~ /npx vercel (link|env|deploy|project)/) { f = sprintf("%s/%02d.sh", d, ++n); printf "%s", buf > f; close(f) } inb = 0; next } inb { buf = buf $0 "\n" }' "$REPO/$g"
  for ((i = 1; i <= $(ls "$w/all" | wc -l); i++)); do run "$w/all/$(printf %02d $i).sh" >/dev/null </dev/null; done
  [ "$i" -gt 4 ] && [ ! -e "$ACCOUNT/calls" ] || fail "$g: the folder is gone and Vercel was still called ($((i-1)) blocks): $(cat "$ACCOUNT/calls" 2>/dev/null)"
  ok "$g: the app folder is not there, all $((i-1)) Vercel blocks stop"
  grep -qE "%2F$plain%2F|--project $plain( |\$)" "$REPO/$g" && fail "$g still names $plain itself"
  ok "$g: nothing points at $plain itself"
}
R="$HOME"
check expenses/INSTALL-makers.md hotzaot .makers-expenses-install vault MAKERS-code/expenses
check expenses/INSTALL.md hotzaot .expenses-install expenses-app expenses-app
check whatsapp-agent/INSTALL-makers.md whatsapp-agent .makers-whatsapp-install vault MAKERS-code/whatsapp-agent-server
check whatsapp-agent/INSTALL-claude-code.md whatsapp-agent .whatsapp-agent project project/server
export HOME="$R"
# the dashboard's name is chosen by the agent, so only the words can be checked here
grep -q 'ronit-dashboard-4f9c1e' "$REPO/dashboard/INSTALL-makers.md" && ! grep -q 'יוצר פרויקט בשם התיקייה' "$REPO/dashboard/INSTALL-makers.md" || fail "dashboard: the name rule is gone"
ok "dashboard/INSTALL-makers.md: random ending on the name, no deploy without a link"
awk '/^```bash/ { inb = 1; buf = ""; next } inb && /^```/ { if (buf ~ /vercel link/ && buf ~ /vercel deploy/) bad = 1; inb = 0; next } inb { buf = buf $0 "\n" } END { exit bad }' "$REPO/dashboard/INSTALL-makers.md" && grep -q "projectName\"$" "$REPO/dashboard/INSTALL-makers.md" || fail "dashboard: link and deploy in one block, or no check of the name between them"
ok "dashboard/INSTALL-makers.md: the name is checked between link and deploy"
# every block runs in a shell of its own, and Claude Code may start it in another folder: the deploy has to go to the app
W="$BASE/dash"; export HOME="$W/בית עם רווח" ACCOUNT="$W"; mkdir -p "$HOME/makers-dashboard/app/.vercel" "$HOME/MAKERS" "$W/bin"
echo '{"projectName":"ronit-dashboard-4f9c1e"}' > "$HOME/makers-dashboard/app/.vercel/project.json"
printf '#!/usr/bin/env bash\n[ "$1 $2" = "vercel deploy" ] && pwd > "$ACCOUNT/deployed-from"\n' > "$W/bin/npx"; chmod +x "$W/bin/npx"
awk '/^```bash/ { inb = 1; buf = ""; next } inb && /^```/ { if (buf ~ /vercel deploy/) printf "%s", buf; inb = 0; next } inb { buf = buf $0 "\n" }' "$REPO/dashboard/INSTALL-makers.md" > "$W/deploy.sh"
( cd "$HOME/MAKERS" && PATH="$W/bin:$PATH" bash "$W/deploy.sh" ); grep -q 'makers-dashboard/app$' "$W/deployed-from" || fail "dashboard: the deploy block ran in $(cat "$W/deployed-from")"
export HOME="$R"; ok "dashboard/INSTALL-makers.md: the deploy block goes to the app folder from any folder"
echo "OWN PROJECT OK: $N checks, $(uname -s)"

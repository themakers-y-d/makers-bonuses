# Prints the Nth ```bash block of a markdown file (0-based), verbatim. Used by ci.sh so the CI runs
# exactly the bytes the owner's Claude Code runs, not a copy that can drift.
import sys, re
text = open(sys.argv[1], encoding="utf-8").read()
blocks = re.findall(r"```bash\n(.*?)```", text, flags=re.S)
sys.stdout.write(blocks[int(sys.argv[2])])

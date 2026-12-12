# Prints the Nth ```bash block of a markdown file (0-based), verbatim. Used by ci.sh so the CI runs
# exactly the bytes the owner's Claude Code runs, not a copy that can drift.
import sys, re
text = open(sys.argv[1], encoding="utf-8").read()
blocks = re.findall(r"```bash\n(.*?)```", text, flags=re.S)
# bytes, not text: on Windows Python writes cp1252 to a pipe and the Hebrew lines would crash it
sys.stdout.buffer.write(blocks[int(sys.argv[2])].encode("utf-8"))

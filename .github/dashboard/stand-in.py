# A stand-in for the two Supabase REST calls of step 7, on 127.0.0.1: a POST of rows to /rest/v1/entries that answers
# 201 only with the right key in the apikey header and a JSON array body, and a GET that returns what was written.
# It checks what the guide's commands send; it is not Supabase and proves nothing about the owner's project.
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
KEY, PORTFILE = sys.argv[1], sys.argv[2]; ROWS = []
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, body=b""):
        self.send_response(code); self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def ok(self): return self.headers.get("apikey") == KEY and self.path.startswith("/rest/v1/entries")
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if not self.ok(): return self.reply(401)
        try: rows = json.loads(body.decode("utf-8"))
        except Exception: return self.reply(400)
        if not isinstance(rows, list) or not rows: return self.reply(400)
        ROWS.extend(rows); self.reply(201)
    def do_GET(self):
        if not self.ok(): return self.reply(401)
        self.reply(200, json.dumps(sorted(ROWS, key=lambda r: r["date"], reverse=True), ensure_ascii=False).encode("utf-8"))
s = HTTPServer(("127.0.0.1", 0), H); open(PORTFILE, "w").write(str(s.server_port)); s.serve_forever()

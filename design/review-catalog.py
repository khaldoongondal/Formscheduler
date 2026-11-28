from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import sys, json, tempfile
root=Path(__file__).resolve().parents[1]/"packages/ui"
stage=Path(tempfile.gettempdir())/"formbook-jardin-publisher-qa";stage.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(root),**kwargs)
    def do_GET(self):
        if self.path=="/review.html":
            b=Path(__file__).with_name("catalog-review.html").read_bytes(); self.send_response(200);self.send_header("Content-Type","text/html");self.end_headers();self.wfile.write(b)
        else:super().do_GET()
    def do_POST(self):
        if self.path!="/review" or self.headers.get("Origin")!="http://127.0.0.1:18771":self.send_error(403);return
        n=int(self.headers.get("Content-Length",0))
        if n>3000000:self.send_error(413);return
        v=json.loads(self.rfile.read(n)); key=v["key"]
        if not all(c.isalnum() or c in "-_" for c in key):self.send_error(400);return
        (stage/(key+".json")).write_text(json.dumps(v),encoding="utf-8")
        self.send_response(204);self.end_headers()
    def log_message(self,*_):pass
ThreadingHTTPServer(("127.0.0.1",18771),Handler).serve_forever()

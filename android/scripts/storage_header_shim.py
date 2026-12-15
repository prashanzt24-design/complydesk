#!/usr/bin/env python3
# Test-only shim: forwards to the Storage emulator and returns header names in the
# canonical case the Firebase Storage SDK expects (the JVM's HttpURLConnection, used
# under Robolectric, looks headers up case-sensitively; Android's does not).
import http.server, urllib.request, sys
UP = "http://127.0.0.1:9199"; ME = "127.0.0.1:9198"
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def _go(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n) if n else None
        hdrs = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "content-length", "connection", "accept-encoding")}
        r = urllib.request.Request(UP + self.path, data=body, headers=hdrs, method=self.command)
        try: resp = opener.open(r); status = resp.status
        except urllib.error.HTTPError as e: resp = e; status = e.code
        data = resp.read()
        self.send_response(status)
        for k, v in resp.headers.items():
            if k.lower() in ("content-length", "connection", "transfer-encoding", "keep-alive"): continue
            canon = "-".join(p.capitalize() for p in k.split("-")).replace("-Url", "-URL")
            self.send_header(canon, v.replace("127.0.0.1:9199", ME))
        self.send_header("Content-Length", str(len(data)))
        self.end_headers(); self.wfile.write(data)
    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _go
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(("127.0.0.1", 9198), H).serve_forever()

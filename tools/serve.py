import http.server, sys, functools, os

root, port, csp = sys.argv[1], int(sys.argv[2]), sys.argv[3] == '1'
HEAD = ('<!doctype html><html><head><meta charset=utf-8>'
        '<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}'
        'body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style></head><body>')

class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if csp:
            # Mimic the artifact host: no outside fetch, no geolocation.
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data: blob:")
            self.send_header('Permissions-Policy', 'geolocation=()')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def do_GET(self):
        path = self.path.split('?')[0]
        if path in ('/', '/index.html'):
            body = (HEAD + open(os.path.join(root, 'index.html'), encoding='utf8').read() + '</body></html>').encode()
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        super().do_GET()
    def log_message(self, *a): pass

http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(H, directory=root)).serve_forever()

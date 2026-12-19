# 圣诞树 AR 局域网 HTTPS 服务（7443）
import http.server, ssl, os, functools

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".glb": "model/gltf-binary", ".js": "text/javascript", ".crt": "application/x-x509-ca-cert"}

class Srv(http.server.ThreadingHTTPServer):
    allow_reuse_address = False

httpd = Srv(("0.0.0.0", 7443), Handler)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(os.path.join(ROOT, "certs", "server.crt"), os.path.join(ROOT, "certs", "server.key"))
httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
print("serving https on 0.0.0.0:7443 from", ROOT, flush=True)
httpd.serve_forever()

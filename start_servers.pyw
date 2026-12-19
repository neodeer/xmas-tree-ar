# 一键启动圣诞树 AR 局域网服务（无黑窗）：HTTP 8010 + HTTPS 7443
import os, subprocess, sys, time

ROOT = os.path.dirname(os.path.abspath(__file__))
CREATE_NO_WINDOW = 0x08000000

def spawn(args, log):
    f = open(os.path.join(ROOT, log), "a", encoding="utf-8")
    return subprocess.Popen(args, cwd=ROOT, stdout=f, stderr=f, creationflags=CREATE_NO_WINDOW)

spawn([sys.executable, "-m", "http.server", "8010", "--bind", "0.0.0.0"], "http.log")
time.sleep(1)
spawn([sys.executable, os.path.join(ROOT, "serve_https.py")], "https.log")

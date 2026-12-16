#!/usr/bin/env python3
"""Nozomi PC Studio: local browser UI for an already-running ComfyUI."""
from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import secrets
import struct
import threading
from urllib.parse import parse_qs, urlsplit
import webbrowser
from comfy_bridge import ComfyBridge

PC = Path(__file__).resolve().parent
ROOT = PC.parent
MAX_IMAGE = 16 * 1024 * 1024
ID = re.compile(r"^[A-Za-z0-9-]{8,80}$")
mime = {".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
        ".glb": "model/gltf-binary", ".md": "text/plain; charset=utf-8", ".py": "text/plain; charset=utf-8"}
FILES = {
    "/": PC / "studio" / "index.html",
    "/studio.css": PC / "studio" / "style.css",
    "/studio.js": PC / "studio" / "app.js",
    "/characters/": ROOT / "characters" / "index.html",
    "/characters/index.html": ROOT / "characters" / "index.html",
    "/characters/style.css": ROOT / "characters" / "style.css",
    "/characters/viewer.mjs": ROOT / "characters" / "viewer.mjs",
    "/characters/weights.mjs": ROOT / "characters" / "weights.mjs",
    "/characters/vendor/runtime.mjs": ROOT / "characters" / "vendor" / "runtime.mjs",
    "/characters/field-suit.glb": ROOT / "characters" / "field-suit.glb",
    "/studio/character-glb.mjs": ROOT / "studio" / "character-glb.mjs",
    "/guide": PC / "COMFY-STUDIO.md",
    "/pc/export-character.py": PC / "export-character.py",
}


def image_dimensions(raw: bytes, ext: str) -> tuple[int, int]:
    if ext == ".png" and raw[:8] == b"\x89PNG\r\n\x1a\n" and len(raw) > 28 and raw[12:16] == b"IHDR":
        return struct.unpack_from(">II", raw, 16)
    if ext == ".jpg" and raw[:3] == b"\xff\xd8\xff":
        i = 2
        while i + 4 < len(raw):
            if raw[i] != 255:
                break
            while i < len(raw) and raw[i] == 255:
                i += 1
            if i + 2 >= len(raw):
                break
            marker = raw[i]
            i += 1
            if marker in (0xDA, 0xD9):
                break
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                continue
            length = int.from_bytes(raw[i:i + 2], "big")
            if length < 2 or i + length > len(raw):
                break
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF) and length >= 7:
                h, w = struct.unpack_from(">HH", raw, i + 3)
                return w, h
            i += length
    raise ValueError("JPEGかPNGの画像を選んでください。")


class StudioServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int, comfy: int, mock_label: bool = False):
        super().__init__(("127.0.0.1", port), Handler)
        self.bridge = ComfyBridge(comfy, PC / "workflows")
        self.comfy_port = comfy
        self.secret = secrets.token_urlsafe(32)
        self.mock_label = mock_label


class Handler(BaseHTTPRequestHandler):
    server_version = "NozomiStudio/1.7.1"

    def log_message(self, message, *args):
        # Never log the user's source image or job-identifying URLs.
        return

    def safe_host(self):
        actual = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{actual}", f"localhost:{actual}"}

    def send(self, code, data, kind, *, download=None):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(data)
            except (ConnectionResetError, BrokenPipeError):
                pass

    def reply(self, code, obj):
        self.send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def deny(self):
        self.reply(403, {"error": "このPCのローカル画面から操作してください。"})

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.safe_host():
            return self.deny()
        path = urlsplit(self.path).path
        try:
            if path in FILES:
                file = FILES[path]
                if not file.is_file():
                    return self.reply(404, {"error": "必要なファイルがありません。ZIPをすべて展開してください。"})
                return self.send(200, file.read_bytes(), mime.get(file.suffix, mimetypes.guess_type(file.name)[0] or "application/octet-stream"))
            if path == "/api/status":
                state = self.server.bridge.status()
                state.update(token=self.server.secret, port=self.server.comfy_port, mock=self.server.mock_label or bool(state.get("mock")))
                return self.reply(200, state)
            bits = path.split("/")
            if len(bits) in (4, 5) and bits[:3] == ["", "api", "jobs"] and ID.fullmatch(bits[3]):
                ident = bits[3]
                if len(bits) == 4:
                    return self.reply(200, self.server.bridge.poll(ident))
                if bits[4] == "download":
                    content = self.server.bridge.result(ident)
                    return self.send(200, content, "model/gltf-binary", download="Nozomi-" + ident[:8] + ".glb")
            return self.reply(404, {"error": "指定の機能がありません。"})
        except (ValueError, KeyError) as exc:
            return self.reply(400, {"error": str(exc)})
        except (RuntimeError, OSError, TimeoutError) as exc:
            return self.reply(502, {"error": str(exc) or "ComfyUIから結果を取得できません。"})

    def do_POST(self):
        if (not self.safe_host() or self.headers.get("Origin") != "http://" + self.headers.get("Host", "")
                or not secrets.compare_digest(self.headers.get("X-Nozomi-Token", ""), self.server.secret)):
            return self.deny()
        url = urlsplit(self.path)
        try:
            if url.path == "/api/jobs":
                query = parse_qs(url.query, strict_parsing=True)
                workflow = query.get("workflow", [""])[0]
                ext = query.get("ext", [""])[0]
                if ext not in (".png", ".jpg") or workflow not in ("hunyuan-shape", "pixal3d"):
                    raise ValueError("方式と画像の形式を確認してください。")
                length = int(self.headers.get("Content-Length", "0"))
                if not 16 <= length <= MAX_IMAGE:
                    raise ValueError("画像の大きさは16 MB以下にしてください。")
                self.connection.settimeout(16)
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError("画像を最後まで読み込めませんでした。")
                w, h = image_dimensions(raw, ext)
                if min(w, h) < 48 or max(w, h) > 8192 or w * h > 24_000_000:
                    raise ValueError("画像は48～8192ピクセル、合計2400万画素以下にしてください。")
                return self.reply(201, self.server.bridge.start(workflow, raw, ext))
            bits = url.path.split("/")
            if len(bits) == 5 and bits[:3] == ["", "api", "jobs"] and bits[4] == "cancel" and ID.fullmatch(bits[3]):
                return self.reply(200, self.server.bridge.cancel(bits[3]))
            return self.reply(404, {"error": "指定の機能がありません。"})
        except (ValueError, KeyError) as exc:
            return self.reply(400, {"error": str(exc)})
        except (RuntimeError, OSError, TimeoutError) as exc:
            return self.reply(502, {"error": str(exc) or "ComfyUIに処理を依頼できませんでした。"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=7886)
    parser.add_argument("--comfy-port", type=int, default=8188)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--mock-label", action="store_true", help="Mark an explicitly configured test instance in the UI")
    opt = parser.parse_args()
    if not 1024 <= opt.port <= 65535 or not 1024 <= opt.comfy_port <= 65535 or opt.port == opt.comfy_port:
        parser.error("Choose different loopback ports between 1024 and 65535.")
    try:
        server = StudioServer(opt.port, opt.comfy_port, opt.mock_label)
    except OSError as exc:
        parser.exit(2, f"Could not open port {opt.port}: {exc}. Try --port 7887.\n")
    url = f"http://127.0.0.1:{opt.port}/"
    print(f"Nozomi PC Studio: {url}\nUsing existing ComfyUI at 127.0.0.1:{opt.comfy_port}. Ctrl+C to stop this window.", flush=True)
    if not opt.no_browser:
        threading.Timer(.4, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()


from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import os
import unittest
from unittest.mock import patch

from model_location import candidate_locations, detect_model_location, fetch_system_stats


def portable(root: Path) -> Path:
    (root / "models" / "checkpoints").mkdir(parents=True)
    for name in ("main.py", "nodes.py"):
        (root / name).touch()
    return root


def stats(*argv):
    return {"system": {"argv": list(map(str, argv)), "comfyui_version": "0.49.0"}}


@contextmanager
def serve(body, redirect=False):
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.path)
            payload = json.dumps(body).encode("utf-8")
            self.send_response(302 if redirect else 200)
            if redirect:
                self.send_header("Location", "/secret")
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server.server_port, seen
        finally:
            server.shutdown()
            thread.join(timeout=2)


class ModelLocationTests(unittest.TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.tmp = Path(self.directory.name).resolve()
        self.work = self.tmp / "work"
        self.work.mkdir()
        self.home = self.tmp / "user"
        self.home.mkdir()
        self.context = {"here": self.work, "home": self.home}

    def test_authentic_local_entrypoint_and_base_directory(self):
        root = portable(self.tmp / "GPU" / "ComfyUI")
        userbase = self.tmp / "custom base"
        (userbase / "models" / "checkpoints").mkdir(parents=True)
        config = root / "extra_model_paths.yaml"
        config.write_text("evil: !!python/object:unknown\n", encoding="utf-8")
        supplied = self.tmp / "extra.yaml"
        supplied.touch()
        argv = stats(root / "main.py", "--base-directory", userbase, "--extra-model-paths-config", supplied)
        with serve(argv) as (port, seen):
            with patch.dict(os.environ, {"HTTP_PROXY": "http://127.0.0.1:1"}):
                loc = detect_model_location(port=port, **self.context)
        self.assertEqual(seen, ["/system_stats"])
        self.assertEqual(loc.comfy_root, root)
        self.assertEqual(loc.checkpoints, userbase / "models" / "checkpoints")
        self.assertEqual(loc.source, "live-base-directory")
        self.assertEqual(loc.extra_model_paths, (config, supplied))
        self.assertIn("!!python", config.read_text())

    def test_redirect_and_wrong_port_are_not_followed(self):
        with serve({}, redirect=True) as (port, seen):
            self.assertEqual(fetch_system_stats(port), {})
        self.assertEqual(seen, ["/system_stats"])
        with self.assertRaises(ValueError):
            fetch_system_stats(65536)

    def test_fake_marker_or_relative_argv_is_not_used(self):
        fake = self.tmp / "fake"
        (fake / "models" / "checkpoints").mkdir(parents=True)
        (fake / "main.py").touch()
        for data in (
            stats(fake / "main.py"),
            stats("ComfyUI/main.py"),
            {"system": {"argv": [str(fake / "main.py")]}},
            stats("sh -c '/tmp/not-executed'"),
        ):
            self.assertIsNone(detect_model_location(stats=data, **self.context))

    def test_explicit_verified_root_or_model_directory_isolated_from_server(self):
        root = portable(self.tmp / "Local")
        standalone = self.tmp / "custom_model_storage"
        (standalone / "checkpoints").mkdir(parents=True)
        with patch("model_location.fetch_system_stats", side_effect=AssertionError("network not expected")):
            a = detect_model_location(explicit=root, **self.context)
            b = detect_model_location(explicit=standalone, **self.context)
            c = detect_model_location(explicit=self.tmp / "typo", **self.context)
        self.assertEqual(a.comfy_root, root)
        self.assertEqual(b.checkpoints, standalone / "checkpoints")
        self.assertIsNone(b.comfy_root)
        self.assertIsNone(c)

    def test_ambiguous_installs_require_explicit_selection(self):
        a = portable(self.work / "ComfyUI")
        b = portable(self.home / "Documents" / "ComfyUI")
        order = candidate_locations(stats={}, **self.context)
        self.assertEqual({q.comfy_root for q in order}, {a, b})
        self.assertIsNone(detect_model_location(stats={}, **self.context))
        self.assertEqual(detect_model_location(stats=stats(b / "main.py"), **self.context).comfy_root, b)

    def test_native_relative_entrypoint_can_use_verified_portable_listener(self):
        standalone = self.tmp / "Portable"
        root = portable(standalone / "ComfyUI")
        exe = standalone / "python_embeded" / "python.exe"
        exe.parent.mkdir()
        exe.touch()
        with patch("model_location._windows_listener_executable", return_value=exe) as query:
            loc = detect_model_location(port=6667, stats=stats("ComfyUI/main.py"), **self.context)
        query.assert_called_once_with(6667)
        self.assertEqual(loc.comfy_root, root)
        self.assertEqual(loc.source, "live-portable-owner")

    def test_owner_lookup_not_used_without_native_relative_entrypoint(self):
        root = portable(self.tmp / "independent" / "ComfyUI")
        with patch("model_location._windows_listener_executable") as query:
            self.assertIsNone(detect_model_location(stats={}, **self.context))
            self.assertIsNone(detect_model_location(stats=stats("python.exe"), **self.context))
            self.assertEqual(detect_model_location(stats=stats(root / "main.py"), **self.context).comfy_root, root)
        query.assert_not_called()

    def test_base_argument_equals_form_and_remote_paths_rejected(self):
        base = self.tmp / "data"
        (base / "models" / "checkpoints").mkdir(parents=True)
        loc = detect_model_location(stats=stats("main.py", f"--base-directory={base}"), **self.context)
        self.assertEqual(loc.checkpoints, base / "models" / "checkpoints")
        self.assertIsNone(detect_model_location(explicit=r"\\example.invalid\models", **self.context))
        self.assertIsNone(detect_model_location(explicit="//example.invalid/models", **self.context))


if __name__ == "__main__":
    unittest.main()

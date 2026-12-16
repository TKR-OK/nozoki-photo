#!/usr/bin/env python3
"""Installer CLI/package integration. No GPU, Windows, or production downloads required."""
from contextlib import contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path, PurePosixPath
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.parse import urlsplit
import zipfile

PC = Path(__file__).resolve().parent
ROOT = PC.parent
MODEL_FILES = {
    "hunyuan3d-dit-v2_fp16.safetensors": ("checkpoints", "Hunyuan-3D-2.0"),
    "pixal3d_int8_convrot.safetensors": ("diffusion_models", "Pixal3D"),
    "trellis_2_shape_vae_bf16.safetensors": ("vae", "Pixal3D"),
    "trellis_2_texture_vae_bf16.safetensors": ("vae", "Pixal3D"),
    "dino_v3_L_naf_fp32.safetensors": ("clip_vision", "Pixal3D"),
    "moge_2_vitl_normal_fp16.safetensors": ("geometry_estimation", "MoGe"),
    "birefnet.safetensors": ("background_removal", "BiRefNet"),
}


def run(script, *args, env=None):
    return subprocess.run([sys.executable, "-B", str(script), *map(str, args)],
                          cwd=script.parent, text=True, encoding="utf-8", errors="replace",
                          env=env, capture_output=True, timeout=20)


def combined(proc):
    return proc.stdout + proc.stderr


def comfy_root(parent):
    root = parent / "ComfyUI example from ZIP"
    root.mkdir()
    for name in ("comfy", "models", "custom_nodes", "comfy_extras"):
        (root / name).mkdir()
    (root / "models" / "checkpoints").mkdir()
    for marker in ("main.py", "nodes.py", "folder_paths.py", "requirements.txt"):
        (root / marker).write_text("# fixture; not an actual ComfyUI installation\n", encoding="utf-8")
    return root


def no_network_env():
    # Deliberate poison proxy for dry-run. Test rejects any dependency on downloads.
    env = os.environ.copy()
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        env[key] = "http://127.0.0.1:1"
    env["NO_PROXY"] = env["no_proxy"] = "127.0.0.1,localhost"
    env["PYTHONUTF8"] = "1"
    return env


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def loopback_http(port, path, payload=None):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        c.request("GET" if payload is None else "POST", path,
                  None if payload is None else json.dumps(payload),
                  {} if payload is None else {"Content-Type": "application/json"})
        r = c.getresponse()
        return r.status, r.read()
    finally:
        c.close()


@contextmanager
def server(script, *args, port, path):
    child = subprocess.Popen([sys.executable, "-B", str(script), *map(str, args)],
                             cwd=script.parent, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, env=no_network_env())
    try:
        for _ in range(70):
            if child.poll() is not None:
                raise AssertionError(f"{script.name} exited early: {child.returncode}")
            try:
                if loopback_http(port, path)[0] == 200:
                    break
            except (ConnectionError, OSError):
                pass
            time.sleep(.06)
        else:
            raise AssertionError(f"{script.name} did not listen on loopback")
        yield
    finally:
        if child.poll() is None:
            child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


class InstallerCliTest(unittest.TestCase):
    def test_manifest_matches_native_graphs_and_official_sources(self):
        expected = {}
        for name in ("hunyuan-shape", "pixal3d"):
            graph = json.loads((PC / "workflows" / (name + ".json")).read_text(encoding="utf-8"))
            expected[name] = {
                v for node in graph.values() for v in node["inputs"].values()
                if isinstance(v, str) and v.endswith(".safetensors")
            }
        self.assertEqual(expected["hunyuan-shape"], {"hunyuan3d-dit-v2_fp16.safetensors"})
        self.assertEqual(expected["pixal3d"], set(MODEL_FILES) - expected["hunyuan-shape"])
        manifest = json.loads((PC / "workflows" / "model-manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["schema"], 1)
        self.assertEqual(manifest["groups"].keys(), expected.keys())
        for label, models in manifest["groups"].items():
            self.assertEqual(len(models), len(expected[label]))
            self.assertEqual({m["file"] for m in models}, expected[label])
            for model in models:
                file, folder, url = (model[k] for k in ("file", "folder", "url"))
                wanted_folder, repo = MODEL_FILES[file]
                self.assertIn(folder, (wanted_folder, "models/" + wanted_folder))
                parts = urlsplit(url)
                self.assertEqual((parts.scheme, parts.netloc), ("https", "huggingface.co"))
                self.assertTrue(parts.path.startswith(f"/Comfy-Org/{repo}/resolve/"), url)
                self.assertRegex(parts.path.split("/")[4], r"^[0-9a-f]{40}$")
                self.assertEqual(parts.path.rsplit("/", 1)[-1], file)
                self.assertFalse(parts.query or parts.fragment)
                self.assertIsInstance(model["size"], int)
                self.assertGreater(model["size"], 100_000)
                self.assertRegex(model["sha256"], r"^[0-9a-f]{64}$")

    def test_dry_run_selects_models_and_never_changes_root(self):
        with tempfile.TemporaryDirectory(prefix="nozomi-install-qa-") as raw:
            root = comfy_root(Path(raw))
            sentinel = root / "models" / "existing-file.bin"
            sentinel.write_bytes(b"DO NOT TOUCH")
            files_before = {x.relative_to(root) for x in root.rglob("*")}
            for mode in ("hunyuan", "pixal", "both"):
                with self.subTest(mode=mode):
                    out = run(PC / "install-models.py", "--comfy-dir", root, "--mode", mode,
                              "--dry-run", env=no_network_env())
                    self.assertEqual(out.returncode, 0, combined(out))
                    visible = {f for f in MODEL_FILES if f in combined(out)}
                    expected = set(MODEL_FILES)
                    hy = {"hunyuan3d-dit-v2_fp16.safetensors"}
                    self.assertEqual(visible, expected if mode == "both" else hy if mode == "hunyuan" else expected-hy, combined(out))
                    self.assertEqual({x.relative_to(root) for x in root.rglob("*")}, files_before)
                    self.assertEqual(sentinel.read_bytes(), b"DO NOT TOUCH")

    def test_invalid_root_is_rejected_without_making_folders(self):
        with tempfile.TemporaryDirectory(prefix="not-comfy-") as raw:
            root = Path(raw)
            for candidate in (root, root/"missing"):
                with self.subTest(candidate=candidate):
                    out = run(PC / "install-models.py", "--comfy-dir", candidate, "--mode", "hunyuan",
                              "--dry-run", env=no_network_env())
                    self.assertNotEqual(out.returncode, 0, combined(out))
                    self.assertIn("ComfyUI", combined(out))
                    self.assertNotIn("Traceback", combined(out))
            self.assertEqual(list(root.iterdir()), [])


class ZipIntegrationTest(unittest.TestCase):
    def test_zip_extracts_and_studio_refreshes_mock_availability(self):
        with tempfile.TemporaryDirectory(prefix="Nozomi ZIP fixture with spaces ") as raw:
            root = Path(raw)
            zip_path = root / "Nozomi-tmp.zip"
            result = run(PC / "package-studio.py", zip_path)
            self.assertEqual(result.returncode, 0, combined(result))
            with zipfile.ZipFile(zip_path) as z:
                self.assertIsNone(z.testzip())
                paths = [PurePosixPath(x) for x in z.namelist()]
                self.assertTrue(all(not p.is_absolute() and ".." not in p.parts and
                                    len(p.parts) >= 2 for p in paths))
                prefixes = {p.parts[0] for p in paths}
                self.assertEqual(prefixes, {"Nozomi-PC-Studio-1.7.1"})
                prefix = prefixes.pop()
                payload = {str(PurePosixPath(*p.parts[1:])) for p in paths}
                self.assertTrue({"Start-Nozomi.cmd", "pc/Start-Nozomi.cmd", "pc/install-models.py",
                                 "pc/run-studio.py", "pc/comfy_bridge.py", "pc/workflows/model-manifest.json", "characters/field-suit.glb",
                                 "characters/viewer.mjs", "pc/studio/index.html"} <= payload)
                self.assertTrue({"Install-Nozomi-Models.cmd", "Install-Nozomi-Pixal3D.cmd", "pc/Install-Nozomi-Models.cmd"} <= payload)
                self.assertIn(b'call "%~dp0pc\\Install-Nozomi-Models.cmd"', z.read(prefix + "/Install-Nozomi-Models.cmd"))
                self.assertIn(b'call "%~dp0pc\\Install-Nozomi-Models.cmd" --mode pixal %*\r\n',
                              z.read(prefix + "/Install-Nozomi-Pixal3D.cmd"))
                self.assertFalse(any(x.endswith((".safetensors", ".ckpt", ".gguf", ".exe", ".dll"))
                                     for x in payload), payload)
                self.assertIn(b'call "%~dp0pc\\Start-Nozomi.cmd" %*\r\n', z.read(prefix + "/Start-Nozomi.cmd"))
                z.extractall(root)
            package = root / prefix / "pc"
            installer = package / "install-models.py"
            comfy = comfy_root(root)
            opts = ("--comfy-dir", comfy, "--mode", "hunyuan")
            out = run(installer, *opts, "--dry-run", env=no_network_env())
            self.assertEqual(out.returncode, 0, combined(out))
            self.assertIn("hunyuan3d-dit-v2_fp16.safetensors", combined(out))

            # Existing-file happy path, not a download: tiny synthetic file and its local
            # SHA in the extracted scratch copy only. The shipped manifest stays untouched.
            manifest_path = package / "workflows" / "model-manifest.json"
            clone = json.loads(manifest_path.read_text(encoding="utf-8"))
            entry = clone["groups"]["hunyuan-shape"][0]
            tiny = b"Nozomi test fixture: not model weights\n"
            entry.update(size=len(tiny), sha256=hashlib.sha256(tiny).hexdigest())
            manifest_path.write_text(json.dumps(clone), encoding="utf-8")
            existing = comfy / "models" / entry["folder"] / entry["file"]
            existing.write_bytes(tiny)
            stamp = existing.stat().st_mtime_ns

            mock, studio = free_port(), free_port()
            while studio == mock:
                studio = free_port()
            with server(PC / "mock_comfy.py", "--port", mock, port=mock, path="/mock/state"):
                self.assertEqual(loopback_http(mock, "/mock/mode", {"mode": "missing-models"})[0], 200)
                with server(package / "run-studio.py", "--port", studio, "--comfy-port", mock,
                            "--no-browser", "--mock-label", port=studio, path="/api/status"):
                    self.assertEqual(loopback_http(studio, "/")[0], 200)
                    missing = json.loads(loopback_http(studio, "/api/status")[1])
                    self.assertTrue(missing["connected"] and missing["mock"])
                    self.assertTrue(missing["workflows"])
                    self.assertTrue(all(not w["available"] for w in missing["workflows"]))
                    not_visible = run(installer, *opts, "--comfy-port", mock, env=no_network_env())
                    self.assertEqual(not_visible.returncode, 0, combined(not_visible))
                    self.assertIn("検証済み・変更なし", combined(not_visible))
                    self.assertIn("PC Studioの「再チェック」", combined(not_visible))
                    self.assertEqual(loopback_http(mock, "/mock/mode", {"mode": "ok"})[0], 200)
                    available = json.loads(loopback_http(studio, "/api/status")[1])
                    self.assertTrue(all(w["available"] for w in available["workflows"]), available)
                    visible = run(installer, *opts, "--comfy-port", mock, env=no_network_env())
                    self.assertEqual(visible.returncode, 0, combined(visible))
                    self.assertIn("全ての指定モデル・ノードを確認", combined(visible))
                    self.assertEqual(existing.read_bytes(), tiny)
                    self.assertEqual(existing.stat().st_mtime_ns, stamp)
                    self.assertFalse(existing.with_suffix(".safetensors.part").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)

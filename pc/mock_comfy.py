#!/usr/bin/env python3
"""QA only. Loopback fake ComfyUI server: no GPU, no generated model or retained image bytes.

Native API wire references (Comfy-Org):
  https://github.com/Comfy-Org/ComfyUI/blob/master/server.py
  https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_save_3d.py
  https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/saveMesh.ts
See the separate /mock/* controls used by tests/comfy-browser.cjs.
"""
import argparse
from email.parser import BytesParser
from email.policy import default
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path, PurePosixPath
import re
import threading
import time
from urllib.parse import parse_qs, unquote, urlsplit
import uuid

ROOT = Path(__file__).resolve().parents[1]
OTHER_PENDING = "00000000-0000-4000-8000-000000000001"
OTHER_RUNNING = "00000000-0000-4000-8000-000000000002"
MUTABLE = {"LoadImage": {"image"}, "SaveGLB": {"filename_prefix"},
           "Save3DAdvanced": {"filename_prefix"}}
SEEDS = {"seed", "noise_seed"}
MODES = {"ok", "hold", "missing-models", "bad-queue", "submit-error",
         "execution-error", "unavailable", "alien-history"}
MODEL_EXT = (".safetensors", ".gguf", ".pt", ".pth", ".ckpt", ".bin")
LIMIT = 35 * 1024 * 1024


def is_prompt(value):
    return (isinstance(value, dict) and bool(value)
            and all(isinstance(k, str) and k.isdigit() and isinstance(v, dict)
                    and isinstance(v.get("class_type"), str) and isinstance(v.get("inputs"), dict)
                    for k, v in value.items()))


def nested_prompt(value):
    if is_prompt(value):
        return value
    if isinstance(value, dict):
        for sub in value.values():
            graph = nested_prompt(sub)
            if graph:
                return graph
    return None


def build_catalog(path):
    templates, nodes, models = {}, {}, {}
    for fp in sorted(path.glob("*.json")):
        graph = nested_prompt(json.loads(fp.read_text(encoding="utf-8")))
        if not graph:
            continue
        templates[fp.stem] = graph
        for node in graph.values():
            name = node["class_type"]
            required = nodes.setdefault(name, {})
            for k, v in node["inputs"].items():
                if isinstance(v, str) and v.lower().endswith(MODEL_EXT):
                    models.setdefault((name, k), set()).add(v)
                    required[k] = [[v]]
                else:
                    dtype = ("BOOLEAN" if isinstance(v, bool)
                             else "INT" if isinstance(v, int)
                             else "FLOAT" if isinstance(v, float)
                             else "*" if isinstance(v, list) else "STRING")
                    required.setdefault(k, [dtype])
    if not templates:
        raise SystemExit(f"No native API graph templates found in {path}")
    for (cls, key), names in models.items():
        nodes[cls][key] = [sorted(names)]
    return templates, nodes, models


def expected_template(graph, templates):
    for name, wanted in templates.items():
        if set(graph) != set(wanted):
            continue
        for identifier, node in wanted.items():
            cls = node["class_type"]
            submitted = graph[identifier]
            if submitted.get("class_type") != cls:
                break
            actual = submitted.get("inputs")
            if not isinstance(actual, dict) or set(actual) != set(node["inputs"]):
                break
            if any(actual[k] != v for k, v in node["inputs"].items()
                   if k not in (MUTABLE.get(cls, set()) | SEEDS)):
                break
        else:
            return name
    return None


class State:
    def __init__(self, path):
        self.templates, self.nodes, self.models = build_catalog(path)
        self.fixture = (ROOT / "characters" / "field-suit.glb").read_bytes()
        self.lock = threading.RLock()
        self.reset("ok")

    def reset(self, mode):
        self.mode = mode
        self.uploads = {}
        self.jobs = {}
        self.cancels = []
        self.views = []
        self.rejected = []
        self.unrelated = [OTHER_RUNNING, OTHER_PENDING]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ComfyUI-MOCK-QA/1"
    state: State

    def reply(self, status=200, obj=None, binary=None):
        body = binary if binary is not None else (b"" if obj is None else
                 json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Nozomi-QA-Fixture", "FAKE GPU - NO GENERATED 3D")
        if binary is not None:
            self.send_header("Content-Type", "model/gltf-binary")
        elif obj is not None:
            self.send_header("Content-Type", "application/json")
        self.end_headers()
        if body:
            try:
                self.wfile.write(body)
            except BrokenPipeError:
                pass

    def body(self):
        size = int(self.headers.get("Content-Length", "-1"))
        if not 0 <= size <= LIMIT:
            raise ValueError("Invalid test body size")
        return self.rfile.read(size)

    def object_info(self):
        out = {}
        for name, inputs in self.state.nodes.items():
            required = dict(inputs)
            if self.state.mode == "missing-models":
                for cls, key in self.state.models:
                    if cls == name:
                        required[key] = [[]]
            out[name] = {"name": name, "display_name": name, "python_module": "nodes", "input": {"required": required, "optional": {}},
                         "output_node": name in ("SaveGLB", "Save3DAdvanced"), "category": "Nozomi QA fixture"}
        return out

    def queue(self):
        running, pending = [], []
        if self.state.mode == "hold":
            if OTHER_RUNNING in self.state.unrelated:
                running.append([-2, OTHER_RUNNING, {}, {}, []])
            if OTHER_PENDING in self.state.unrelated:
                pending.append([-1, OTHER_PENDING, {}, {}, []])
        for index, (pid, j) in enumerate(self.state.jobs.items(), 1):
            if j["cancelled"]:
                continue
            phase = self.phase(j)
            target = pending if phase == "queued" else running if phase == "running" else None
            if target is not None:
                target.append([index, pid, j["graph"], {}, [j["save"]]])
        return {"queue_running": running, "queue_pending": pending}

    def phase(self, job):
        if job["cancelled"]:
            return "cancelled"
        t = time.monotonic() - job["start"]
        if self.state.mode in ("hold", "bad-queue") or t < .75:
            return "queued"
        return "running" if t < 2.75 else "finished"

    def do_GET(self):
        u = urlsplit(self.path)
        resource = unquote(u.path)
        if resource.startswith("/api/"):
            resource = resource[4:]
        s = self.state
        with s.lock:
            if resource == "/mock/state":
                jobs = {k: {"template": j["template"], "load": j["load"], "save": j["save"],
                            "filename": j["filename"], "folder": j["folder"], "phase": self.phase(j)}
                        for k, j in s.jobs.items()}
                return self.reply(obj={"fakeGpu": True, "mode": s.mode, "uploads": s.uploads, "jobs": jobs,
                                       "cancels": s.cancels, "unrelated": s.unrelated,
                                       "views": s.views, "rejected": s.rejected})
            if s.mode == "unavailable":
                return self.reply(503, {"error": "QA attached instance unavailable"})
            if resource == "/system_stats":
                return self.reply(obj={"system": {"os": "qa", "comfyui_version": "0.49.0",
                                                  "python_version": "QA only", "embedded_python": False},
                                       "devices": [{"name": "FAKE GPU (QA only; no inference)", "type": "cuda",
                                                    "index": 0, "vram_total": 12*1024**3,
                                                    "vram_free": 9*1024**3}]})
            if resource == "/object_info":
                return self.reply(obj=self.object_info())
            if resource.startswith("/object_info/"):
                name = resource.rsplit("/", 1)[1]
                return self.reply(obj={name: self.object_info()[name]} if name in s.nodes else {})
            if resource == "/queue":
                if s.mode == "bad-queue":
                    return self.reply(obj={"queue_pending": "invalid", "queue_running": None})
                return self.reply(obj=self.queue())
            if resource.startswith("/history/"):
                pid = resource.rsplit("/", 1)[1]
                j = s.jobs.get(pid)
                if not j or self.phase(j) != "finished":
                    return self.reply(obj={})
                if s.mode == "execution-error":
                    return self.reply(obj={pid: {
                        "status": {"status_str": "error", "completed": False,
                                   "messages": [["execution_error", {"prompt_id": pid,
                                       "node_id": j["save"], "exception_message": "QA-only model failure"}]]},
                        "outputs": {},
                    }})
                f = "different-job_00001_.glb" if s.mode == "alien-history" else j["filename"]
                return self.reply(obj={pid: {"status": {"status_str": "success", "completed": True, "messages": []},
                                             "outputs": {j["save"]: {"3d": [{"filename": f, "subfolder": j["folder"], "type": "output"}]}}}})
            if resource == "/view":
                args = parse_qs(u.query, keep_blank_values=True)
                name, folder, kind = (args.get(key, [""])[0] for key in ("filename", "subfolder", "type"))
                if kind != "output" or not any(j["filename"] == name and j["folder"] == folder
                       and self.phase(j) == "finished" for j in s.jobs.values()):
                    return self.reply(404, {"error": "Not an output of this QA job"})
                s.views.append({"filename": name, "subfolder": folder, "type": kind})
                return self.reply(binary=s.fixture)
            return self.reply(404, {"error": "Unsupported QA GET"})

    def post_image(self, raw):
        msg = BytesParser(policy=default).parsebytes(
            b"Content-Type: " + self.headers.get("Content-Type", "").encode("ascii") +
            b"\r\nMIME-Version: 1.0\r\n\r\n" + raw)
        image, opts = None, {}
        for part in msg.iter_parts():
            field = part.get_param("name", header="content-disposition")
            if field == "image":
                image = (part.get_filename() or "", part.get_payload(decode=True))
            else:
                opts[field] = part.get_content().strip()
        if not image or opts.get("type", "input") != "input":
            raise ValueError("Missing native multipart image field")
        name, data = image
        subfolder = opts.get("subfolder", "")
        if not (name and name == PurePosixPath(name).name and "\\" not in name and
                (data.startswith(b"\x89PNG\r\n\x1a\n") or data.startswith(b"\xff\xd8\xff"))):
            raise ValueError("Invalid uploaded PNG/JPEG")
        identifier = str(PurePosixPath(subfolder) / name)
        if identifier.startswith("/") or ".." in PurePosixPath(identifier).parts:
            raise ValueError("Invalid test subfolder")
        self.state.uploads[identifier] = {"name": name, "subfolder": subfolder,
                                           "size": len(data), "type": "input"}
        self.reply(obj={"name": name, "subfolder": subfolder, "type": "input"})

    def post_prompt(self, obj):
        s = self.state
        if s.mode == "submit-error":
            return self.reply(400, {"error": {"type": "prompt_outputs_failed_validation",
                                               "message": "QA rejected this mock prompt"}, "node_errors": {}})
        graph = obj.get("prompt")
        template = expected_template(graph, s.templates) if is_prompt(graph) else None
        if not template:
            raise ValueError("Native prompt graph differed from a shipped template")
        by_type = {node["class_type"]: (k, node["inputs"]) for k, node in graph.items()}
        load = by_type["LoadImage"][1]["image"]
        if load not in s.uploads:
            raise ValueError("LoadImage did not reference this submitted native upload identifier")
        save_kind = "SaveGLB" if "SaveGLB" in by_type else "Save3DAdvanced"
        save, save_inputs = by_type[save_kind]
        prefix = PurePosixPath(save_inputs["filename_prefix"])
        # Accept allowlisted platform folder prefixes, and prevent the QA mock modeling an arbitrary file.
        if prefix.is_absolute() or ".." in prefix.parts or not re.fullmatch(r"[a-zA-Z0-9_.-]+", prefix.name):
            raise ValueError("Invalid SaveGLB filename_prefix")
        pid = obj.get("prompt_id") or str(uuid.uuid4())
        uuid.UUID(pid)
        s.jobs[pid] = {"template": template, "graph": graph, "load": load, "save": save,
                       "filename": f"{prefix.name}_00001" + ("_" if save_kind == "SaveGLB" else "") + ".glb",
                       "folder": "" if prefix.parent == PurePosixPath(".") else str(prefix.parent),
                       "start": time.monotonic(), "cancelled": False}
        return self.reply(obj={"prompt_id": pid, "number": len(s.jobs), "node_errors": {}})

    def do_POST(self):
        resource = urlsplit(self.path).path
        if resource.startswith("/api/"):
            resource = resource[4:]
        s = self.state
        try:
            raw = self.body()
            with s.lock:
                if resource == "/upload/image":
                    return self.post_image(raw)
                obj = json.loads(raw)
                if resource == "/mock/mode":
                    if obj.get("mode") not in MODES:
                        raise ValueError("Unknown mock mode")
                    s.reset(obj["mode"])
                    return self.reply(obj={"mode": s.mode, "fakeGpu": True})
                if resource == "/prompt":
                    return self.post_prompt(obj)
                if resource == "/queue":
                    ids = obj.get("delete", [])
                    s.cancels.append(obj)
                    if obj.get("clear"):
                        s.unrelated = [pid for pid in s.unrelated if pid == OTHER_RUNNING]
                        ids = [*ids, *s.jobs]
                    for pid in ids:
                        if pid in s.jobs and self.phase(s.jobs[pid]) == "queued":
                            s.jobs[pid]["cancelled"] = True
                        elif pid == OTHER_PENDING and pid in s.unrelated:
                            s.unrelated.remove(pid)
                    return self.reply()
                if resource == "/interrupt":
                    s.cancels.append(obj)
                    pid = obj.get("prompt_id")
                    if not pid or pid == OTHER_RUNNING:
                        s.unrelated = [i for i in s.unrelated if i != OTHER_RUNNING]
                    for key, job in s.jobs.items():
                        if (not pid or key == pid) and self.phase(job) == "running":
                            job["cancelled"] = True
                    return self.reply()
                return self.reply(404, {"error": "Unsupported QA POST"})
        except (ValueError, KeyError, TypeError) as error:
            with s.lock:
                s.rejected.append({"path": resource, "reason": str(error)})
            return self.reply(400, {"error": {"type": "qa_validation_error", "message": str(error)}, "node_errors": {}})


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=18188)
    p.add_argument("--workflows", type=Path, default=ROOT / "pc" / "workflows")
    args = p.parse_args()
    Handler.state = State(args.workflows)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"FAKE GPU / QA ONLY / no 3D inference at http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

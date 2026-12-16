"""Nozomi's fixed, local ComfyUI workflow transport. Standard library only."""
import copy
import http.client
import json
import re
import struct
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlencode

MAX_IMAGE = 16 * 1024 * 1024
MAX_GLB = 48 * 1024 * 1024
MAX_JSON = 16 * 1024 * 1024
ALLOWED = frozenset((
    "LoadImage", "ImageOnlyCheckpointLoader", "CLIPVisionEncode",
    "Hunyuan3Dv2Conditioning", "EmptyLatentHunyuan3Dv2", "ModelSamplingAuraFlow",
    "KSampler", "VAEDecodeHunyuan3D", "VoxelToMesh", "SaveGLB",
    "CLIPVisionLoader", "LoadMoGeModel", "MoGeInference", "EmptyTrellis2LatentStructure",
    "Trellis2ShapeStage", "VaeDecodeShapeTrellis", "VaeDecodeTextureTrellis",
    "Trellis2UpsampleStage", "Trellis2TextureStage", "ModelSamplingSD3", "VAELoader",
    "VaeDecodeStructureTrellis2", "RescaleCFG", "BakeTextureFromVoxel", "DecimateMesh",
    "RemoveBackground", "LoadBackgroundRemovalModel", "UnwrapMesh", "CFGOverride",
    "GetMeshInfo", "ApplyTextureToMesh", "BakeNormalMapFromMesh", "BakeAmbientOcclusion",
    "MeshSmoothNormals", "RemeshMesh", "MoGeGeometryToFOV", "MeshToFile3D",
    "Pixal3DConditioning", "ImageCropToMask", "UNETLoader", "Save3DAdvanced",
))
KEY = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}\Z")
SAFE_LITERAL = re.compile(r"[\w .+()#\-]*\Z")


def _validate_glb(data):
    if len(data) < 28 or len(data) > MAX_GLB:
        raise RuntimeError("GLBのサイズが取得可能な範囲外です。")
    magic, version, size, jlen, tag = struct.unpack_from("<4sIII4s", data)
    if (magic, version, size, tag) != (b"glTF", 2, len(data), b"JSON") or jlen % 4 or jlen > 4 * 1024 * 1024 or 20 + jlen + 8 > size:
        raise RuntimeError("ComfyUIの出力は埋め込みGLB 2.0ではありません。")
    off = 20 + jlen
    blen, btag = struct.unpack_from("<I4s", data, off)
    if blen % 4 or btag != b"BIN\0" or off + 8 + blen != size:
        raise RuntimeError("GLBの埋め込みバッファが破損しています。")
    try:
        value = json.loads(data[20:off].decode("utf-8"))
        if value.get("asset", {}).get("version") != "2.0":
            raise ValueError()
        stack = [value]
        while stack:
            cur = stack.pop()
            if isinstance(cur, dict):
                if "uri" in cur:
                    raise ValueError()
                stack.extend(cur.values())
            elif isinstance(cur, list):
                stack.extend(cur)
    except (ValueError, AttributeError, RecursionError) as exc:
        raise RuntimeError("GLBが破損、または外部参照を含みます。") from exc
    return data


class ComfyBridge:
    def __init__(self, port=8188, workflow_dir=None):
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("ComfyUIポートが不正です。")
        self.port = port
        self.directory = Path(workflow_dir or Path(__file__).with_name("workflows")).resolve()
        self.jobs = {}
        self.lock = threading.RLock()
        self.starts = threading.Lock()

    def _request(self, path, method="GET", body=None, headers=None, cap=MAX_JSON, timeout=8):
        # Explicit loopback connection: http.client does not use environment proxies
        # or follow redirects, and callers never supply an origin.
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            with conn.getresponse() as reply:
                if reply.status != 200:
                    raise RuntimeError(f"ComfyUIの応答エラー ({reply.status})。")
                size = reply.getheader("Content-Length")
                if size and (not size.isdecimal() or int(size) > cap):
                    raise RuntimeError("ComfyUIの応答が大きすぎます。")
                output = reply.read(cap + 1)
                if len(output) > cap:
                    raise RuntimeError("ComfyUIの応答が大きすぎます。")
                return output
        except (OSError, http.client.HTTPException) as exc:
            raise RuntimeError("PCのComfyUIへ接続できないか、応答が途切れました。") from exc
        finally:
            conn.close()

    def _json(self, path, payload=None, allow_empty=False):
        method = "GET" if payload is None else "POST"
        headers = {"Content-Type": "application/json"} if payload is not None else {}
        body = json.dumps(payload).encode() if payload is not None else None
        raw = self._request(path, method, body, headers)
        if not raw and allow_empty:
            return {}
        try:
            value = json.loads(raw)
            if not isinstance(value, dict):
                raise ValueError()
            return value
        except (ValueError, RecursionError) as exc:
            raise RuntimeError("ComfyUIのJSON応答を確認できません。") from exc

    def _template(self, workflow):
        if not isinstance(workflow, str) or not KEY.fullmatch(workflow):
            raise ValueError("ワークフローIDが不正です。")
        file = self.directory / (workflow + ".json")
        if file.is_symlink() or not file.is_file() or file.stat().st_size > 32 * 1024:
            raise ValueError("指定された固定ワークフローは利用できません。")
        try:
            raw = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ValueError("固定ワークフローを読み取れません。") from exc
        if not isinstance(raw,dict):
            raise ValueError("固定ワークフローの形式が不正です。")
        prompt = raw.get("prompt", raw)
        if not isinstance(prompt, dict) or not 2 <= len(prompt) <= 50:
            raise ValueError("固定ワークフローの形式が不正です。")
        loaders, saves = [], []
        for key, node in prompt.items():
            if not re.fullmatch(r"[0-9]{1,6}", key) or not isinstance(node, dict):
                raise ValueError("固定ワークフローのノードが不正です。")
            cls = node.get("class_type")
            inputs = node.get("inputs")
            if cls not in ALLOWED or not isinstance(inputs, dict):
                raise ValueError("許可されていないワークフローのノードがあります。")
            if cls == "LoadImage":
                loaders.append(key)
                if inputs.get("image") != "__IMAGE__":
                    raise ValueError("ワークフローの画像指定が不正です。")
            if cls in ("SaveGLB", "Save3DAdvanced"):
                saves.append(key)
                if inputs.get("filename_prefix") != "__OUTPUT__":
                    raise ValueError("ワークフローの出力指定が不正です。")
            for name, v in inputs.items():
                if isinstance(v, list):
                    valid = len(v)==2 and isinstance(v[0], str) and v[0] in prompt and type(v[1]) is int and 0 <= v[1] <= 16
                elif isinstance(v, str):
                    valid = len(v) <= 120 and bool(SAFE_LITERAL.fullmatch(v)) and ".." not in v
                else:
                    valid = type(v) in (bool, float, int) and -1e15 <= v <= 1e15
                if not valid:
                    raise ValueError("固定ワークフローの入力に未対応の値があります。")
        if len(loaders)!=1 or len(saves)!=1:
            raise ValueError("ワークフローには1つの読込・保存ノードが必要です。")
        return prompt, loaders[0], saves[0], raw.get("label", workflow) if prompt is not raw else workflow

    def _missing(self, prompt, schema):
        missing = set()
        for node in prompt.values():
            cls = node["class_type"]
            meta = schema.get(cls)
            if not isinstance(meta, dict):
                missing.add(cls)
                continue
            module = meta.get("python_module", "")
            if module not in ("nodes", "comfy.nodes") and not re.fullmatch(r"comfy_extras\.[A-Za-z0-9_]+", str(module)):
                missing.add(cls + " (native)")
                continue
            spec = meta.get("input", {})
            required, optional = spec.get("required", {}), spec.get("optional", {})
            given = node["inputs"]
            for name in required.keys() - given.keys():
                missing.add(f"{cls}.{name}")
            for name,v in given.items():
                descriptor = required.get(name, optional.get(name))
                if not descriptor:
                    missing.add(f"{cls}.{name}")
                    continue
                typ = descriptor[0]
                enum = typ if isinstance(typ, list) else None
                if typ == "COMBO" and len(descriptor)>1 and isinstance(descriptor[1],dict):
                    enum = descriptor[1].get("options")
                if isinstance(v, str) and v not in ("__IMAGE__", "__OUTPUT__") and isinstance(enum, list) and v not in enum:
                    missing.add(f"{cls}.{name}: {v}")
        return sorted(missing)

    def status(self):
        states = []
        try:
            info = self._json("/object_info")
            connected, error = True, None
        except RuntimeError as exc:
            connected, error, info = False, str(exc), {}
        for f in sorted(self.directory.glob("*.json")):
            if f.stem == "model-manifest" or not KEY.fullmatch(f.stem):
                continue
            row = {"id": f.stem, "label": f.stem, "available": False, "missing": []}
            try:
                prompt, _, _, label = self._template(f.stem)
                row["label"] = label
                if connected:
                    row["missing"] = self._missing(prompt, info)
                    row["available"] = not row["missing"]
            except (ValueError, TypeError, AttributeError) as exc:
                row["error"] = str(exc)
            states.append(row)
        return {"connected": connected, "workflows": states, **({"error": error} if error else {})}

    def start(self, workflow, imageBytes, ext):
        if not isinstance(imageBytes,(bytes,bytearray)) or not 12 <= len(imageBytes) <= MAX_IMAGE:
            raise ValueError("画像のサイズが対応範囲外です。")
        ext = str(ext).lower().lstrip(".")
        if ext == "jpeg":
            ext = "jpg"
        if not ((ext == "png" and imageBytes[:8] == b"\x89PNG\r\n\x1a\n") or
                (ext == "jpg" and imageBytes[:3] == b"\xff\xd8\xff")):
            raise ValueError("PNGまたはJPEG画像を選んでください。")
        prompt, loader, save, _ = self._template(workflow)
        with self.starts:
            with self.lock:
                for jid in list(self.jobs):
                    if time.monotonic() - self.jobs[jid]["created"] > 48*3600:
                        del self.jobs[jid]
                if len(self.jobs) >= 96:
                    raise RuntimeError("処理履歴の上限です。連携サーバーを再起動してください。")
            missing = self._missing(prompt, self._json("/object_info"))
            if missing:
                raise RuntimeError("必要なComfyUIノード/モデルがありません: " + ", ".join(missing))
            uid = uuid.uuid4().hex
            prefix = "nozomi_" + uid
            name = prefix + "." + ext
            boundary = "nozomi-" + uid
            mime = "image/png" if ext == "png" else "image/jpeg"
            multi = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{name}\"\r\n"
                     f"Content-Type: {mime}\r\n\r\n").encode() + imageBytes + (
                     f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\ninput"
                     f"\r\n--{boundary}--\r\n").encode()
            try:
                uploaded = json.loads(self._request("/upload/image","POST",multi,
                    {"Content-Type":"multipart/form-data; boundary="+boundary},cap=65536,timeout=12))
                if uploaded.get("name")!=name or uploaded.get("subfolder","")!="" or uploaded.get("type")!="input":
                    raise ValueError()
            except (ValueError, AttributeError) as exc:
                raise RuntimeError("ComfyUIが画像の保存先を確認できませんでした。") from exc
            prompt = copy.deepcopy(prompt)
            prompt[loader]["inputs"]["image"] = name
            prompt[save]["inputs"]["filename_prefix"] = prefix
            queued = self._json("/prompt", {"prompt": prompt})
            try:
                nid = str(uuid.UUID(queued["prompt_id"]))
                if nid != queued["prompt_id"]:
                    raise ValueError()
            except (ValueError, TypeError, KeyError, AttributeError) as exc:
                raise RuntimeError("ComfyUIから有効なジョブIDが返りませんでした。") from exc
            with self.lock:
                self.jobs[uid] = {"id":uid,"workflow":workflow,"native":nid,"save":save,"prefix":prefix,
                                  "state":"queued","created":time.monotonic()}
                return self._public(self.jobs[uid])

    def _find(self, uid):
        if not isinstance(uid,str) or uid not in self.jobs:
            raise ValueError("この連携で開始したジョブが見つかりません。")
        return self.jobs[uid]

    @staticmethod
    def _public(job):
        return {key:job[key] for key in ("id","workflow","state","error") if key in job}

    def _queue(self, job):
        q = self._json("/queue")
        if any(not isinstance(q.get(k),list) for k in ("queue_running","queue_pending")):
            raise RuntimeError("ComfyUIのキュー応答が不正です。")
        for key,st in (("queue_running","running"),("queue_pending","queued")):
            if any(isinstance(i,list) and len(i)>1 and i[1]==job["native"] for i in q[key]):
                return st
        return None

    def _history(self, job):
        entry = self._json("/history/"+job["native"]).get(job["native"])
        if not isinstance(entry,dict):
            return False
        status = entry.get("status")
        if not isinstance(status,dict):
            raise RuntimeError("ComfyUIの実行履歴が不正です。")
        if status.get("status_str") != "success" or status.get("completed") is not True:
            job.update(state="failed",error="ComfyUIで生成に失敗しました。PC側の実行ログを確認してください。")
            return True
        outputs = entry.get("outputs")
        node_out = outputs.get(job["save"]) if isinstance(outputs,dict) else None
        out = node_out.get("3d") if isinstance(node_out,dict) else None
        if not isinstance(out,list):
            out = []
        valid = [v for v in out if isinstance(v,dict) and v.get("type")=="output" and v.get("subfolder","")=="" and
                 isinstance(v.get("filename"),str) and re.fullmatch(re.escape(job["prefix"])+r"_[0-9]{1,10}_?\.glb",v["filename"])]
        if len(valid)==1:
            job.update(state="finished",file=valid[0]["filename"])
        else:
            job.update(state="failed",error="今回のジョブのGLB出力を確認できません。")
        return True

    def poll(self, uid):
        with self.lock:
            job = self._find(uid)
            if job["state"] not in ("finished","failed","cancelled") and not self._history(job):
                where = self._queue(job)
                if where:
                    job["state"] = where
                    job.pop("absent",None)
                else:
                    job.setdefault("absent",time.monotonic())
                    if time.monotonic()-job["absent"] > 30:
                        job.update(state="failed",error="ComfyUIのキューまたは履歴に対象ジョブがありません。")
            return self._public(job)

    def cancel(self, uid):
        with self.lock:
            job = self._find(uid)
            report = self.poll(uid)
            if report["state"] == "running":
                raise RuntimeError("実行中の処理は、この画面から安全に停止できません。")
            if report["state"] == "queued":
                self._json("/queue",{"delete":[job["native"]]},allow_empty=True)
                if not self._history(job):
                    where = self._queue(job)
                    if where:
                        job["state"] = where
                        raise RuntimeError("ComfyUIが対象ジョブの停止を確認できませんでした。")
                    job["state"] = "cancelled"
            return self._public(job)

    def result(self, uid):
        with self.lock:
            job = self._find(uid)
            if self.poll(uid)["state"]!="finished":
                raise RuntimeError("生成済みのGLBはまだ取得できません。")
            path = "/view?" + urlencode({"filename":job["file"],"subfolder":"","type":"output"})
        return _validate_glb(self._request(path,cap=MAX_GLB,timeout=12))

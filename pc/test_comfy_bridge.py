import json
import struct
import tempfile
import unittest
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from comfy_bridge import ComfyBridge

IMAGE=b"\x89PNG\r\n\x1a\n"+b"stub"
P={"1":{"class_type":"LoadImage","inputs":{"image":"__IMAGE__"}},
   "2":{"class_type":"ImageOnlyCheckpointLoader","inputs":{"ckpt_name":"model.safetensors"}},
   "3":{"class_type":"SaveGLB","inputs":{"mesh":["2",0],"filename_prefix":"__OUTPUT__"}}}


def glb(uri=None):
    obj={"asset":{"version":"2.0"}}
    if uri is not None: obj["images"]=[{"uri":uri}]
    j=json.dumps(obj).encode();j+=b" "*(-len(j)%4)
    return struct.pack("<4sIII4s", b"glTF",2,32+len(j),len(j),b"JSON")+j+struct.pack("<I4s",4,b"BIN\0")+b"test"


class Fake(ComfyBridge):
    def __init__(self, directory):
        super().__init__(18188,directory)
        self.nid=str(uuid.uuid4())
        self.pending=[]
        self.running=[]
        self.h={}
        self.calls=[]
        self.model="model.safetensors"
        self.out=glb()
        self.prefix=""
    def _request(self,path,method="GET",body=None,headers=None,cap=0,timeout=8):
        self.calls.append((method,path,body))
        if path=="/object_info":
            r={n["class_type"]:{"python_module":"nodes","input":{"required":{k:["STRING"] for k in n["inputs"]}}} for n in P.values()}
            r["ImageOnlyCheckpointLoader"]["input"]["required"]["ckpt_name"]=[[self.model]]
            return json.dumps(r).encode()
        if path=="/upload/image":
            name=body.split(b'filename="')[1].split(b'"')[0].decode()
            return json.dumps({"name":name,"type":"input","subfolder":""}).encode()
        if path=="/prompt":
            sent=json.loads(body)["prompt"]
            self.prefix=sent["3"]["inputs"]["filename_prefix"]
            self.pending.append([2,self.nid])
            return json.dumps({"prompt_id":self.nid}).encode()
        if path.startswith("/history/"): return json.dumps(self.h).encode()
        if path=="/queue" and method=="POST":
            deleted=json.loads(body)["delete"]
            self.pending=[r for r in self.pending if r[1] not in deleted]
            return b""
        if path=="/queue":
            return json.dumps({"queue_pending":self.pending,"queue_running":self.running}).encode()
        if path.startswith("/view?"):
            assert parse_qs(urlparse(path).query)["filename"]==[self.prefix+"_00001_.glb"]
            return self.out
        raise AssertionError(path)
    def finish(self,filename=None,save_id="3"):
        self.pending=[]
        self.h={self.nid:{"status":{"status_str":"success","completed":True},
            "outputs":{save_id:{"3d":[{"type":"output","subfolder":"","filename":filename or self.prefix+"_00001_.glb"}]}}}}


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        Path(self.dir.name,"test.json").write_text(json.dumps(P))
        self.b=Fake(self.dir.name)
    def start(self): return self.b.start("test",IMAGE,"png")["id"]
    def test_preflight_model_and_workflow(self):
        self.assertTrue(self.b.status()["workflows"][0]["available"])
        self.b.model="not-installed.safetensors"
        self.assertFalse(self.b.status()["workflows"][0]["available"])
        with self.assertRaises(RuntimeError): self.start()
        self.assertFalse(any(path=="/upload/image" for _,path,_ in self.b.calls))
        with self.assertRaises(ValueError): self.b.start("../test",IMAGE,"png")
    def test_owned_history_and_result(self):
        jid=self.start()
        self.assertEqual(self.b.poll(jid)["state"],"queued")
        self.b.finish()
        self.assertEqual(self.b.poll(jid)["state"],"finished")
        self.assertEqual(self.b.result(jid),glb())
        self.b.out=glb("https://example.invalid/test.png")
        with self.assertRaises(RuntimeError): self.b.result(jid)
    def test_cancel_is_targeted_and_running_is_untouched(self):
        jid=self.start()
        another=str(uuid.uuid4())
        self.b.pending.append([1,another])
        self.assertEqual(self.b.cancel(jid)["state"],"cancelled")
        self.assertEqual(self.b.pending,[[1,another]])
        jid=self.start()
        self.b.running=[[2,self.b.nid]]
        with self.assertRaises(RuntimeError): self.b.cancel(jid)
        self.assertFalse(any(path=="/interrupt" for _,path,_ in self.b.calls))
        with self.assertRaises(ValueError): self.b.cancel(another)
    def test_refuses_other_output_and_traversal(self):
        jid=self.start()
        self.b.finish("../else.glb")
        self.assertEqual(self.b.poll(jid)["state"],"failed")
        with self.assertRaises(RuntimeError): self.b.result(jid)
        self.assertFalse(any(path.startswith("/view") for _,path,_ in self.b.calls))


if __name__=="__main__":
    unittest.main()

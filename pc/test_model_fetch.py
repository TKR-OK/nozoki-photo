import hashlib
import io
from pathlib import Path
import tempfile
from types import SimpleNamespace
from urllib.error import HTTPError
import unittest

from model_fetch import install_model, ModelFetchError

DATA=b"known payload of fixed weights"
BASE="https://huggingface.co/Comfy-Org/Pixal3D/resolve/"+("a"*40)+"/diffusion_models/"
MODEL={"file":"test.safetensors","folder":"diffusion_models","url":BASE+"test.safetensors",
       "size":len(DATA),"sha256":hashlib.sha256(DATA).hexdigest()}


class Reply(io.BytesIO):
    def __init__(self,data,status=200,headers=None):
        super().__init__(data)
        self.status=status
        self.headers=headers or {}
    def getcode(self):
        return self.status


class Endpoint:
    def __init__(self,*messages):
        self.messages=list(messages)
        self.calls=[]
    def open(self,request,timeout):
        self.calls.append(request)
        msg=self.messages.pop(0)
        if isinstance(msg,Exception):
            raise msg
        return msg


class ModelFetchTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name)/MODEL["folder"]
        self.folder.mkdir()
        self.target=self.folder/MODEL["file"]
        self.part=self.folder/(MODEL["file"]+".part")
    def test_interruption_and_verified_resume(self):
        ep=Endpoint(Reply(DATA[:9],headers={"Content-Length":str(len(DATA))}))
        with self.assertRaisesRegex(ModelFetchError,"途中"):
            install_model(MODEL,self.folder,opener=ep)
        self.assertEqual(self.part.read_bytes(),DATA[:9])
        self.assertFalse(self.target.exists())
        ep=Endpoint(Reply(DATA[9:],206,{"Content-Range":f"bytes 9-{len(DATA)-1}/{len(DATA)}"}))
        progress=[]
        self.assertEqual(install_model(MODEL,self.folder,lambda *x: progress.append(x),opener=ep),"installed")
        self.assertEqual(ep.calls[0].get_header("Range"),"bytes=9-")
        self.assertEqual(self.target.read_bytes(),DATA)
        self.assertFalse(self.part.exists())
        self.assertEqual(progress,[(9,len(DATA)),(len(DATA),len(DATA))])
        self.assertEqual(install_model(MODEL,self.folder,opener=Endpoint()),"existing")
    def test_wrong_existing_never_overwritten(self):
        self.target.write_bytes(b"x"*len(DATA))
        ep=Endpoint()
        with self.assertRaisesRegex(ModelFetchError,"既存"):
            install_model(MODEL,self.folder,opener=ep)
        self.assertEqual(self.target.read_bytes(),b"x"*len(DATA))
        self.assertEqual(ep.calls,[])
    def test_bad_hash_quarantined_and_bad_range_untouched(self):
        ep=Endpoint(Reply(b"x"*len(DATA)))
        with self.assertRaisesRegex(ModelFetchError,"SHA256"):
            install_model(MODEL,self.folder,opener=ep)
        self.assertFalse(self.target.exists())
        self.assertFalse(self.part.exists())
        self.assertEqual(len(list(self.folder.glob("*.unverified-*"))),1)
        self.part.write_bytes(DATA[:7])
        ep=Endpoint(Reply(DATA[7:],206,{"Content-Range":f"bytes 7-{len(DATA)-1}/{len(DATA)+1}"}))
        with self.assertRaisesRegex(ModelFetchError,"再開位置"):
            install_model(MODEL,self.folder,opener=ep)
        self.assertEqual(self.part.read_bytes(),DATA[:7])
    def test_low_disk_and_untrusted_destination_never_open(self):
        ep=Endpoint()
        with self.assertRaisesRegex(ModelFetchError,"空き容量"):
            install_model(MODEL,self.folder,opener=ep,disk_usage=lambda _: SimpleNamespace(free=0))
        url=MODEL["url"].replace("Comfy-Org","elsewhere")
        with self.assertRaises(ModelFetchError):
            install_model(dict(MODEL,url=url),self.folder,opener=ep)
        self.assertEqual(ep.calls,[])
    def test_redirect_only_to_trusted_https_storage(self):
        for redirect in ("http://cas-bridge.xethub.hf.co/test","https://cas-bridge.xethub.hf.co.evil.invalid/test"):
            ep=Endpoint(HTTPError(MODEL["url"],302,"mock",{"Location":redirect},None))
            with self.assertRaisesRegex(ModelFetchError,"配布先URL"):
                install_model(MODEL,self.folder,opener=ep)
            self.assertEqual(len(ep.calls),1)
        redirect="https://cas-bridge.xethub.hf.co/test?sig=mock"
        ep=Endpoint(HTTPError(MODEL["url"],302,"mock",{"Location":redirect},None),Reply(DATA))
        self.assertEqual(install_model(MODEL,self.folder,opener=ep),"installed")
        self.assertEqual(ep.calls[1].full_url,redirect)
        self.assertIsNone(ep.calls[1].get_header("Authorization"))
    def test_destination_created_concurrently_is_never_replaced(self):
        ep=Endpoint(Reply(DATA))
        def setup(n,total):
            if n==total:
                self.target.write_bytes(b"external")
        with self.assertRaisesRegex(ModelFetchError,"上書"):
            install_model(MODEL,self.folder,setup,opener=ep)
        self.assertEqual(self.target.read_bytes(),b"external")
        self.assertEqual(self.part.read_bytes(),DATA)


if __name__=="__main__":
    unittest.main()

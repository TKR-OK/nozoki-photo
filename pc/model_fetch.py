"""Download only declared, checksum-pinned first-party Comfy-Org weights."""
from contextlib import contextmanager
import hashlib
from http.client import HTTPException
import os
from pathlib import Path
import re
import shutil
import ssl
import stat
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit, unquote
from urllib.request import Request, ProxyHandler, HTTPSHandler, HTTPRedirectHandler, build_opener

BLOCK = 1024 * 1024
SPACE_MARGIN = 16 * BLOCK
HF = "huggingface.co"
CDN_HOSTS = frozenset((HF, "cdn-lfs.huggingface.co", "cdn-lfs.hf.co",
    "cdn-lfs-us-1.hf.co", "cdn-lfs-eu-1.hf.co", "cas-bridge.xethub.hf.co"))
FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.+-]{0,159}\.safetensors\Z")
APPROVED_REPOS=frozenset(("Pixal3D","MoGe","BiRefNet","Hunyuan-3D-2.0","hunyuan3D_2.0_repackaged"))
REPO = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\Z")
DEST = frozenset(("checkpoints","diffusion_models","vae","clip_vision","model_patches",
    "upscale_models","text_encoders","controlnet","loras","embeddings","background_removal",
    "moge","moge_models","geometry_estimation","latent_upscale_models","vae_approx","configs"))


class ModelFetchError(RuntimeError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _request_allowed(url, canonical=False):
    try:
        parsed=urlsplit(url)
        if (parsed.scheme != "https" or parsed.hostname not in (frozenset((HF,)) if canonical else CDN_HOSTS)
            or parsed.username is not None or parsed.password is not None or parsed.port is not None
            or parsed.fragment or re.search(r"[\\\x00-\x20]", url)):
            raise ValueError()
        return parsed
    except (TypeError, ValueError) as exc:
        raise ModelFetchError("モデルの配布先URLを検証できません。") from exc


def _validate(model):
    try:
        name,folder,url,size,digest=(model[k] for k in ("file","folder","url","size","sha256"))
        p=_request_allowed(url,canonical=True)
        segments=unquote(p.path).split("/")
        if (not isinstance(name,str) or not FILE.fullmatch(name) or ".." in name
            or folder not in DEST or type(size) is not int or not 1 <= size <= 30*1024**3
            or not isinstance(digest,str) or not re.fullmatch(r"[0-9a-f]{64}",digest)
            or p.query or len(segments)<6 or segments[:2] != ["","Comfy-Org"]
            or segments[2] not in APPROVED_REPOS or segments[3] != "resolve"
            or not re.fullmatch(r"[0-9a-f]{40}",segments[4]) or segments[-1] != name
            or any(not REPO.fullmatch(s) or s in (".","..") for s in segments[5:-1])):
            raise ValueError()
        return name,folder,url,size,digest
    except (KeyError,TypeError,ValueError) as exc:
        raise ModelFetchError("固定モデル一覧の記載が不正です。") from exc


def _exists_regular(path):
    try:
        mode=path.lstat().st_mode
    except FileNotFoundError:
        return False
    if not stat.S_ISREG(mode):
        raise ModelFetchError("モデル保存先に通常ファイルではない項目があります。")
    return True


@contextmanager
def _lock(path):
    _exists_regular(path)
    flags=os.O_CREAT|os.O_RDWR|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_BINARY",0)
    with os.fdopen(os.open(path,flags,0o600),"r+b") as fh:
        try:
            if os.name=="nt":
                import msvcrt
                fh.seek(0)
                msvcrt.locking(fh.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(fh,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError as exc:
            raise ModelFetchError("同じモデルを別の処理が準備中です。") from exc
        # OS releases the advisory lock on close or process termination.
        yield


def _sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest() if hasattr(hashlib,"file_digest") else _sha_stream(f)


def _sha_stream(f):
    h=hashlib.sha256()
    while True:
        data=f.read(BLOCK)
        if not data:
            return h.hexdigest()
        h.update(data)


def _quarantine(part):
    dst=part.with_name(part.name+".unverified-"+uuid.uuid4().hex)
    part.rename(dst)


def _open(url,offset,opener):
    req_headers={"Accept-Encoding":"identity","User-Agent":"Nozomi-PC/1.7.1"}
    if offset:
        req_headers["Range"]=f"bytes={offset}-"
    for _ in range(6):
        _request_allowed(url)
        req=Request(url, headers=req_headers,method="GET")
        try:
            return opener.open(req,timeout=45)
        except HTTPError as exc:
            location=exc.headers.get("Location")
            status=exc.code
            exc.close()
            if status in (301,302,303,307,308) and location:
                # Authorization, cookies, and referer are never copied.
                url=urljoin(url,location)
            else:
                raise ModelFetchError(f"配布サーバーがダウンロードを受け付けませんでした ({status})。") from exc
        except (URLError,OSError) as exc:
            raise ModelFetchError("モデルのダウンロード先に接続できません。") from exc
    raise ModelFetchError("モデルの配布先が切り替わりすぎました。")


def _stream(part,url,offset,size,opener,progress):
    with _open(url,offset,opener) as response:
        expected=size-offset
        status=response.getcode()
        encoding=response.headers.get("Content-Encoding","identity").lower()
        if encoding!="identity":
            raise ModelFetchError("配布サーバーの応答形式を確認できません。")
        if offset:
            if status!=206 or response.headers.get("Content-Range")!=f"bytes {offset}-{size-1}/{size}":
                raise ModelFetchError("配布サーバーが正しい再開位置を返しませんでした。途中ファイルは変更していません。")
        elif status!=200:
            raise ModelFetchError("配布サーバーが完全なファイルを返しませんでした。")
        length=response.headers.get("Content-Length")
        if length is not None and (not length.isdecimal() or int(length)!=expected):
            raise ModelFetchError("配布元のファイルサイズが固定一覧と一致しません。")
        mode="r+b" if _exists_regular(part) else "xb"
        with part.open(mode) as f:
            if f.seek(0,os.SEEK_END)!=offset:
                raise ModelFetchError("途中ファイルが別の処理で変更されました。")
            left=expected
            reader=getattr(response,"read1",response.read)
            while left:
                try:
                    chunk=reader(min(BLOCK,left))
                except (OSError,HTTPException) as exc:
                    raise ModelFetchError("モデルの転送が中断されました。途中から再開できます。") from exc
                if not chunk:
                    raise ModelFetchError("モデルの転送が途中で終了しました。途中から再開できます。")
                if len(chunk)>left:
                    raise ModelFetchError("配布元の応答が規定サイズを超えています。")
                f.write(chunk)
                left-=len(chunk)
                if progress:
                    progress(size-left,size)
            if reader(1):
                f.flush()
                _quarantine_after_close=True
            else:
                _quarantine_after_close=False
                f.flush()
                os.fsync(f.fileno())
        if _quarantine_after_close:
            _quarantine(part)
            raise ModelFetchError("配布元のファイルが規定サイズを超えています。途中ファイルを隔離しました。")


def install_model(model,folder,progress=None,*,explicit_folder=False,opener=None,disk_usage=shutil.disk_usage):
    """Install in an existing or creatable model subfolder, with no overwrite."""
    name,category,url,size,digest=_validate(model)
    folder=Path(folder)
    if (folder.name!=category and not explicit_folder) or folder.is_symlink() or (explicit_folder and not folder.is_dir()):
        raise ModelFetchError("指定されたComfyUIのモデル分類フォルダが不正です。")
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/name
    part=folder/(name+".part")
    with _lock(folder/(name+".download-lock")):
        if _exists_regular(target):
            if target.stat().st_size==size and _sha(target)==digest:
                if progress:
                    progress(size,size)
                return "existing"
            raise ModelFetchError("既存モデルが固定一覧と一致しません。既存ファイルは変更していません。")
        offset=part.stat().st_size if _exists_regular(part) else 0
        if offset>size:
            _quarantine(part)
            raise ModelFetchError("途中ファイルが規定サイズを超え、隔離しました。")
        if offset<size:
            if disk_usage(folder).free<size-offset+SPACE_MARGIN:
                raise ModelFetchError("PCのディスク空き容量が不足しています。")
            if progress:
                progress(offset,size)
            if opener is None:
                opener=build_opener(ProxyHandler({}),NoRedirect(),HTTPSHandler(context=ssl.create_default_context()))
            _stream(part,url,offset,size,opener,progress)
        if part.stat().st_size!=size or _sha(part)!=digest:
            _quarantine(part)
            raise ModelFetchError("モデルのSHA256が一致しません。未検証のファイルを隔離しました。")
        try:
            # Windows rename rejects an existing destination; POSIX rename would
            # overwrite, so publish with an atomic hard link on the same volume.
            if os.name=="nt":
                part.rename(target)
            else:
                os.link(part,target,follow_symlinks=False)
                part.unlink()
        except FileExistsError as exc:
            raise ModelFetchError("別の処理が同名ファイルを作成したため上書きしませんでした。") from exc
        return "installed"

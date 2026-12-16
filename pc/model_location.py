"""Read-only ComfyUI model discovery; no server argv or config edits."""
from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import http.client
import json
import os
from pathlib import Path
import subprocess
from typing import Mapping

MAX_STATS_BYTES = 256 * 1024


@dataclass(frozen=True)
class ModelLocation:
    comfy_root: Path | None
    models_root: Path
    checkpoints: Path
    source: str
    extra_model_paths: tuple[Path, ...] = ()


def fetch_system_stats(port: int = 8188, timeout: float = 1.5) -> dict:
    """Connect to IPv4 loopback only; redirects, proxies and external hosts are not used."""
    if type(port) is not int or not 1 <= port <= 65535:
        raise ValueError("Invalid local ComfyUI port")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("GET", "/system_stats", headers={"Accept": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            return {}
        payload = response.read(MAX_STATS_BYTES + 1)
        if len(payload) > MAX_STATS_BYTES:
            return {}
        stats = json.loads(payload)
        return stats if isinstance(stats, dict) else {}
    except (OSError, http.client.HTTPException, ValueError, RecursionError):
        return {}
    finally:
        conn.close()


def _local_path(raw, *, expand_user=False):
    try:
        text = os.fspath(raw)
        if not isinstance(text, str) or not text or len(text) > 4096 or any(ord(c) < 32 for c in text):
            return None
        # Never probe Windows UNC/device paths, even on POSIX.
        if text.startswith(("\\\\", "//")) or (":" in text and (os.name != "nt" or ":" in text[2:])):
            return None
        p = Path(text)
        if expand_user:
            p = p.expanduser()
        if not p.is_absolute():
            return None
        p = p.resolve(strict=True)
        return None if str(p).startswith(("\\\\", "//")) else p
    except (TypeError, OSError, RuntimeError, ValueError):
        return None


def _source_root(root: Path) -> bool:
    # Portable and source layouts: source entrypoint + marker.
    # Packaged variants can lack the unbundled entrypoint.
    return (root / "models").is_dir() and (
        ((root / "main.py").is_file() and (root / "nodes.py").is_file())
        or ((root / "folder_paths.py").is_file() and (root / "comfy").is_dir())
    )


def _model_root(root: Path) -> bool:
    return root.is_dir() and (root / "checkpoints").is_dir()


def _config_report(roots, argv=()):
    paths = [root / "extra_model_paths.yaml" for root in roots if root is not None]
    collecting = False
    for arg in argv[1:]:
        if not isinstance(arg, str):
            collecting = False
            continue
        if arg == "--extra-model-paths-config":
            collecting = True
            continue
        if arg.startswith("--extra-model-paths-config="):
            paths.append(arg.split("=", 1)[1])
        elif arg.startswith("-"):
            collecting = False
        elif collecting:
            paths.append(arg)
    found = []
    for raw in paths:
        p = _local_path(raw)
        if p is not None and p.suffix.casefold() in (".yaml", ".yml") and p.is_file() and p not in found:
            found.append(p)
    return tuple(found)


def _location(root, models, source, argv=()):
    models = _local_path(models)
    if models is None or not models.is_dir():
        return None
    candidate = models / "checkpoints"
    # Existing checkpoint junctions/resolved paths must remain local.
    if candidate.exists():
        checkpoint = _local_path(candidate)
        if checkpoint is None or not checkpoint.is_dir():
            return None
    else:
        checkpoint = candidate
    return ModelLocation(root, models, checkpoint, source, _config_report((root, models.parent), argv))


def _from_explicit(raw):
    p = _local_path(raw, expand_user=True)
    if p is None:
        return None
    if _source_root(p):
        return _location(p, p / "models", "explicit-comfy-root")
    if _model_root(p):
        source_root = p.parent if _source_root(p.parent) else None
        return _location(source_root, p, "explicit-models-root")
    if _model_root(p / "models"):
        return _location(None, p / "models", "explicit-base-directory")
    return None


def _trusted_argv(stats: Mapping) -> tuple:
    system = stats.get("system")
    if not isinstance(system, dict) or not isinstance(system.get("comfyui_version"), str):
        return ()
    args = system.get("argv")
    if not isinstance(args, list) or not args or len(args) > 256 or not all(isinstance(a, str) for a in args):
        return ()
    return tuple(args)


def _base_argument(argv):
    hits = []
    for i, arg in enumerate(argv[1:], 1):
        if arg == "--base-directory":
            if i + 1 < len(argv):
                hits.append(argv[i+1])
        elif arg.startswith("--base-directory="):
            hits.append(arg.split("=", 1)[1])
    # A stale/ambiguous command should not point us at a guessed folder.
    return hits[0] if len(hits) == 1 else None


def _windows_listener_executable(port: int, timeout: float = 2.0) -> Path | None:
    """Windows-only exact TCP listener owner, without reading its command line."""
    if os.name != "nt" or type(port) is not int or not 1 <= port <= 65535:
        return None
    ps = _local_path(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" /
                     "WindowsPowerShell" / "v1.0" / "powershell.exe")
    if ps is None or not ps.is_file():
        return None
    # port is a validated integer; no paths or server argv enter this script.
    script = (
        "$ErrorActionPreference='Stop'; "
        "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); "
        f"$owners=@(Get-NetTCPConnection -LocalPort {port:d} -State Listen "
        "| Where-Object {$_.LocalAddress -eq '127.0.0.1' -or $_.LocalAddress -eq '0.0.0.0'} "
        "| Select-Object -ExpandProperty OwningProcess -Unique); "
        "if ($owners.Count -eq 1 -and $owners[0] -gt 0) { "
        "$onlyPid=[int]$owners[0]; "
        "$p=Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = ' + $onlyPid) "
        "-Property ExecutablePath; "
        "if ($p.ExecutablePath) { ConvertTo-Json -InputObject $p.ExecutablePath -Compress } }"
    )
    try:
        completed = subprocess.run(
            [str(ps), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
            shell=False, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=max(.25, min(3.0, timeout)),
            encoding="utf-8", errors="replace", check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if completed.returncode != 0 or len(completed.stdout) > 8192:
            return None
        entry = json.loads(completed.stdout)
        p = _local_path(entry)
        return p if p is not None and p.is_file() else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _portable_owner_location(port, argv):
    python = _windows_listener_executable(port)
    if (python is None or python.name.lower() != "python.exe"
            or python.parent.name.lower() not in ("python_embeded", "python_embedded")):
        return None
    root = _local_path(python.parent.parent / "ComfyUI")
    return _location(root, root / "models", "live-portable-owner", argv) if root is not None and _source_root(root) else None



def candidate_locations(*, port: int = 8188, explicit=None, here=None, home=None,
                        timeout: float = 1.5, stats: Mapping | None = None) -> tuple[ModelLocation, ...]:
    """Return checked candidates (explicit > live server > finite common paths).

    Invalid explicit paths do not silently fall through. YAML files are only
    identified, not parsed or changed. Supply an explicit models directory if a
    custom checkpoint mapping is in use.
    """
    if explicit is not None:
        item = _from_explicit(explicit)
        return (item,) if item is not None else ()
    raw = fetch_system_stats(port, timeout) if stats is None else stats
    argv = _trusted_argv(raw)
    found = []

    def add(item):
        if item is not None and not any(item.models_root == f.models_root for f in found):
            found.append(item)

    if argv:
        main = _local_path(argv[0])
        root = main.parent if main is not None and main.name.lower() == "main.py" and main.is_file() and _source_root(main.parent) else None
        base = _local_path(_base_argument(argv))
        if base is not None and _model_root(base / "models"):
            add(_location(root, base / "models", "live-base-directory", argv))
        if root is not None:
            add(_location(root, root / "models", "live-entrypoint", argv))
        if not found and _base_argument(argv) is None:
            # Stock Portable often advertises relative ComfyUI/main.py;
            # only then try the narrowly scoped owner fallback.
            portable_argv = argv[0].replace(chr(92), "/").lower()
            if portable_argv in ("comfyui/main.py", "./comfyui/main.py", "main.py", "./main.py"):
                add(_portable_owner_location(port, argv))

    adjacent = _local_path(here if here is not None else Path(__file__).resolve().parent)
    user = _local_path(home if home is not None else Path.home())
    guesses = []
    if adjacent is not None:
        for base in (adjacent, adjacent.parent, adjacent.parent.parent):
            guesses.extend((base, base / "ComfyUI", base / "ComfyUI_windows_portable" / "ComfyUI"))
    if user is not None:
        for relative in (
            "Desktop/ComfyUI", "Desktop/ComfyUI_windows_portable/ComfyUI",
            "Documents/ComfyUI", "Documents/ComfyUI_windows_portable/ComfyUI",
            "AppData/Local/Programs/ComfyUI/resources/ComfyUI",
            "AppData/Local/ComfyUI/resources/ComfyUI",
            "AppData/Roaming/ComfyUI",
        ):
            guesses.append(user / relative)
    for raw in guesses:
        p = _local_path(raw)
        if p is not None and p.is_dir() and _source_root(p):
            add(_location(p, p / "models", "known-location"))
    return tuple(found)


def detect_model_location(**options) -> ModelLocation | None:
    """Finding several equally speculative installations requires explicit choice."""
    candidates = candidate_locations(**options)
    if not candidates:
        return None
    live = [loc for loc in candidates if loc.source.startswith("live-")]
    return live[0] if live else candidates[0] if len(candidates) == 1 else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8188)
    parser.add_argument("--path", help="Explicit absolute ComfyUI root, base directory or models directory")
    args = parser.parse_args()
    options = {"port": args.port, "explicit": args.path}
    order = candidate_locations(**options)
    selected = next((v for v in order if v.source.startswith("live-")), order[0] if len(order) == 1 else None)
    result = {"selected": asdict(selected) if selected else None, "candidates": [asdict(v) for v in order]}
    print(json.dumps(result, default=str, ensure_ascii=True, indent=2))
    return 0 if selected else 1


if __name__ == "__main__":
    raise SystemExit(main())

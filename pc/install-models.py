#!/usr/bin/env python3
"""Install exact official ComfyUI model files for Nozomi. No admin needed."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import shutil
import sys
import time

from comfy_bridge import ComfyBridge
from model_fetch import install_model
from model_location import candidate_locations, detect_model_location

PC = Path(__file__).resolve().parent
GI = 1024 ** 3
CATEGORIES = ("checkpoints", "diffusion_models", "vae", "clip_vision", "geometry_estimation", "background_removal")
GROUPS = {"hunyuan": ("hunyuan-shape",), "pixal": ("pixal3d",), "both": ("hunyuan-shape", "pixal3d")}


def manifest():
    data = json.loads((PC / "workflows" / "model-manifest.json").read_text(encoding="utf-8"))
    if data.get("schema") != 1 or set(data.get("groups", {})) != {"hunyuan-shape", "pixal3d"}:
        raise ValueError("公式モデル一覧の形式が不正です。配布ZIPをもう一度入手してください。")
    for key, models in data["groups"].items():
        if len(models) != (1 if key == "hunyuan-shape" else 6):
            raise ValueError("公式モデル一覧に不足があります。")
        for m in models:
            if (m.get("folder") not in CATEGORIES or
                    not re.fullmatch(r"[A-Za-z0-9_.-]+\.safetensors", m.get("file", "")) or
                    type(m.get("size")) is not int or not 0 < m["size"] <= 20 * GI or
                    not re.fullmatch(r"[a-f0-9]{64}", m.get("sha256", ""))):
                raise ValueError("公式モデルの識別情報に不備があります。")
    return data["groups"]


def pick_folder():
    """Choose a single explicit folder, falling back to console on embedded Python."""
    try:
        import tkinter
        from tkinter import filedialog
        top = tkinter.Tk()
        top.withdraw()
        top.attributes("-topmost", True)
        try:
            return filedialog.askdirectory(parent=top, title="ComfyUI のフォルダーを選択")
        finally:
            top.destroy()
    except Exception:
        return None


def choose_location(args):
    opts = {"port": args.comfy_port, "here": PC}
    if args.comfy_dir:
        result = detect_model_location(explicit=args.comfy_dir, **opts)
        if not result:
            raise ValueError("--comfy-dir に実在するComfyUIのフォルダーを指定してください。")
        return result
    options = list(candidate_locations(**opts))
    live = [x for x in options if x.source.startswith('live-')]
    if len(live) == 1:
        return live[0]
    if len(options) == 1:
        return options[0]
    if not sys.stdin.isatty():
        raise ValueError("ComfyUIを一つに絞れません。--comfy-dir で既存のフォルダーを指定してください。")
    if options:
        print("複数のComfyUIが見つかりました。使っている環境を選んでください。")
        for i, loc in enumerate(options, 1):
            print(f"  {i}. {loc.comfy_root or loc.models_root}")
        picked = input("番号、またはComfyUIのパス（空欄でフォルダー選択）: ").strip().strip('"')
        if picked.isdecimal() and 1 <= int(picked) <= len(options):
            return options[int(picked) - 1]
    else:
        print("ComfyUIの場所を特定できませんでした。ComfyUIのフォルダーを選んでください。")
        picked = ""
    if not picked:
        picked = pick_folder()
        if picked is None:
            picked = input("ComfyUIのフォルダーパス（空欄で中止）: ").strip().strip('"')
    if not picked:
        raise ValueError("インストールを中止しました。")
    result = detect_model_location(explicit=picked, **opts)
    if not result:
        raise ValueError("指定先をComfyUIとして確認できません。Portable版は中の ComfyUI を指定してください。")
    return result


def target_folders(args, found):
    model_root = (Path(args.models_dir).expanduser().resolve(strict=True)
                  if args.models_dir else found.models_root.resolve(strict=False))
    if str(model_root).startswith(('\\\\','//')) or (args.models_dir and not model_root.is_dir()):
        raise ValueError("--models-dir は実在するフォルダーにしてください。")
    overrides = {}
    for spec in args.target_folder:
        category, sep, name = spec.partition("=")
        if not sep or category not in CATEGORIES or category in overrides:
            raise ValueError("--target-folder はカテゴリ=D:\\Models\\フォルダー の形で一度ずつ指定します。")
        dest = Path(name).expanduser().resolve(strict=True)
        if str(dest).startswith(('\\\\','//')) or not dest.is_dir():
            raise ValueError("--target-folder は実在するフォルダーにしてください。")
        overrides[category] = dest
    result = {}
    for p in CATEGORIES:
        path = overrides.get(p, model_root / p).resolve(strict=False)
        if p not in overrides and not path.is_relative_to(model_root):
            raise ValueError(f"{p} がモデルルートの外を指します。必要なら --target-folder で明示してください。")
        result[p] = path
    return result


def free_check(plan):
    """Preflight combined space, crediting only resumable partials of expected size."""
    totals = {}
    for m, target in plan:
        final = target / m["file"]
        if final.exists() or final.is_symlink():
            if final.is_symlink() or not final.is_file() or final.stat().st_size != m["size"]:
                raise RuntimeError(f"同名の既存ファイルが一致しません。上書きしません: {final}")
            continue
        partial = target / (m["file"] + ".part")
        credit = 0
        if partial.is_file() and not partial.is_symlink():
            size = partial.stat().st_size
            if 0 < size <= m["size"]:
                credit = size
        existing = target
        while not existing.exists() and existing != existing.parent:
            existing = existing.parent
        device = (existing.anchor.lower(), existing.stat().st_dev)
        if device not in totals:
            totals[device] = [existing, 0]
        totals[device][1] += m["size"] - credit
    for existing, required in totals.values():
        if required and shutil.disk_usage(existing).free < required + 32 * 1024 * 1024:
            raise RuntimeError(f"空き容量が不足しています（必要 約 {required/GI:.2f} GiB ＋予備）。保存先: {existing}")


def progress_for(filename):
    last = 0.0
    def note(done, total):
        nonlocal last
        now = time.monotonic()
        if now - last > 1.8 or done >= total:
            print(f"  {filename}: {done/GI:.2f} / {total/GI:.2f} GiB ({done/total:.1%})", flush=True)
            last = now
    return note


def run(args):
    if not 1024 <= args.comfy_port <= 65535:
        raise ValueError("ComfyUIのポート番号が不正です。")
    found = choose_location(args)
    targets = target_folders(args, found)
    groups = manifest()
    desired = GROUPS[args.mode]
    plan = [(m, targets[m["folder"]]) for key in desired for m in groups[key]]
    print("Nozomi PC Studio 1.7.1 / 公式モデルのインストール")
    print("ComfyUI:", found.comfy_root or found.models_root)
    print(f"選択: {args.mode} / 最大 {sum(m['size'] for m,_ in plan)/GI:.2f} GiB")
    if found.extra_model_paths:
        print("追加モデルパス設定は読み替え・変更しません。共有先を使う場合は --models-dir / --target-folder を指定できます。")
    for m, target in plan:
        print(" ", target / m["file"])
    if args.dry_run:
        print("確認だけを実行しました。ダウンロードは開始していません。")
        return 0
    free_check(plan)
    specified = {spec.partition("=")[0] for spec in args.target_folder}
    for m, target in plan:
        target.mkdir(parents=True, exist_ok=True)
        print("確認中:", m["file"], flush=True)
        outcome = install_model(m, target, progress=progress_for(m["file"]), explicit_folder=m["folder"] in specified)
        print(("検証済み・変更なし" if outcome == "existing" else "検証済み・配置完了") + ": " + m["file"], flush=True)
    print("指定したファイルの配置が完了しました。")
    if not args.no_verify:
        try:
            report = ComfyBridge(args.comfy_port, PC / "workflows").status()
            table = {w.get("id"): w for w in report.get("workflows", [])}
            usable = [key for key in desired if table.get(key, {}).get("available")]
            if not report.get("connected"):
                print("ComfyUIは未接続です。起動後にPC Studioの「再チェック」を押してください。")
            elif len(usable) == len(desired):
                print("ComfyUIから全ての指定モデル・ノードを確認しました。PC Studioを開いて生成できます。")
            else:
                for key in desired:
                    if key not in usable:
                        result = table.get(key, {})
                        missing = result.get("missing") or [result.get("error") or "モデル・ノード情報未反映"]
                        print(f"{key}: " + "、".join(map(str, missing)))
                print("表示が更新されない場合は、ComfyUIで作業中のジョブを確認してから再起動し、PC Studioの「再チェック」を押してください。")
        except (OSError, RuntimeError, ValueError) as exc:
            print("ComfyUIへの反映確認は未完了です:", exc)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=tuple(GROUPS), default="hunyuan")
    parser.add_argument("--comfy-dir", help="Existing ComfyUI installation or its verified models folder")
    parser.add_argument("--models-dir", help="Explicit existing shared model root")
    parser.add_argument("--target-folder", action="append", default=[], metavar="CATEGORY=FOLDER")
    parser.add_argument("--comfy-port", type=int, default=8188)
    parser.add_argument("--dry-run", action="store_true", help="List exact destinations and sizes; do not download")
    parser.add_argument("--no-verify", action="store_true", help="Do not contact the ComfyUI API after placing files")
    try:
        return run(parser.parse_args())
    except KeyboardInterrupt:
        print("\n中止しました。途中ファイルは再開のために残します。", file=sys.stderr)
        return 130
    except (OSError, RuntimeError, ValueError) as exc:
        print("エラー:", exc, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())


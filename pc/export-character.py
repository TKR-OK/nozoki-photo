"""Local Blender 4.3+ .blend to GLB character export; never modifies source."""
import argparse
import json
import os
from pathlib import Path
import struct
import sys
import tempfile

import bpy


def args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input", type=Path, required=True, help="Local .blend source")
    p.add_argument("--output", type=Path, required=True, help="Destination .glb")
    p.add_argument("--collection", help="Export visible objects in this collection and its children")
    p.add_argument("--require-rig", action="store_true", help="Fail unless output contains a skin")
    p.add_argument("--require-morphs", action="store_true", help="Fail unless output contains a morph")
    p.add_argument("--compact-morphs", action="store_true", help="Keep base normals and morph positions; omit optional morph normal deltas")
    p.add_argument("--overwrite", action="store_true", help="Replace existing GLB after validation")
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def inspect_glb(path):
    with path.open("rb") as f:
        sig, version, length = struct.unpack("<4sII", f.read(12))
        n, kind = struct.unpack("<I4s", f.read(8))
        if sig != b"glTF" or version != 2 or length != path.stat().st_size or kind != b"JSON" or n > length - 20:
            raise ValueError("Invalid or truncated GLB 2.0 file.")
        doc = json.loads(f.read(n))
        remaining = length - 20 - n
        if remaining < 8:
            raise ValueError("GLB is missing embedded mesh buffers.")
        bin_size, bin_type = struct.unpack("<I4s", f.read(8))
        if bin_type != b"BIN\x00" or bin_size != remaining - 8:
            raise ValueError("Invalid GLB embedded buffer.")
    if any(x.get("uri") and not x["uri"].startswith("data:") for key in ("buffers", "images") for x in doc.get(key, [])):
        raise ValueError("External textures/buffers detected; output must be portable as one GLB.")
    primitives = [p for m in doc.get("meshes", []) for p in m.get("primitives", [])]
    if not primitives or not any("POSITION" in p.get("attributes", {}) and p.get("mode", 4) == 4 for p in primitives):
        raise ValueError("GLB contains no triangle mesh.")
    if any("NORMAL" not in p.get("attributes", {}) for p in primitives if p.get("mode", 4) == 4):
        raise ValueError("A triangle primitive lacks normals.")
    return doc


def export(cfg):
    source, target = cfg.input.resolve(), cfg.output.resolve()
    if source.suffix.lower() != ".blend" or not source.is_file():
        raise ValueError("Input must be an existing .blend file.")
    if target.suffix.lower() != ".glb":
        raise ValueError("Output must have a .glb extension.")
    if target.exists() and not cfg.overwrite:
        raise ValueError("Output already exists; use --overwrite to replace it.")
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    view = bpy.context.view_layer
    collection = bpy.data.collections.get(cfg.collection) if cfg.collection else None
    if cfg.collection and not collection:
        raise ValueError(f"Collection not found: {cfg.collection}")
    candidates = collection.all_objects if collection else view.objects
    widgets = {b.custom_shape for o in view.objects if o.type == "ARMATURE" for b in o.pose.bones if b.custom_shape}
    meshes = [o for o in candidates if o.type == "MESH" and o.name in view.objects and o.visible_get(view_layer=view)
              and not o.hide_render and o not in widgets and o.data.polygons]
    if not meshes:
        raise ValueError("No visible polygon meshes found in the chosen scope.")
    rigs = {o for o in candidates if o.type == "ARMATURE" and o.name in view.objects and o.visible_get(view_layer=view)}
    skin_sources = set()
    for mesh in meshes:
        rig = mesh.find_armature()
        if rig:
            if rig.name not in view.objects or not rig.visible_get(view_layer=view):
                raise ValueError(f"Show and enable the armature '{rig.name}' used by '{mesh.name}' before export.")
            rigs.add(rig)
            skin_sources.add(mesh.name)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [*meshes, *rigs]:
        obj.select_set(True)
    view.objects.active = meshes[0]
    expected_morphs = {k.name for mesh in meshes if mesh.data.shape_keys for k in list(mesh.data.shape_keys.key_blocks)[1:] if not k.mute}
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".character-", dir=target.parent) as temp:
        part = Path(temp) / "export.glb"
        result = bpy.ops.export_scene.gltf(filepath=str(part), export_format="GLB", use_selection=True, export_apply=False,
            export_normals=True, export_texcoords=True, export_materials="EXPORT",
            export_skins=True, export_morph=True, export_morph_normal=not cfg.compact_morphs,
            export_try_sparse_sk=False, export_try_omit_sparse_sk=False,
            export_animations=True, export_draco_mesh_compression_enable=False, export_cameras=False, export_lights=False)
        if "FINISHED" not in result or not part.is_file():
            raise ValueError("Blender's glTF exporter did not produce a file.")
        doc = inspect_glb(part)
        names = {s for m in doc.get("meshes", []) for s in m.get("extras", {}).get("targetNames", [])}
        if expected_morphs - names:
            raise ValueError(f"Shape keys missing from GLB: {', '.join(sorted(expected_morphs - names))}")
        if (cfg.require_rig or skin_sources) and not any(s.get("joints") for s in doc.get("skins", [])):
            raise ValueError("No skin/bones exported. Check the Armature modifier and mesh vertex weights.")
        if cfg.require_morphs and not any(p.get("targets") for m in doc.get("meshes", []) for p in m.get("primitives", [])):
            raise ValueError("No morph targets exported. Add a non-Basis shape key.")
        if target.exists() and not cfg.overwrite:
            raise ValueError("Destination was created during export; left it unchanged.")
        os.replace(part, target)
    print(f"[character] Exported {target} | meshes={len(doc.get('meshes', []))} skins={len(doc.get('skins', []))} materials={len(doc.get('materials', []))} morph names={len(names)}")


if __name__ == "__main__":
    try:
        export(args())
    except Exception as error:
        print(f"[character] {error}", file=sys.stderr)
        raise RuntimeError("Character export failed") from error

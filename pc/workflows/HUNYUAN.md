# Hunyuan3D-2 single-image geometry: native ComfyUI API prompt

`hunyuan-shape.json` is an API graph, not an importable workflow-canvas file.
It flattens the [Comfy-Org Hunyuan3D image-to-model template][template],
including its internal UUID subgraph and the outer input/save nodes.
The upstream source JSON inspected for this conversion had SHA-256
`1e145105f82f4d830fb5329d02acc63dab4fc4f31ad94a65f1c94b726cee3a64`.
Native names/ports/outputs were checked against the tagged ComfyUI
[v0.49.0 source][release]. A real ComfyUI inference run and RTX 4070
VRAM usage are **not verified** by this source audit.

| Official canvas source | API prompt |
| --- | --- |
| LoadImage 56, one input asset | Same, substituted with the local upload name `__IMAGE__` |
| Subgraph `d6c8fbe5-c16d-4062-bbce-4d3c0249bc10` | Flattened, keeping node IDs and output port numbers |
| ImageOnlyCheckpointLoader 54 | Same; output 0 MODEL, 1 CLIP_VISION, 2 VAE |
| CLIPVisionEncode 51, Hunyuan3Dv2Conditioning 80 | Same; center crop; positive 0, negative 1 |
| EmptyLatentHunyuan3Dv2 66 | Same; 3072, batch 1 |
| ModelSamplingAuraFlow 70, KSampler 3 | Same; flow shift 1, Euler/normal, 20 steps, CFG 8, denoise 1 |
| VAEDecodeHunyuan3D 61, VoxelToMesh 81 | Same; 8000 chunks, octree 256, surface net, threshold 0.6 |
| SaveGLB 82 | Same, with bridge-assigned relative filename prefix `__OUTPUT__` |
| Queue-time randomization, preview hyperlink, notes | Omitted; fixed official seed for reproducibility |

## Windows PC preparation

Use the 2.0 standard single-image FP16 weights linked by the official
template: [hunyuan3d-dit-v2_fp16.safetensors][weights] (repository lists
approximately 4.59 GB). Place it under `ComfyUI/models/checkpoints/` with that
exact basename. No extra nodes, external API keys or paid API nodes are used
by the graph. Model rights are independent of the software and the prompt:
check the [model repository's terms][repo] before commercial use or
redistribution. Neither the model nor a third-party generated mesh is bundled.

For a 12 GB card, start here rather than combining geometry and painting.
The [official guide][guide] gives around 6 GB as a reference for the standard
geometry-only stage; that is not a reservation estimate or a fit guarantee
for ComfyUI, especially while other models are loaded. Use batch 1, empty other
GPU workloads and run one job. A first small diagnostic after an OOM is
decoding with node 61 octree resolution 128 instead of 256 (less detail);
restart or unload GPU models before reprompting. This is not a guaranteed fix.
Compose a square image with the figure and margins visible against a plain
background, since the official CLIPVisionEncode uses a center crop. No
foreground mask signal enters the conditioning in this workflow.

## Native API result

Local transport: upload to `POST /upload/image` and replace only the two
literal placeholders. Submit `{"prompt": <raw graph>}` to `POST /prompt`.
Poll `GET /history/<prompt_id>`. For batch one, successful nonempty output is
`history[prompt_id].outputs["82"]["3d"][0]` with fields `filename`,
`subfolder`, and `type` (`"output"`). This is the native [SaveGLB][save] /
[Saved3DModels][ui] response, **not** `images`. Download the file from
`GET /view?filename=...&subfolder=...&type=output`, URL-encoding the three
values and omitting all image conversion parameters. SaveGLB appends a
sequence counter and the `.glb` extension; do not provide an extension in
the prefix. Empty voxel-to-mesh results need an explicit failure, not a
guessed filename. A stock mesh from this graph has neither phototexture
nor a rig. The generated unseen side is a model guess, not recovered detail.

[template]: https://github.com/Comfy-Org/workflow_templates/blob/main/templates/3d_hunyuan3d_image_to_model.json
[guide]: https://docs.comfy.org/tutorials/3d/hunyuan3D-2
[release]: https://github.com/Comfy-Org/ComfyUI/tree/v0.49.0
[repo]: https://huggingface.co/Comfy-Org/hunyuan3D_2.0_repackaged
[weights]: https://huggingface.co/Comfy-Org/hunyuan3D_2.0_repackaged/resolve/main/split_files/hunyuan3d-dit-v2_fp16.safetensors
[save]: https://github.com/Comfy-Org/ComfyUI/blob/v0.49.0/comfy_extras/nodes_save_3d.py
[ui]: https://github.com/Comfy-Org/ComfyUI/blob/v0.49.0/comfy_api/latest/_ui.py

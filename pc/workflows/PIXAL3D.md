# Pixal3D: 服付き人物・キャラクター画像からテクスチャ付きGLBへ

**PC上のローカル生成。** 画像は手元のComfyUIに渡し、外部の生成APIには送りません。最初のモデル取得にはインターネット接続が必要です。見えない背面は生成結果で、元画像からの復元ではありません。出力はテクスチャ付き静的メッシュで、骨格・表情キーは作りません。権利のある服付きの人物・キャラクター画像で試してください。

## 必要なファイル

ComfyUI公式の [ネイティブ対応案内](https://blog.comfy.org/p/trellis2-and-pixal3d-are-now-native)、[Pixal3Dガイド](https://docs.comfy.org/tutorials/3d/pixal3d)、[公式テンプレート](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/3d_pixal3d_trellis2_image_to_model.json) に基づく単画像のPixal3Dルートです。標準ComfyUIの組み込みノードだけを使います。古い版でノードがない場合は、既存環境を上書きせず、[公式更新手順](https://docs.comfy.org/installation/update_comfyui)に沿って別環境で確認してください。

| ComfyUIのモデルフォルダー | ファイル |
| --- | --- |
| `models/diffusion_models/` | [pixal3d_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/diffusion_models/pixal3d_int8_convrot.safetensors) |
| `models/vae/` | [trellis_2_shape_vae_bf16.safetensors](https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/vae/trellis_2_shape_vae_bf16.safetensors)、[trellis_2_texture_vae_bf16.safetensors](https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/vae/trellis_2_texture_vae_bf16.safetensors) |
| `models/clip_vision/` | [dino_v3_L_naf_fp32.safetensors](https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/clip_vision/dino_v3_L_naf_fp32.safetensors) |
| `models/geometry_estimation/` | [moge_2_vitl_normal_fp16.safetensors](https://huggingface.co/Comfy-Org/MoGe/resolve/main/geometry_estimation/moge_2_vitl_normal_fp16.safetensors) |
| `models/background_removal/` | [birefnet.safetensors](https://huggingface.co/Comfy-Org/BiRefNet/resolve/main/background_removal/birefnet.safetensors) |

上記だけで約9GBのストレージが必要です。公式テンプレートにはTRELLIS.2本体に切り替える分岐もありますが、このグラフは **Pixal3D固定のため、TRELLIS.2本体のウェイトは不要**です。TRELLIS.2の形状・テクスチャVAEは両方必要です。公式配布の `.safetensors` だけを用意し、未知のカスタムノードやインストールスクリプトを追加する必要はありません。

## 実行と確認

- `pixal3d.json` はエディタ用のワークフローではなく、ローカル連携用のComfyUI APIプロンプトです。連携側が `LoadImage.image` の `__IMAGE__` と `Save3DAdvanced.filename_prefix` の `__OUTPUT__` を設定して実行します。ComfyUI画面で先に手動確認するなら、上の公式テンプレートを開きます。
- 入力をBiRefNetで切り抜き、MoGeで画角を求めて、Pixal3Dで形と色を生成。色・金属度・粗さ・環境遮蔽・法線を焼き込む構成です。末尾の `MeshToFile3D → Save3DAdvanced` が実際に `.glb` を `output` に出力します。完了結果はComfyUIの履歴の `outputs["322"]["3d"]` に入ります。
- RTX 4070 12GBを想定した控えめな設定です。公式のINT8ウェイトを選び、形状アップサンプル1024・再メッシュ512・最大8万面・2048の色アトラスに設定。標準テンプレートより処理とファイルが軽くなる狙いですが、**RTX 4070での動作・使用VRAM・生成品質は未測定**です。初回は一人・一枚で試し、ComfyUI側でモデルやノード不足・VRAM不足が出ないかを確認してください。UVの継ぎ目やテクスチャによって、GLBの容量は変わります。
- この実装では、公式テンプレートの接続と[ComfyUI公式の3D保存実装](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_save_3d.py)を照合しました。生成モデルを動かすGPU環境がないため、このAPIグラフの生成完走は未確認です。

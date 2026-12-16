# Nozomi PC Studio | 画像 → ComfyUI → GLB

Windows PC上の既存ComfyUIで、**画像1枚を選ぶ → 3Dを作る → GLBを保存**まで進めるローカルアプリです。ワークフローを手で組む必要はありません。iPadでは既存のNozomi「キャラクタースタジオ」でGLBを開けます。

## 最初に一度だけ

1. 配布ZIPはフォルダーごと展開してください（`pc`、`characters`、`studio` の位置関係を保ちます）。Python 3.10以降が必要ですが、追加Pythonライブラリは不要です。
2. いつものComfyUIを起動します。既定の接続は `http://127.0.0.1:8188/` です。PC StudioはComfyUIのインストール、起動オプション、モデル、GPU設定を変更しません。
3. RTX 4070 12GBでは、まず **Hunyuan3D 2.0｜形だけ**がおすすめです。[公式配布のFP16チェックポイント](https://huggingface.co/Comfy-Org/hunyuan3D_2.0_repackaged/resolve/main/split_files/hunyuan3d-dit-v2_fp16.safetensors) を `ComfyUI/models/checkpoints/hunyuan3d-dit-v2_fp16.safetensors` に置き、ComfyUIを通常のやり方で再起動します。約4.6 GBのモデルはZIPには入っていません。[公式ワークフローの根拠と詳細](./workflows/HUNYUAN.md)
4. 色が必要なら **Pixal3D INT8｜色・材質つき**。必要な組み込みノードと[公式モデル6ファイルの置き場所](./workflows/PIXAL3D.md)を先に確認してください。INT8でもRTX 4070 12GBでの完走・VRAM量は未測定です。既存版に足りないノードがある場合、上書きせず別のComfyUI環境で試す方が安全です。未知のカスタムノードは不要です。

モデルの初回ダウンロードにはネット接続が必要です。生成に使う画像はローカルのComfyUIにだけ送ります。モデルと生成物の利用条件は各公式配布元で確認してください。

## 毎回の使い方

1. ComfyUIが動いている状態で `pc\Start-Nozomi.cmd` をダブルクリックします。ブラウザーが `http://127.0.0.1:7886/` を開きます。
2. 「接続済み」を確認して、権利のある着衣人物の写真やCGをJPEG／PNGで1枚選びます。上限16 MB。人の近くに余白がある、なるべく正方形の画像を使うと、Hunyuanの中央クロップで欠けにくくなります。「ComfyUI・モデルの確認」に不足項目が出たら、先に準備してください。
3. 方式を選んで「3Dを作る」を押します。追加で面を塗る・ソフトを開き直す操作は不要です。骨格・表情・体型スライダーは作りません。背面はモデルの推定で、元写真から判明した情報ではありません。
4. 完成後に「このPCで3Dを確認」または「GLBを保存」。Chrome/Edgeで保存場所を選ぶ機能が利用できない場合は、通常のダウンロードになります。GLBをiPadの「ファイル」に移し、[Nozomiキャラクタースタジオ](https://tkr-ok.github.io/nozoki-photo/characters/) の「GLBを開く」から選びます。

### Python／ポートが異なる場合

ComfyUI Portableに同梱のPythonでも起動できます。PowerShellの例（パスは自分のものに置き換えます）：

```powershell
$env:COMFY_PYTHON = "D:\ComfyUI_windows_portable\python_embeded\python.exe"
.\pc\Start-Nozomi.cmd
```

ComfyUIやPC Studioのポートを変更している場合：

```powershell
.\pc\Start-Nozomi.cmd --comfy-port 8189 --port 7887
```

PC Studioはループバックだけで待ち受けます。別のPCやiPadからこのポートへ接続せず、生成したGLBをファイルで移してください。

## 安全に使うための挙動

- 待機中の自分のジョブだけ取り消せます。実行中はほかの作業を止めないため、PC Studioから割り込ませません。ブラウザーを閉じても、ComfyUIに渡した処理は続きます。
- 入力画像と出力GLBはComfyUIの通常の `input`／`output` に `nozomi_…` の別名で残ります。元の画像、別のジョブ、既存ファイルは変更・削除しません。PC Studioを閉じてもComfyUIの出力はそのままです。
- 自分の生成IDと出力名が一致する埋め込みGLBだけを取得します。48 MiBを超えるGLB、壊れたGLB、外部参照ファイルはPC Studioの画面から取得できません。ComfyUI側で生成自体が済んでいる場合は、その出力をBlenderで軽くして、iPadに移すこともできます。
- 既存のComfyUIに得体の知れないカスタムノードや遠隔で処理するノードを入れている場合は、いつもの環境を信用できるか確認してください。PC Studioの固定グラフ自身は標準ノードしか使いません。

## 確認できたことと、まだのこと

公式テンプレートとネイティブノード・モデル名・GLB保存形式を突き合わせました。ComfyUI応答の模擬サーバーと実在する着衣GLBで、PC Studioの接続確認・生成依頼・履歴取得・GLB保存・3DプレビューをChromiumで検証しています。模擬確認はGPU生成ではありません。Windows実機、RTX 4070での生成完走、iPad実機での操作は未確認です。初回はHunyuan3Dで1枚を試し、ComfyUIのログとGLBを確認してください。


# Nozomi PC Studio | 画像 → ComfyUI → GLB

Windows PC上の既存ComfyUIで、**画像1枚を選ぶ → 3Dを作る → GLBを保存**まで進めるローカルアプリです。ワークフローを手で組む必要はありません。iPadでは既存のNozomi「キャラクタースタジオ」でGLBを開けます。

## 最初に一度だけ

1. 配布ZIPはフォルダーごと展開してください（`pc`、`characters`、`studio` の位置関係を保ちます）。Python 3.10以降が必要ですが、追加Pythonライブラリは不要です。
2. いつものComfyUIを起動します。既定の接続は `http://127.0.0.1:8188/` です。PC StudioはComfyUIのインストール、起動オプション、モデル、GPU設定を変更しません。
3. ZIPの **`Install-Nozomi-Models.cmd`** をダブルクリックします。既存のComfyUIを特定し、公式の **Hunyuan3D 2.0 FP16** を約4.93 GB取得します。保存先が特定できない場合だけ、既存のフォルダーを選択します。サイズとSHA-256を照合してから配置し、正しいファイルが既にあれば再取得しません。RTX 4070 12GBならまずこの「形状のみ」から試してください。
4. 色付きが必要なときだけ **`Install-Nozomi-Pixal3D.cmd`** を実行します。標準ノードが使う公式ファイル6点（合計約9.95 GB）を配置します。Hunyuan3Dと両方なら合計約14.88 GBです。Pixal3DのRTX 4070 12GBでの完走は未確認です。

モデルの初回ダウンロードにはネット接続が必要です。生成に使う画像はローカルのComfyUIにだけ送ります。モデルと生成物の利用条件は各公式配布元で確認してください。

### モデル用ランチャーの挙動

- 中断後は、同じランチャーから配布サーバーが返した位置を確認して再開します。照合できない途中ファイルは隔離し、モデルとしては置きません。異なる同名ファイルとComfyUIの設定は変更しません。
- 保存先が複数で特定できなければ、候補の番号かフォルダーを選びます。共有モデル場所を使う場合は、PowerShellから `--models-dir "D:\ComfyModels"`、カテゴリごとの別ディレクトリには `--target-folder "checkpoints=D:\Shared\Weights"` を指定できます。いずれも既存のフォルダーを使い、`extra_model_paths.yaml` は編集しません。
- ダウンロードせずに計画を確認する場合は `.\Install-Nozomi-Models.cmd --comfy-dir "D:\ComfyUI_windows_portable\ComfyUI" --dry-run`。別の接続先を確認するには `--comfy-port 8189`。ComfyUI Portable付属Pythonを使うには下記の `COMFY_PYTHON` を設定できます。
- ファイル配置後、起動中のComfyUIにループバックで照会します。認識されない場合は、作業中のキューを確認してからComfyUIを再起動し、PC Studioの「再チェック」へ進みます。インストーラーはComfyUIを停止・起動しません。
- [固定した公式URL・サイズ・SHA-256](./workflows/model-manifest.json) を参照できます。Hunyuanの手動配置は [Hunyuan3Dモデルの説明](./workflows/HUNYUAN.md)、Pixalの手動配置は [Pixal3Dモデルの説明](./workflows/PIXAL3D.md) にあります。実ファイルは付属しません。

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

公式テンプレートとネイティブノード・モデル名・GLB保存形式を突き合わせました。ComfyUI応答の模擬サーバーと実在する着衣GLBで、PC Studioの接続確認・生成依頼・履歴取得・GLB保存・3DプレビューをChromiumで検証しています。模擬確認はGPU生成ではありません。インストーラーは固定7ファイルの配布元メタデータと、模擬ファイルによる中断・再開・照合・上書き拒否を確認済みです。Windows実機へのモデル配置、RTX 4070での生成完走、iPad実機での操作は未確認です。初回はHunyuan3Dで1枚を試し、ComfyUIのログとGLBを確認してください。


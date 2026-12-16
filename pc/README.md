# PCで衣服付きのキャラクターをGLBにする

この手順は、**服を着せた状態で完成した成人キャラクター**を、Windows PCのBlenderで単体のGLBに書き出すものです。一枚の画像から人物や背面を生成する手順ではありません。書き出しに画像のアップロードやオンラインサービスは不要です。

## Blender側の準備

1. [Blender公式サイト](https://www.blender.org/download/)からBlenderを入れます。書き出しスクリプトは4.3.2で確認済みです。
2. Blenderで作ったキャラクター、[MPFB](https://static.makehumancommunity.org/mpfb.html)で用意したキャラクター、またはMakeHumanから取り込んだキャラクターを服付きで用意します。衣服も同じ骨格で動くこと、服から肌がはみ出さないことを確認します。
3. 書き出すメッシュをコレクション `Character` にまとめ、関連するアーマチュアを表示して `.blend` を保存します。骨が動くことと、表情などに使うシェイプキーのスライダーが効くことをBlenderで確認してください。
4. テクスチャ切れを防ぐため、Blenderで **ファイル → 外部データ → リソースをパック** を実行してから保存します。プロシージャル材質、特殊シェーダー、物理シミュレーションはそのまま移らないので、必要なら先に画像やアニメーションにベイクします。

## 一枚絵に似せたい場合

Blenderの正面ビュー（テンキー1）で **追加 → 画像 → 参照** から写真やCGを置き、下絵として使います。正面で肩・腰の幅と手足の長さを合わせ、必要な範囲だけポーズモードで骨の角度を調整します。横に回して服の交差や不自然な厚みを確認します。下絵の画像はこのスクリプトの出力対象外です。写っていない後ろ姿や体型を元画像から復元する方法ではなく、背面は選んだモデルと衣服の形です。

## PowerShellで書き出す

このプロジェクトのフォルダーで実行します。パスは実際の保存先に置き換えてください。環境によってBlenderのインストール先は異なります。

```powershell
$Blender = "C:\Program Files\Blender Foundation\Blender 4.3\blender.exe"
& $Blender -b --factory-startup --python-exit-code 1 --python ".\pc\export-character.py" -- --input "C:\Models\character.blend" --output "C:\Models\character.glb" --collection "Character" --require-rig --require-morphs
if ($LASTEXITCODE -ne 0) { throw "GLBの書き出しに失敗しました" }
```

- `--collection` を省くと、シーン内の表示中のメッシュと関連する骨格を対象にします。骨の表示用ウィジェットやレンダー非表示のメッシュは除きます。
- 骨格やシェイプキーが不要なモデルでは、それぞれの `--require-*` を省きます。既存GLBへの上書きは `--overwrite` を明示した場合だけ行います。元の `.blend` は変更しません。
- 骨格、シェイプキー、面の法線、glTF互換材質を保持します。シェイプキーが消えないようモディファイアーは書き出し時に適用しません。元モデルのモディファイアーやリグ制約をWYSIWYGで再現する機能ではありません。[Blender公式 glTFガイド](https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html)。
- GLBをiPadの「ファイル」へコピーし、Nozomi-photoのGLBを開くから開きます。GLB本体と埋め込みテクスチャだけで表示でき、別ファイルは不要です。GLBが保持している骨・モーフ・アニメーションの種類と、アプリが再生・操作できる種類は別です。

### 検証した規模

同梱サンプルに加え、[Attractor Mechanic の着衣モデル（提供元のライセンス一覧）](https://github.com/s0ck3t/VideoIntoBlenderModel/blob/main/assets/licences.json) をテストにだけ使用しました。形状キーを6つに絞り、約39.9 MB、63,995三角面、埋め込み4Kテクスチャ1枚のGLBをBlenderで作成し、Chromiumの実際の読み込み画面で表示と調整項目を確認しました。この検証モデルは同梱していません。iPad実機とWindows実機での検証は未実施です。

## 素材の出典と権利

[MakeHuman Communityの公式ライセンス](https://static.makehumancommunity.org/about/license.html)では、MakeHuman/MPFBのコア素材（ベースメッシュや既定のターゲット・スキン等）をCC0としています。**コミュニティの衣服・髪・テクスチャは一律CC0ではありません。** [アセットパックFAQ](https://static.makehumancommunity.org/assets/assetpacks/faq.html)と個別素材のライセンスを確認し、再配布可能なものだけを使ってください。CC BY素材なら作者名・出典・ライセンス・変更の有無を記録します。コード側のライセンスとは別です。市販のモデルや写真から作成したテクスチャにも、それぞれの利用条件や被写体の同意が適用されます。

## 大きいモデルをiPad向けに調整する

- 顔の前側と足元の向きをBlenderで確認します。横倒しの素材は、メッシュの頂点だけでなく、骨格ごと同じ向きに直してから保存します。表情は必要に応じてスライダーを0に戻します。
- 上のコマンドに `--compact-morphs` を追加すると、通常の法線と全シェイプキーの頂点位置を残し、表情ごとの法線変化を省きます。大きく変形させると陰影が少し変わることがあります。この書き出しツールは、ビューア未対応の疎形式を使いません。
- それでも読み込めない場合は、Blenderのコピーで使う表情キーを絞るか、テクスチャを4Kから2Kに縮小してください。UVや法線の継ぎ目で書き出し後の頂点数は増えます。元ファイルの頂点数が少なくても、頂点数×表情キー数が大きいと上限にかかります。
- 確認例：CC0と明記された [Attractor Mechanic](https://github.com/s0ck3t/VideoIntoBlenderModel/blob/main/assets/licences.json) の検証用コピーで、6形状キー・4Kテクスチャを保持した約38 MiBのGLBをChromiumの実際のビューアに取り込みました。52キーのオリジナルはそのままでは非対応です。このモデルは同梱していません。

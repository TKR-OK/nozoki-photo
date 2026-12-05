# AGENTS.md — Nozomi-photo

このリポジトリを編集するエージェント（Codex など）向けの指示です。利用者向けの説明は README.md にあります。

## 概要

- iPad の Safari で使う PWA。写真やイラストを傾けると立体に見え、拡大中は傾けて画像の中を見渡せる。人物は骨格に合わせて揺れる
- **アプリ本体は `index.html` 1 枚だけ**（HTML・CSS・JS・GLSL をすべて含む）。ビルド工程も依存パッケージもない
- 公開先：GitHub Pages（`main` ブランチのルート）https://tkr-ok.github.io/nozoki-photo/ 。`main` に push すると約 1 分で反映される
- 主な利用者は iPad を縦持ちで使う。傾きセンサーは HTTPS でしか使えないので、実機の確認は公開先で行う

## 守ること

- `index.html` 1 枚の構成を保つ。ファイルを分けない、ビルドツール・npm・フレームワークを入れない
- 外部ライブラリは、必要になった時に CDN から `import()` する今の方式だけにする（`TJS_URL`：深度推定の transformers.js、`MP_URL`：姿勢推定の MediaPipe）。起動時に読み込まない
- 画面の文言・コメントは日本語。利用者向けの文言は専門用語を避け、操作の結果がわかる言い方にする（例：「視差」ではなく「立体感（手前と奥のずれ）」）
- 公開リポジトリなので、個人情報・メールアドレス・LAN の IP アドレス・PC 名などを書かない（README の SMB の説明は `smb://（PCのIPアドレス）` のような置き換えにする）
- 既存の保存データ（localStorage）を壊さない。形式を変えるときは古い形式も読めるようにする
- 依頼されていない大きな作り直しをしない。変更は依頼の範囲に絞る

## index.html の構成

`// =====` の見出しで区切られている。主な場所（関数名で検索すると早い）：

| 場所 | 内容 |
|---|---|
| `<style>` | CSS。`[hidden] { display: none !important; }` があるので、表示の切り替えは `hidden` 属性で行う |
| `#start` `#bar` `#rigbar` `#panel` | 開始画面・上のボタン列・「動き」の編集パネル・設定パネル |
| `DEFAULTS` / `bindSettings` / `onSettingChanged` | 設定。保存キー `nozoki.settings.v1` |
| `VS` / `FS` | 描画のシェーダー（WebGL2）。`FS` が本体 |
| `setColor` / `setDepth` / `loadSample` / `loadCharSample` | 画像と深度マップの読み込み、サンプル（風景・人物）の生成 |
| `onOrient` / `rawLook` / `screenAngle` | 傾きセンサー。センサーがない PC ではマウス位置で傾きを代用する |
| `draw` | 毎フレームの描画。uniform を渡して全画面 1 枚の三角形を描く |
| `BONES` / `PH` / `stepRig` | 骨格と揺れの物理（骨ごとのばね） |
| `buildWeights` / `updateWarp` / `stepComp` | 骨格・塗った範囲から画像の変形（warp テクスチャ）を作る |
| `autoCut` / `buildLayers` / `shadeFill` | 人物の切り抜きと、人物・背景の 2 層の作成、人物の影 |
| `drawOverlay` / `updateRigBar` / `openRigEdit` / `endRigEdit` | 「動き」の編集画面（骨格・揺れる範囲を塗る・切り抜き） |
| `window.__nozoki` | 動作確認用の窓口（下記） |

### 描画のしくみ（変更するときに知っておくこと）

- 深度は**白が手前**（`S.depthInvert` で反転）。ピクセルごとのレイマーチ（`march`）で、傾きに応じて手前と奥をずらす
- 切り抜きがあるとき（`layersOn()`）は 2 層で描く。`uDepth` は `layer.tex` で、r＝人物の奥行き、g＝人物の範囲、b＝背景の奥行き（人物の後ろは埋めたもの）、a＝背景の穴
- `uFill`（半分の解像度）は rgb＝背景の穴を縁の色で埋めた色、a＝影の濃さ（人物の形をぼかしたもの）
- 人物の層の march は、人物に横から入った光線を当たりにせず通り抜けさせる（人物の後ろの背景が見える）
- 段差のすき間の影（`wallShade`）は**切り抜いていない画像だけ**。切り抜いた画像の影は人物の影だけにする（利用者の指定）
- 体の揺れの warp テクスチャは RGBA16F で、rg＝人物（切り抜きなしなら全体）、ba＝背景（塗った範囲のうち背景にあるもの）
- 骨格の柔らかさは `rig.soft[骨の回る点]`（1 が標準、0 で固定、最大 3）

### 保存データ（localStorage）

- `nozoki.settings.v1`：設定
- `nozoki.rig.<画像キー>`：骨格（JSON、外したときは `'none'`）
- `nozoki.mask.<画像キー>`：揺れる範囲（PNG の dataURL）
- `nozoki.cut.<画像キー>`：切り抜き（PNG の dataURL、やめたときは `'none'`）
- 画像キーは `imageKey()`（大きさと縮小した画素から作る）

## 動作確認

1. ローカルで配信する（`file://` ではモジュールが動かない）

   ```sh
   python -m http.server 8765
   ```

   ブラウザで http://localhost:8765 を開き、「はじめる」→「人物サンプル」または「風景サンプル」

2. 構文チェック（`<script type="module">` の中身を取り出して node で確かめる）

   ```sh
   python -c "import re;s=open('index.html',encoding='utf-8').read();open('check.mjs','w',encoding='utf-8').write(re.search(r'<script type=\"module\">(.*)</script>',s,re.S).group(1))"
   node --check check.mjs && rm check.mjs
   ```

3. ブラウザのコンソールで `window.__nozoki` を使って確かめる
   - `__nozoki.S()` は設定オブジェクトを**返す関数**（`__nozoki.S.parallax = 3` のように書いても効かない。`__nozoki.S().parallax = 3`）
   - `__nozoki.motion.mouse = { x: 1, y: 0 }`：傾けた状態にする（-1〜1）。`null` で戻す
   - `__nozoki.phys.freeze = true`：揺れを止める
   - `__nozoki.draw()`：すぐ描き直す。`__nozoki.layer` `__nozoki.rig` `__nozoki.rigW` で中身を見られる
   - 揺れの確認は `__nozoki.stepRig(1/60)` を同期ループで呼ぶと、タイマーに左右されずに比べられる
4. 確認すること
   - コンソールにエラーが出ない（シェーダーのコンパイルエラーもコンソールに出る）
   - 静止時（傾き 0）は元の画像と同じに見える
   - 人物サンプルで、大きく傾けたとき・揺れたときに輪郭が崩れない。顔などの面に影が乗らない
   - 「動き」の編集（骨格・塗る・切り抜き）で、戻す・完了・保存が動く
   - 確認後、テストで作った `nozoki.rig.*` `nozoki.mask.*` `nozoki.cut.*` を消しておく
5. iPad 実機の確認（傾き・揺すり・ピンチ）は公開先でしかできない。PC で確かめられなかったことは、そう書いて利用者に伝える

## 変更を公開するとき

- 機能を変えたら、`const VERSION = '0.x.0'` と開始画面の `<small>試作 v0.x</small>` を上げ、README.md の説明（操作・設定）も合わせて直す
- 設定を足すときは、`DEFAULTS` に既定値、`#panel` に `data-k` 付きの入力、必要なら `onSettingChanged` に処理を追加する
- コミットメッセージは日本語で、1 行目に `v0.x: 変更の要約`、2 行目以降に箇条書き
- `main` に push すると GitHub Pages に反映される。反映後、公開先の `VERSION` が新しくなったことを確かめる
